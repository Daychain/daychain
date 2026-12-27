// Tests first, then code, each by somebody else in a computer of its own. What
// comes back is compared, checked for scope and size, and proven on a clean
// copy that holds nothing but the branch and the two patches.

import type { Computer, Held, ModelPick, Patch, RefusalReason, TaskSpec } from "../contract"
import { changeFault, guards, heldUnder, pathFault, writeGrant, type Lease, type Part, type Result, type TaskRow } from "../core"
import { matches } from "../core/globs"
import { shareOn, usedUp } from "../core/people"
import { buildBrief } from "../context/brief"
import { contentFault, pickFiles, secretFault } from "../git/patch"
import { TreeError } from "../git/tree"
import { judgedItself, pickName } from "../judges"
import { toldBy } from "../look/brief"
import { sha256, withMore } from "../text"
import { HOLDS } from "../tools/talk"
import type { Asking } from "./sessions"
import { collect, listFiles } from "./collect"
import { begunFor } from "./begun"
import { carry, codeOf, onlyTests, post, refused, sameAgain, taskOf, workOf, type StepDeps } from "./shared"
import type { Place } from "./workshop"

/** A harness and model that hands over at least this often has shown that it can, so a missing handover is its own mistake. */
const FINISH = { sessions: 50, rate: 0.9 }
const LANDINGS = 5
/** Refusals that say something about the work itself. After any other, the same work may well be right. */
const JUDGED: (RefusalReason | null)[] = ["review", "check", "gate", "sign", "user_test"]

type Fault = Extract<Result, { kind: "refused" }>

const FAILURE = /fail|error|not ok|expected|should|panic|assert|[\u2717\u2718\u2715\u00d7\u274c]/i

type Ran = { ok: boolean; output: string }

/** Whether the check says in addition to what it said before that something is wrong with these very tests. */
function blames(now: string, before: string, files: string[]): boolean {
  const plain = (text: string): string[] => text.split("\n").map(line => line.replace(/\d+/g, "0").trim()), known = new Set(plain(before)), added = plain(now).filter(line => line && !known.has(line))
  return added.some(line => FAILURE.test(line)) && added.some(line => files.some(file => line.includes(file.replace(/\d+/g, "0"))))
}

/** What is wrong with new tests, judged by the check with them and without them on the same commit. */
export function redFault(check: string, now: Ran, without: Ran, files: string[]): string | null {
  if (now.ok) return `The check "${check}" already passes with the new tests, so they do not show that anything is missing. ${HOLDS}`
  // When the branch fails already, only what the check says about the new tests shows that they fail too.
  if (without.ok || blames(now.output, without.output, files)) return null
  return `The check "${check}" fails in the same way without the new tests, so it does not run them, stops before it gets to them, or they pass already.\n${now.output}`
}

/** What is said in the brief about files that did not fit into the computer. */
export const lacks = (large: string[]): string => (large.length ? `\n\n# Not in your computer\n\nThese files of the project are too large to be copied, so they are missing in your computer. They are not lost, and nobody has to make them again: ${large.join(", ")}.` : "")
/** What somebody who does the same task again needs: where it began, what was asked at that time, and whether there was work already. */
export const startOf = (revision: string, spec: TaskSpec, went: { on: boolean }): { revision: string; spec: string; on: boolean } => ({ revision, spec: sha256(JSON.stringify(spec)), on: went.on })

/** How many commits the engine remembers as good. */
const KNOWN_GOOD = 20

export function createMaking(deps: StepDeps) {
  const { store, journal, profile, repository, sources, sessions, workshop } = deps
  /** Checks that passed on a commit of the branch. Nothing there changes any more, so they need not run again only to see that. */
  const passed = new Map<string, Set<string>>()
  function hasPassed(commit: string, checks: string[]): void {
    passed.set(commit, new Set([...passed.get(commit) ?? [], ...checks]))
    for (const old of [...passed.keys()].slice(0, -KNOWN_GOOD)) passed.delete(old)
  }

  /** The tests of a task as they read on this commit. */
  const testsOn = async (task: string, revision: string) => {
    const change = store.change(task, "tests")
    return change ? carry(repository, change, revision) : null
  }

  /**
   * The work so far, for whoever takes the task up again. Without it every refusal has the whole task made once more from nothing, and
   * the judge reads a new change each time. Null when there is none, or when it no longer fits: on the branch, beside the tests, or in the task.
   */
  async function soFar(task: TaskRow, part: Part, revision: string, tests: Patch | null): Promise<{ patch: Patch; /** This very work was judged and refused, and nobody took a new decision since: no rescuer, no person, no new tests. Then it cannot come back as it is. */ refused: boolean } | null> {
    // What was brought back for this task is newer than what is on record. What the goal began with counts until somebody made something.
    const { id, goal, spec, tries } = task, change = store.change(id, part), outside = begunFor(store.begun(goal, id), spec, part) ?? (change ? null : begunFor(store.begun(goal), spec, part)), from = outside ?? change, carried = from && await carry(repository, from, revision)
    if (!carried?.ok || changeFault(spec, part, carried.patch, profile) || carried.patch.files.some(file => tests?.files.some(({ path }) => path === file.path))) return null
    return { patch: carried.patch, refused: !outside && tries > 0 && (part === "tests" || JUDGED.includes(store.attempt(change!.attempt)!.reason)) }
  }

  async function make(lease: Lease, part: Part, asking: Asking): Promise<Result> {
    const task = taskOf(store, lease), { spec } = task, attempt = store.attempt(lease.attempt!)!, role = attempt.role as "tester" | "coder" | "senior"
    const revision = await deps.head()
    const tests = part === "code" ? await testsOn(task.id, revision) : null
    if (tests && !tests.ok) return refused("tests", tests.detail)
    const earlier = await soFar(task, part, revision, tests?.patch ?? null)
    const patches = [tests?.patch, earlier?.patch].filter(patch => patch !== undefined), work = workOf(deps, lease, role, revision, { tests: tests?.patch ?? null, change: earlier?.patch ?? null })
    const brief = buildBrief(sources, role, work, deps.models.facts(attempt.pick).contextTokens)
    if (!brief.ok) return refused("too_large", brief.reason)
    sources.skills.offered(brief.brief.receipt.offered, attempt.id)
    const large = await workshop.tooLarge(revision)

    journal.intent(lease, "prepare", startOf(revision, spec, { on: earlier !== null }))
    let holds: Held[] = []
    const made = await workshop.use(deps.computerName(lease), revision, patches, async (place): Promise<Result> => {
      const before = await listFiles(place.computer)
      journal.done(lease, "prepare")
      journal.intent(lease, "session")
      const ended = await sessions.start({ lease, attempt: attempt.id, grant: writeGrant(role, task.id, spec, profile), pick: attempt.pick, computer: place.computer, system: brief.brief.system, brief: brief.brief.text + lacks(large), work, asking, told: toldBy(brief.brief, { role, work, memory: sources.memory, skills: sources.skills?.list(role) ?? [] }) })
      journal.done(lease, "session")
      store.addHandoff(ended.handoff)
      const stop = after(attempt.id, attempt.pick, ended)
      if (stop?.kind === "stopped") return stop
      holds = ended.holds ?? []

      journal.intent(lease, "collect")
      const found = await bring(place, revision, before)
      if (stop) return "kind" in found ? stop : { ...stop, ...left(found.patch, revision, spec, part) }
      if ("kind" in found) return found
      // Two colleagues did not agree about this very work, and another judge is to look at it just as it is.
      const same = found.touched.size ? null : sameAgain(store, task.id)
      // What had held already is known from then. The machine tries it again below.
      if (same && part === "tests") holds = JSON.parse(store.setting(heldUnder(task.id)) ?? "[]") as Held[]
      if (same) { journal.done(lease, "collect"); return { kind: "ok", patch: same.patch, base: same.base, note: ended.handoff.summary } }
      const patch = handedIn(found, { revision, spec, part, tests: tests?.patch ?? null, earlier })
      if ("kind" in patch) return patch
      journal.done(lease, "collect")
      return { kind: "ok", patch, base: revision, note: ended.handoff.summary }
    })
    // Its own computer is gone by now. A step that kept one while it waits for the next could wait for ever.
    if (part !== "tests" || made.kind !== "ok" || !made.patch) return made
    journal.intent(lease, "check")
    const shown = await red(lease, revision, made.patch, spec, holds)
    if (shown.wrong !== null) return { kind: "refused", reason: "check", detail: shown.wrong.replace(HOLDS, "").trim(), ...(shown.wrong.includes(HOLDS) ? { tell: HOLDS } : {}), whole: { patch: made.patch, base: revision } }
    journal.done(lease, "check")
    return shown.held ? { ...made, holds } : made
  }

  /** What the end of a session means before anybody looks at the work. Null when there is work to look at. */
  function after(attempt: number, pick: ModelPick, ended: Awaited<ReturnType<typeof sessions.start>>): Result | null {
    const { goal, task } = store.leases().find(lease => lease.attempt === attempt) ?? {}, actor = sessions.actorOf(attempt)
    if (ended.end === "done" || ended.end === "blocked" || ended.end === "no_finish") store.setFinished(attempt, ended.end !== "no_finish")
    if (!ended.handoff.derived) post(store, actor, task ?? null, "handoff", withMore(ended.handoff.says ?? "", [ended.handoff.summary, ended.handoff.next].filter(text => text.trim()).join("\n\n")))
    switch (ended.end) {
      case "done": return null
      case "blocked":
        post(store, actor, task ?? null, "objection", ended.detail)
        return refused(ended.blockedOn === "tests" ? "tests" : "blocked", ended.detail)
      case "no_finish": {
        const { n, rate } = store.finishing(pick, FINISH.sessions)
        return n >= FINISH.sessions && rate >= FINISH.rate ? refused("no_handoff", ended.detail) : null
      }
      case "limit": {
        // Money that ran out for everybody is not the fault of this attempt.
        const own = goal ? shareOn(store, goal) : null
        if (own && own.used >= own.usd) return { kind: "stopped", detail: usedUp(own) }
        return goal && store.spentOnGoal(goal) >= store.goal(goal)!.budgetUsd ? { kind: "stopped", detail: "The budget of the goal is used up" } : refused("budget", ended.detail)
      }
      case "stopped": return { kind: "stopped", detail: ended.detail }
      case "crashed": case "unavailable": return { kind: "infra", detail: ended.detail, cause: "model" }
    }
  }

  /** What can be used of work that no judge will see, so that whoever takes over need not begin again. */
  function left(patch: Patch, revision: string, spec: TaskSpec, part: Part): { left?: { patch: Patch; base: string } } {
    const own = pickFiles(patch, path => matches(path, part === "tests" ? spec.testPaths : spec.paths))
    return changeFault(spec, part, own, profile) || contentFault(own, profile.limits.diffLines) || secretFault(own) ? {} : { left: { patch: own, base: revision } }
  }

  /** What of it is handed in, or why nothing may be. */
  function handedIn(found: { patch: Patch; touched: Set<string> }, { revision, spec, part, tests, earlier }: { revision: string; spec: TaskSpec; part: Part; tests: Patch | null; earlier: Awaited<ReturnType<typeof soFar>> }): Patch | Fault {
    const meddled = tests?.files.find(file => found.touched.has(file.path))
    if (meddled) return { kind: "refused", reason: "scope", detail: `It changed ${meddled.path}, one of the tests that judge it. Nobody who writes the code may do that.`, tell: "If a test is wrong, finish as blocked and say which." }
    if (!found.touched.size && earlier?.refused) return { kind: "refused", reason: "check", detail: "Nothing was changed since this was sent back.", tell: "If what was said about it is wrong, finish as blocked and say why." }
    // The tests a coder was given are not part of what it hands in. The work it went on from is.
    const patch = pickFiles(found.patch, path => found.touched.has(path) || (earlier?.patch.files.some(file => file.path === path) ?? false))
    if (!patch.files.length) return refused("check", "Nothing was changed.") as Fault
    const secret = secretFault(patch), whole = secret ? {} : { whole: { patch, base: revision } }
    const fault = changeFault(spec, part, patch, profile)
    if (fault) return { ...refused(fault.reason, fault.detail) as Fault, ...left(patch, revision, spec, part), ...whole }
    const unread = contentFault(patch, profile.limits.diffLines)
    if (unread) return { ...refused(unread.reason, unread.detail) as Fault, ...whole }
    return secret ? refused("scope", secret) as Fault : patch
  }

  async function bring(place: Place, revision: string, before: Awaited<ReturnType<typeof listFiles>>): Promise<{ patch: Patch; touched: Set<string> } | Fault> {
    try {
      return await collect({ repository, revision, computer: place.computer, folder: place.folder, before })
    } catch (error) {
      if (error instanceof TreeError) return refused("scope", error.message) as Fault
      throw error
    }
  }

  /**
   * New tests must fail, and because of the missing behaviour: the branch without them says something else. `held` when they show
   * what the product does already, and the machine saw them fail once each of it was taken away.
   */
  async function red(lease: Lease, revision: string, tests: Patch, spec: TaskSpec, holds: Held[]): Promise<{ wrong: string | null; held: boolean }> {
    const files = tests.files.map(file => file.path), on = <T>(patches: Patch[], work: (computer: Computer) => Promise<T>): Promise<T> => workshop.use(deps.computerName(lease), revision, patches, place => work(place.computer))
    const wrong = (why: string) => ({ wrong: why, held: false })
    /** What the check says without one of these. A text says why that could not be tried. */
    const without = async (computer: Computer, { path, find, put }: Held): Promise<Ran | string> => {
      const file = `${computer.recipe.workdir}/${path}`, text = await computer.readFile(file).then(bytes => new TextDecoder().decode(bytes), () => null)
      if (text === null) return `There is no ${path}.`
      if (text.split(find).length !== 2) return `What it wants to change in ${path} does not stand there exactly once: ${find}`
      await computer.writeFile(file, text.replace(find, () => put))
      try { return await workshop.check(computer, spec.check) } finally { await computer.writeFile(file, text) }
    }

    const seen = await on([tests], async computer => {
      const now = await workshop.check(computer, spec.check), unsure: { held: Held; output: string }[] = []
      if (!now.ok || !holds.length) return { now, unsure, fault: null }
      const fault = heldFault(holds, spec, files)
      if (fault) return { now, unsure, fault }
      for (const held of holds) {
        const ran = await without(computer, held)
        if (typeof ran === "string") return { now, unsure, fault: ran }
        if (ran.ok) return { now, unsure, fault: `The check "${spec.check}" still passes after ${held.path} was changed so that this is gone: ${held.what}. So the new tests would not notice.` }
        if (!blames(ran.output, now.output, files)) unsure.push({ held, output: ran.output })
      }
      return { now, unsure, fault: null }
    })
    if (seen.fault) return wrong(seen.fault)
    if (!seen.now.ok) {
      const good = passed.get(revision)?.has(spec.check) ? { ok: true, output: "" } : await on([], computer => workshop.check(computer, spec.check))
      if (good.ok) hasPassed(revision, [spec.check])
      return { wrong: redFault(spec.check, seen.now, good, files), held: false }
    }
    if (!holds.length) return wrong(redFault(spec.check, seen.now, seen.now, files)!)
    // The check named none of the new tests. Then it has to pass without them, or something else noticed.
    const other = seen.unsure.length ? await on([], async computer => {
      for (const { held, output } of seen.unsure) {
        const ran = await without(computer, held)
        if (typeof ran === "string" || (!ran.ok && !blames(output, ran.output, files))) return `Changing ${held.path} so that this is gone makes the check "${spec.check}" fail in the same way without the new tests: ${held.what}. So it does not show that they notice.\n${output}`
      }
      return null
    }) : null
    return other ? wrong(other) : { wrong: null, held: true }
  }

  /** What is wrong with the changes themselves, before anything is run. */
  function heldFault(holds: Held[], spec: TaskSpec, files: string[]): string | null {
    const open = spec.fulfils.filter(id => !holds.some(held => held.what.includes(id)))
    if (open.length) return `The check "${spec.check}" passes with the new tests, and nothing was handed over that takes ${open.join(", ")} away. ${HOLDS}`
    const test = holds.find(({ path }) => pathFault(path) !== null || files.includes(path) || guards(spec.testPaths, path))
    return test ? `${test.path} is no file of the product. What holds already is taken away in the product, not in a test.` : null
  }

  /** The full gate and then the named check, in a new computer that holds the branch and these patches. The gate goes first: a check of one task may change what the next one finds there. */
  async function prove(lease: Lease, revision: string, patches: Patch[], spec: TaskSpec): Promise<Fault | null> {
    return workshop.use(deps.computerName(lease), revision, patches, async ({ computer }) => {
      for (const name of new Set([profile.gate, spec.check])) {
        const result = await workshop.check(computer, name)
        if (!result.ok) return refused(name === spec.check ? "check" : "gate", `The check "${name}" failed.\n${result.output}`) as Fault
      }
      return null
    })
  }

  /** Both patches on this commit, or why they no longer fit. */
  async function together(task: string, revision: string): Promise<{ tests: Patch | null; code: Patch } | Fault> {
    const tests = await testsOn(task, revision), change = codeOf(store, task)
    if (tests && !tests.ok) return refused("tests", tests.detail) as Fault
    // The product did it already, so the tests are the whole change.
    if (tests && onlyTests(change)) return { tests: null, code: tests.patch }
    const code = await carry(repository, change, revision)
    return code.ok ? { tests: tests?.patch ?? null, code: code.patch } : refused("gate", code.detail) as Fault
  }

  async function check(lease: Lease): Promise<Result> {
    const task = taskOf(store, lease), revision = await repository.head(), both = await together(task.id, revision)
    if ("kind" in both) return both
    journal.intent(lease, "check")
    const fault = await prove(lease, revision, [...(both.tests ? [both.tests] : []), both.code], task.spec)
    return fault ?? { kind: "ok", base: revision }
  }

  /** Lands on the commit the gate passed on. When the branch moved meanwhile the gate runs again on the new one. */
  async function merge(lease: Lease): Promise<Result> {
    const task = taskOf(store, lease), change = codeOf(store, task.id), model = pickName(store.attempt(change.attempt)!.pick), judge = judgedItself(store.attemptsOf(task.id))
    // An earlier merge may have moved the branch and ended before anybody could say so.
    for (const commit of store.landings(task.id)) if (await repository.holds(commit)) return { kind: "ok", commit }
    let checked = change.checked
    for (let round = 0; round < LANDINGS; round++) {
      const expected = await repository.head(), both = await together(task.id, expected)
      if ("kind" in both) return both
      if (checked !== expected) {
        journal.intent(lease, "gate")
        const fault = await prove(lease, expected, [...(both.tests ? [both.tests] : []), both.code], task.spec)
        if (fault) return fault
        journal.done(lease, "gate")
        checked = expected
      }
      journal.intent(lease, "land")
      const landed = await repository.land({ task: task.id, attempt: change.attempt, title: task.spec.title, model, ...(judge ? { judge } : {}), expected, ...both, intended: commit => journal.note(lease, "land", { commit }) })
        .catch((error: Error) => ({ ok: false as const, reason: "failed" as const, detail: error.message }))
      if (landed.ok) {
        // It holds exactly what these two passed on.
        hasPassed(landed.commit, [task.spec.check, profile.gate])
        return { kind: "ok", commit: landed.commit }
      }
      if (landed.reason === "conflict") return refused("gate", landed.detail)
      if (landed.reason === "failed") return { kind: "infra", detail: `It could not be merged now: ${landed.detail}`, cause: "model" }
      journal.done(lease, "land")
    }
    return { kind: "infra", detail: `The branch ${profile.branch} keeps changing while this is checked.`, cause: "model" }
  }

  return { make, check, merge, bring, handedIn, prove }
}
export type Making = ReturnType<typeof createMaking>
