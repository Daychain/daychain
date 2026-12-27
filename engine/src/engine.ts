// The loop that joins the parts. It asks the scheduler what may start, runs each
// piece of work as its own job, and lets the core decide what the result means.
// Everything it needs is handed in; nothing lives outside createEngine.

import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionResult, ComputerDriver, Crew, EngineAction, EngineSnapshot, Grant, HarnessProvider, Id, ModelPick, Principal, Profile, Role, Route } from "./contract"
import type { About, EngineSide, ForEngine } from "../../extend/src/line"
import type { OutsideCall } from "../../extend/contract"
import { contextTools } from "./context/tools"
import { head } from "./text"
import { createIndex } from "./context/index"
import type { Work } from "./context/access"
import type { BriefSources } from "./context/brief"
import { LEAST_RESERVE_USD } from "./core/schedule"
import { backoff, checkName, createFlow, createJournal, MERGED, createKernel, HEARTBEAT_MS, leaseName, LeaseLost, nextWork, openStore, ProfileError, recover, snapshot, type GoalRow, type Lease, type Reader, type Recovered, type Result, type TaskRow } from "./core"
import { overlaps } from "./core/globs"
import { bodyOf } from "./core/hands"
import { nothingOutside, type Outside } from "./core/holds"
import { isPerson, ROLES, touches } from "./core/rules"
import { plainly, sentence } from "./core/said"
import { engineHolds } from "./core/state"
import type { HostGit } from "./git/command"
import { lockRepository, processStart, stillRuns } from "./git/lock"
import { openRepository } from "./git/repository"
import { holdsFactory } from "./git/tree-of"
import { authorsOf, choiceFaults, independent, judgeable, leavesJudge, pickName } from "./judges"
import { createGuard } from "./memory/guard"
import { createSkills, type Skills, type SkillUse } from "./memory/skills"
import { createNoteActions, isNote } from "./memory/actions"
import { createMemory, type MemoryStore } from "./memory/store"
import { createLook, type Look, type LookDeps } from "./look"
import { openBook } from "./look/record"
import type { Idle } from "./look/waiting"
import { createLessons, type Lesson, type Lessons } from "./loop/lessons"
import { breakerKey, createBreaker } from "./route/breaker"
import { createRouter, samplesFrom, type Tried } from "./route/router"
import { createSources, type Sources } from "./route/sources"
import { createGoalWork, type UserTest } from "./run/goal"
import { createHarnesses } from "./run/harnesses"
import { createJudging } from "./run/judge"
import { createMaking, type Making } from "./run/make"
import { createAsked, type Asked } from "./run/asked"
import { createOwn } from "./run/own"
import { createPreparing } from "./run/prepare"
import { createSessions, type Asking } from "./run/sessions"
import { type StepDeps, workOf } from "./run/shared"
import { createTalk } from "./run/talk"
import { createToolmaker } from "./run/toolmaker"
import { createTrial } from "./run/trial"
import { createWorkshop, EnvironmentError, NoComputerError } from "./run/workshop"
import type { Clock } from "./tools/clock"
import { coreTools } from "./tools/core"
import { createLedger } from "./tools/ledger"
import { createToolServer, type ToolServer } from "./tools/server"
import { CAN, createTalking, type Talking } from "./talk"

export type EngineOptions = {
  /** From the approved factory, or from parseProfile. A change to it counts from the next start. */
  profile: Profile
  /** What each role is told and which skills it has, from the approved factory. Left out: the texts and skills that ship with the engine. */
  crew?: Crew
  /** The approved factory this runs under. `tree` is the folder that holds its files when that is not the project itself. */
  factory?: { digest: string; tree: string | null }
  /** A folder that belongs to this engine alone. Created when missing. */
  state: string
  clock: Clock
  /** Between 0 and 1. Decides when a model is tried on purpose. */
  random: () => number
  /** Memory in MB that new work may use now. */
  freeMb: () => number
  harnesses: HarnessProvider[]
  /** The providers of the profile, the same object the harnesses were made with. Left out: made from the profile, and then no provider may need a key. */
  sources?: Sources
  driver: ComputerDriver
  userTest: UserTest
  /** Values for the secrets the recipe names. They go to the computers in which the product is tried, and nowhere else. */
  secrets?: Record<string, string>
  /** Words that must never get into shared memory. */
  privateTerms?: string[]
  /** Commit the branch starts at when it does not exist yet, or "HEAD" for what the project has open. */
  startAt?: string
  /** Time zone whose midnight starts a new day, for example "Europe/Amsterdam". Left out: the one the record has, and at first the machine's. */
  zone?: string
  /** The line to the vault and the connectors in the service. Left out: agents have only the engine's own tools. */
  extend?: (side: Omit<EngineSide, "project">) => Promise<ForEngine>
  /** What holds this engine back besides its own record. It is asked again whenever work is taken. */
  outside?: Outside
  /** The computers that run now, also those of others. Left out where nobody can list them. */
  machines?: LookDeps["machines"]
}

export interface Engine {
  /**
   * Takes over the project, puts right what an earlier stop left behind and starts working. Rejects when another engine works on it,
   * and with a ProfileError when the chosen models cannot bring any goal to its end.
   */
  start(): Promise<Recovered>
  /** Ends every session and waits until nothing runs any more. Work starts again at the next start. */
  stop(): Promise<void>
  /** `yes`: the person who said yes to exactly this, when a program asked. `once`: what the caller calls this very call, so that it never happens twice. */
  run(action: EngineAction, actor: Principal, along?: { yes?: Principal | null; once?: string | null }): Promise<ActionResult>
  /** What `run` would answer now, for everybody who wants to know first. Nothing changes and nobody is asked. */
  would(action: EngineAction, actor: Principal, yes?: Principal | null): Promise<ActionResult>
  snapshot(): EngineSnapshot
  /** Everything on record. Reading never changes anything. */
  readonly read: Reader
  /** The rest that people and programs want to know of it, in parts. See look/serve.ts. */
  readonly look: Look
  /** What it learned from its own mistakes. Null before it began. */
  lessons(): Lesson[] | null
  /** Folder with the proof of validation runs, one folder for each run. */
  readonly evidence: string
  /** Why nothing is being done although there is work, for the log of whoever runs this. */
  waiting(): { id: string; why: string }[]
}


/** What became of calls that a person had to decide on after the session was over. */
function answered(calls: OutsideCall[]): string {
  if (!calls.length) return ""
  return `# What became of what you asked for outside\n\n${calls.map(call => `## ${call.connector}.${call.tool} ${head(JSON.stringify(call.args), 300)}\n\n${call.state === "refused" ? "A person said no. Go on without it, and do not ask for it again." : head(call.answer?.text ?? "Nobody knows how it went.", ANSWER_BYTES)}`).join("\n\n")}`
}
const ANSWER_BYTES = 4096

/** How often the engine looks around when nothing happened, for example for holds that are over. */
const LOOK_MS = 2_000
/** How often it looks whether somebody waits for an answer. */
const TALK_MS = 1_000
const DAY = 86_400_000
/** Sessions still look things up in the revision they began with. */
const KEPT_REVISIONS = 8
const HISTORY = { days: 90, attempts: 5_000 }
/** Pauses before a result that could not be stored is stored again. After the last one the engine starts nothing new until it worked. */
const STORE_AGAIN_MS = [200, 1_000, 5_000]
/** The same fault this often while no other computer could be made either concerns everybody. */
const LONE_FAULTS = 2

export function createEngine(o: EngineOptions): Engine {
  const { clock, state, crew = null, outside = nothingOutside } = o, now = clock.now, profile: Profile = { ...o.profile, roles: judgeable(o.profile) }
  mkdirSync(state, { recursive: true, mode: 0o700 })
  const evidence = join(state, "evidence")
  const store = openStore(join(state, "engine.db"), now, o.zone), search = openSearch(join(state, "context.db"))
  const flow = createFlow({ store, profile, now, able: pick => problemOf(pick) === null }), journal = createJournal({ store, flow, boot: crypto.randomUUID(), pid: process.pid, started: processStart(process.pid), now })
  const harnesses = createHarnesses(o.harnesses, now), breaker = createBreaker({ store, now, picks: Object.values(profile.roles).flat() }), ledger = createLedger()
  const sources = o.sources ?? createSources({ providers: profile.providers, models: profile.models, key: () => null, clock })
  const index = createIndex(search)
  const sessions = createSessions({ store, flow, journal, profile, crew, harnesses, sources, breaker, ledger, clock, server: () => tools!, talk: () => talking, outside: async grant => (reached && !own.has(grant.attempt) ? { tools: await reached.tools(grant), told: grant.task === null ? "" : answered(await reached.answers(grant.task, grant)) } : { tools: [], told: "" }) })
  const kernel = createKernel({ store, profile, flow, now, sessions, rested: breaker, outside, talk: () => talking, settleOutside: async (call, answer, by) => { if (!reached) throw new Error("The connectors cannot be reached now."); await reached.settle(call, answer, by) } })
  const choose = createRouter({ history: { samples: history }, breaker, random: o.random, routing: profile.routing, attemptsPerModel: profile.limits.attemptsPerModel, free: sources.local })
  const everyPick = Object.values(profile.roles).flat()
  const problemOf = (pick: ModelPick): string | null => harnesses.problem(pick.harness) ?? harnesses.refuses(pick) ?? sources.unfit(pick) ?? sources.missing(pick)
  /** Whether work remains when the dollars of the day are gone. */
  const goesOn = (): boolean => everyPick.some(pick => problemOf(pick) === null && sessions.heldBy(pick) !== "dollars")

  const jobs = new Map<number, Promise<void>>(), timers = new Set<() => void>(), stopping = new AbortController()
  /** Finished work whose result could not be stored yet. */
  const unsettled = new Map<number, { lease: Lease; result: Result; asking: Asking | null }>()
  /** What is wrong with the engine itself, in memory because the database may be the very thing that fails. */
  let trouble: string | null = null
  /** While no computer can be made: when to look again, and how often that did not help. `made` is when the last one worked. */
  const outage = { until: 0, tries: 0, made: 0, failing: new Map<string, number>() }
  let material: BriefSources | null = null, talking: Talking | null = null
  let phase: "new" | "running" | "closing" = "new", tools: ToolServer | null = null, memory: MemoryStore | null = null, reached: ForEngine | null = null, lessons: Lessons | null = null
  let notes: ReturnType<typeof createNoteActions> | null = null, prepare: ReturnType<typeof createPreparing> | null = null
  let steps: ReturnType<typeof createSteps> | null = null, stepWork: (lease: Lease, role: Role) => Work | null = () => null
  let holds: (commit: string) => Promise<boolean> = async () => true
  let asked: Asked | null = null
  let lock: { release(): void } | null = null, host: HostGit | null = null, skills: Skills | null = null, idle: Idle[] = [], looking = false, again = false

  // Computers are named after this, so that engines sharing one Docker tell theirs apart. A copy of this folder elsewhere is another engine.
  const at = realpathSync(state), named = store.setting("engine.at") ?? at, owner = (named === at ? store.setting("engine.name") : null) ?? `engine-${crypto.randomUUID().slice(0, 13)}`
  store.write(() => {
    store.setSetting("engine.name", owner); store.setSetting("engine.at", at); store.setSetting("factory", o.factory?.digest ?? null)
    // What a person set by a command counts until the factory itself says something else.
    for (const [key, value] of [["cap", String(profile.budgets.dayUsd)], ...(["plan", "change", "merge"] as const).map(name => [`autonomy.${name}`, profile.autonomy[name]])] as [string, string][]) {
      const before = store.setting(`factory.${key}`)
      if (before !== null && before !== value && store.setting(key) !== null) { store.setSetting(key, null); store.event("engine", "engine", `The factory now says ${key === "cap" ? `$${value} a day` : `"${value}" for each ${key.slice("autonomy.".length)}`}, which replaces what was set here before`) }
      if (before !== value) store.setSetting(`factory.${key}`, value)
    }
  })

  // Both databases exist by now, and are opened a second time only for reading.
  const looks = createLook({
    book: openBook(join(state, "engine.db")), search: openBook(join(state, "context.db")), read: store, now, holds: () => engineHolds(store, flow, goesOn(), outside), idle: () => idle, breakers: store.breakers, crew, roles: ROLES,
    skills: () => skills, memory: () => memory && { store: memory, dir: join(state, "memory") }, host: () => host, owner, machines: o.machines,
  })

  /** Whose goal it is, and whether it began with words from outside. A program that acts for a person is not that person. */
  function about(grant: Grant): About {
    const attempt = store.attempt(grant.attempt), goal = attempt && store.goal(attempt.goal)
    return { goal: goal?.id ?? null, person: goal && isPerson(goal.by) ? (goal.by as About["person"]) : null, strangers: !goal || goal.origin !== null }
  }
  /** The rest of a long answer, read again with ref_load. */
  async function keep(attempt: number, _name: string, body: string): Promise<string> {
    const at = join(state, "answers", String(attempt)), id = crypto.randomUUID().slice(0, 8)
    mkdirSync(at, { recursive: true, mode: 0o700 })
    writeFileSync(join(at, id), body, { mode: 0o600 })
    return `answer:${id}`
  }
  /** Only for the session it was given to. Another one was not asked whether it may read this. */
  function answerOf(attempt: number, id: string): string | null {
    const at = join(state, "answers", String(attempt), id)
    return /^[0-9a-f]{8}$/.test(id) && existsSync(at) ? readFileSync(at, "utf8") : null
  }
  /** What a factory makes is worth its place only when somebody uses it. The service counts by the folder of the skill. */
  const usedSkill: SkillUse = (skill, attempt, what) => reached?.used({ attempt, task: store.attempt(attempt)?.task ?? null, part: `skills/${skill}`, what })
  /** The skills that were opened for work that is on the branch now. */
  const landed = (task: Id): void => skills?.helped((["tests", "code"] as const).flatMap(part => store.change(task, part)?.attempt ?? []))

  const own = createOwn({ store, wake: () => void look() })
  function createSteps(deps: StepDeps, making: Making) { return { ...making, ...createJudging(deps), ...createGoalWork(deps) } }

  /** Whether a piece of evidence named in a note is really on record. */
  function known(ref: string): boolean {
    const [, kind, name = ""] = /^(\w+):(.+)$/.exec(ref) ?? []
    if (kind === "attempt") return /^\d+$/.test(name) && store.attempt(Number(name)) !== null
    if (kind === "finding") return store.goals().some(goal => store.findings(goal.id).some(finding => finding.id === name))
    return kind === "commit" && /^[0-9a-f]{7,64}$/.test(name) && store.tasks().some(task => task.commit?.startsWith(name))
  }

  // ── Which model does it ────────────────────────────────────────────────────

  function history(role: Role) {
    const attempts = store.lately(role, now() - HISTORY.days * DAY, HISTORY.attempts)
    return samplesFrom(attempts, task => { const spec = store.task(task)?.spec; return spec ? { kind: spec.kind, difficulty: spec.difficulty } : null }).filter(sample => sample.role === role)
  }

  function route(role: Role, goal: GoalRow | null, task: TaskRow | null, among: ModelPick[] = profile.roles[role]): Route | string {
    // Somebody said who writes it. A stronger model still takes over when that one does not get there.
    const wanted = task?.pick && (role === "coder" || (role === "senior" && profile.roles.senior.some(pick => breakerKey(pick) === breakerKey(task.pick!)))) ? task.pick : null, off = wanted && (problemOf(wanted) ?? sessions.noTimeFor(wanted))
    if (off) return `${task!.id} was given to ${pickName(wanted!)}. ${off}`
    const listed = among, faults = [...new Set(listed.map(problemOf).filter(why => why !== null))]
    let picks = listed.filter(pick => problemOf(pick) === null)
    if (!picks.length) return faults.join(" ") || `No model is set for the role ${role}.`
    const attempts = task ? store.attemptsOf(task.id) : [], authors = authorsOf(attempts)
    if (role === "reviewer" || role === "signer") {
      // Also as whom its provider let it answer before, when that is known.
      const others = picks.filter(pick => { const as = store.knownAs(pick); return independent(as, authors).length === as.length }), open = others.filter(pick => !breaker.blocked(pick))
      // With nobody left the step still starts. It sets the task aside and says what is missing, or the same model judges where that is allowed.
      if (open.length || (others.length && profile.judges === "other-model")) picks = open.length ? open : others
      // Colleagues did not agree about this change, so somebody looks at it who has not judged it, where there is another one.
      const look = task && store.looksAgain(task.id), before = look ? attempts.filter(attempt => attempt.role === role && look.between.includes(attempt.seat)).map(attempt => attempt.pick) : [], fresh = independent(picks, before)
      if (before.length && fresh.length) picks = fresh
      const size = task ? [store.change(task.id, "tests"), store.change(task.id, "code")].reduce((sum, change) => sum + (change?.patch.text.length ?? 0), 0) : 0, roomy = picks.filter(pick => sessions.reads(pick, size))
      if (roomy.length) picks = roomy
    }
    if (task && (role === "tester" || role === "coder" || role === "senior")) {
      // Somebody who did none of the work has to be left for the review, and for the sign-off if the task may touch something sensitive.
      const mayTouch = [...task.spec.paths, ...task.spec.testPaths].some(path => profile.paths.sensitive.some(other => overlaps(path, other)))
      const leaves = (signed: boolean): ModelPick[] => picks.filter(pick => leavesJudge(profile, role, pick, authors, signed)), left = leaves(mayTouch)
      const possible = left.length ? left : leaves(false)
      if (!possible.length) return rescued(task, "Every model that could do this next is needed to judge it, because nobody judges their own work here.")
      picks = possible
    }
    if (role === "planner" || role === "user_tester") {
      // These steps also ask a reviewer. Without one they would do their own part again and again for nothing.
      const late = profile.roles.reviewer.map(sessions.noTimeFor)
      if (late.every(why => why !== null)) return late[0]!
    }
    // What nobody may pay for or wait for today is left out as long as something else can do the work.
    const noDollars = store.spentToday() + LEAST_RESERVE_USD > flow.capUsd(), today = picks.filter(pick => (sessions.heldBy(pick) === "dollars" ? !noDollars : sessions.noTimeFor(pick) === null))
    if (today.length) picks = today
    else { const late = picks.map(sessions.noTimeFor).find(why => why !== null); if (late) return late }
    // The breaker lets one trial out after each pause. This work already had bad luck twice, so it takes another model and leaves the trial to others.
    const own = task ? attempts : goal ? store.lately(role, goal.created, 50).filter(attempt => attempt.goal === goal.id && attempt.task === null) : []
    const [first, second] = own.filter(attempt => attempt.role === role).slice(-2)
    if (first?.outcome === "infra" && second?.outcome === "infra" && breakerKey(first.pick) === breakerKey(second.pick)) {
      const others = picks.filter(pick => breakerKey(pick) !== breakerKey(second.pick) && !breaker.blocked(pick))
      if (others.length) picks = others
    }
    // Nobody but its provider says which model answered. So a judge comes from another provider than the work, for as long as there is one that can.
    if (role === "reviewer" || role === "signer") {
      const from = ({ harness, provider }: ModelPick): string => provider ?? `sign-in of ${harness}`, theirs = new Set(authors.map(from)), elsewhere = picks.filter(pick => !theirs.has(from(pick)) && !breaker.blocked(pick))
      if (elsewhere.length) picks = elsewhere
    }
    // Only those who make something are judged by their refusals. A rescue starts the count again.
    const makes = role === "tester" || role === "coder" || role === "senior", since = attempts.findLastIndex(attempt => attempt.role === "rescuer")
    const tried: Tried[] = makes ? attempts.slice(since + 1).flatMap(attempt => (attempt.role === role && attempt.outcome === "refused" && attempt.reason ? [{ pick: attempt.pick, reason: attempt.reason, detail: attempt.detail }] : [])) : []
    const spec = task?.spec, sensitive = task !== null && touches([store.change(task.id, "code")?.patch], profile.paths.sensitive).length > 0
    const context = { role, kind: spec?.kind ?? "feature", difficulty: spec?.difficulty ?? 2, files: spec ? spec.paths.length + spec.testPaths.length : 0, sensitive, priorRefusals: tried.length, lastRefusal: tried.at(-1)?.reason ?? null } as const
    // When the one that was chosen used up its tries, the others are there as always.
    const chosen = wanted && leavesJudge(profile, role as "coder" | "senior", wanted, authors, false) ? choose(context, [wanted], tried) : null
    if (chosen?.kind === "route") return { ...chosen.route, why: "Somebody gave the task to this model." }
    if (chosen?.kind === "wait") return `${task!.id} was given to ${pickName(wanted!)}. ${chosen.why}`
    const choice = choose(context, picks, tried)
    if (choice.kind === "route") return choice.route
    if (choice.kind === "wait" || !task) return choice.why
    return rescued(task, choice.why)
  }

  /** It may be set aside by this, and then the goal must not wait for it. */
  function rescued(task: TaskRow, why: string): string {
    store.write(() => { flow.rescue(task, why); flow.goalProgress(task.goal) })
    return why
  }

  // ── The loop ───────────────────────────────────────────────────────────────

  async function step(lease: Lease, asking: Asking): Promise<Result> {
    const work = steps!
    // What a colleague writes about it is on its way, and the work begins with it.
    if (lease.task && ["tests", "code"].includes(lease.stage)) await talking?.letters.ready(lease.task)
    switch (lease.stage) {
      case "plan": return work.plan(lease, asking)
      case "tests": return work.make(lease, "tests", asking)
      case "code": return work.make(lease, "code", asking)
      case "check": return work.check(lease)
      case "review": return work.review(lease, asking)
      case "sign": return work.sign(lease, asking)
      case "merge": return work.merge(lease)
      case "rescue": return work.rescue(lease, asking)
      case "grow": return own.run(lease, asking)
      default: return work.validate(lease, asking)
    }
  }

  /** Finished tasks are only finished while their commits are on the branch. When somebody moved it away from them, everything built on top would be wrong. */
  async function branchFault(lease: Lease): Promise<Result | null> {
    const merged = store.setting(MERGED)
    if (!merged || await holds(merged)) return null
    kernel.halt("integrity", `The branch ${profile.branch} no longer contains ${merged.slice(0, 10)}, the last commit that was merged here.`)
    return { kind: "stopped", detail: `The branch ${profile.branch} was moved from outside while ${lease.task ?? lease.goal} waited` }
  }

  async function job(lease: Lease): Promise<void> {
    const asking = sessions.asking(lease, role => stepWork(lease, role))
    let result: Result
    try { result = await branchFault(lease) ?? await step(lease, asking); outage.failing.delete(lease.task ?? lease.goal) } catch (error) {
      if (error instanceof LeaseLost) return asking.close()
      if (!(error instanceof NoComputerError)) outage.failing.delete(lease.task ?? lease.goal)
      const detail = error instanceof Error ? error.message : String(error)
      if (error instanceof NoComputerError && await isOutage(lease, detail)) result = { kind: "infra", detail, cause: "outage" }
      else result = { kind: "infra", detail: error instanceof EnvironmentError ? detail : `Something went wrong inside the engine: ${detail}`, cause: "environment" }
    }
    // Money that ran out and work that was stopped are not the model's failure.
    if (result.kind === "infra" && result.cause === "model" && asking.halted) result = { kind: "stopped", detail: asking.halted }
    if (phase === "closing" && result.kind !== "ok") result = { kind: "stopped", detail: "The engine was stopped", closing: true }
    unsettled.set(lease.id, { lease, result, asking })
    for (const pause of [...STORE_AGAIN_MS, null]) {
      if (settled(lease)) return
      if (pause === null || phase === "closing") return
      await new Promise<void>(resolve => clock.after(pause, resolve))
    }
  }

  /** Stores a result that is waiting. It is kept until that worked, so no finished work is lost to a full disk or a busy database. */
  function settled(lease: Lease): boolean {
    const { result, asking } = unsettled.get(lease.id)!
    try {
      store.write(() => {
        asking?.close()
        journal.settle(lease, result)
        // What the engine has to say it says as itself. Agents' own words are already in the thread.
        if (lease.task && result.kind === "refused" && !["review", "sign", "rescue"].includes(lease.stage) && result.reason !== "blocked") store.addMessage({ from: "system", to: [], task: lease.task, kind: "notice", body: result.detail })
      })
    } catch (error) {
      if (error instanceof LeaseLost) asking?.close()
      else {
        trouble = `The result of ${lease.task ?? lease.goal} cannot be stored: ${text(error)}`
        // A result the core cannot take would never fit. The database itself reports its faults with a code.
        if (!(error as { code?: string }).code?.startsWith("SQLITE") && result.kind !== "infra") unsettled.set(lease.id, { lease, asking, result: { kind: "infra", detail: `Something went wrong inside the engine: ${text(error)}`, cause: "environment" } })
        return false
      }
    }
    unsettled.delete(lease.id)
    if (!unsettled.size) trouble = null
    if (lease.stage === "merge" && result.kind === "ok") landed(lease.task!)
    return true
  }

  /** Whether a computer that could not be made is everybody's problem. A task that alone keeps failing has a fault of its own. */
  async function isOutage(lease: Lease, detail: string): Promise<boolean> {
    const subject = lease.task ?? lease.goal, since = outage.failing.get(subject) ?? now()
    outage.failing.set(subject, since)
    const probed = await o.driver.probe().catch((error: Error) => ({ ok: false, reason: error.message })), same = (lease.task ? store.task(lease.task) : store.goal(lease.goal))!.heldSame
    if (probed.ok && (outage.made > since || same < LONE_FAULTS)) return false
    outage.until = now() + backoff(++outage.tries)
    kernel.halt("environment", probed.ok ? `The last computers could not be made. ${detail}` : `No computer can be made: ${probed.reason}`)
    return true
  }

  /** Looks whether computers can be made again. The pauses grow until one really was made. */
  async function lookForComputers(): Promise<void> {
    if (!store.setting("stop.environment") || now() < outage.until) return
    const probed = await o.driver.probe().catch((error: Error) => ({ ok: false, reason: error.message }))
    if (probed.ok) kernel.recovered("environment")
    else outage.until = now() + backoff(++outage.tries)
  }

  /** Work this engine holds although nothing is busy with it. Only a fault inside the engine leaves that behind. */
  function closeLost(): void {
    for (const lease of store.leases()) {
      if (jobs.has(lease.id) || unsettled.has(lease.id) || store.leaseState(lease.id)?.boot !== journal.boot) continue
      unsettled.set(lease.id, { lease, asking: null, result: { kind: "infra", detail: "The engine lost sight of this step.", cause: "environment" } })
    }
    for (const { lease } of [...unsettled.values()]) if (!jobs.has(lease.id)) settled(lease)
  }

  /** Starts whatever may start. Runs after everything that happens, one look at a time. */
  async function look(): Promise<void> {
    if (phase !== "running") return
    if (looking) { again = true; return }
    looking = true
    try {
      do {
        again = false
        // Held back from outside, not even a model program is tried.
        if (outside.look().length) { closeLost(); idle = []; return }
        await Promise.all([harnesses.look(), sources.look()])
        const none = harnesses.none() ?? (everyPick.every(pick => sources.missing(pick) !== null) ? [...new Set(everyPick.map(sources.missing))].join(" ") : null)
        if (none) kernel.halt("credentials", none); else kernel.recovered("credentials")
        await lookForComputers()
        if (phase !== "running") return
        closeLost()
        if (unsettled.size > [...unsettled.keys()].filter(id => jobs.has(id)).length) return
        const leases = store.leases()
        asked!.look({ started: [...leases.map(lease => lease.started), ...asked!.started()], memory: { freeMb: o.freeMb(), perJobMb: profile.recipe.limits.memoryMb } })
        const work = nextWork({ store, flow, profile, now: now(), freeMb: o.freeMb(), beside: asked!.started(), choose: route, own: own.next(), goesOn: goesOn(), outside, terms: pick => ({ dollars: sessions.heldBy(pick) === "dollars", slots: sources.slots(pick) }) })
        idle = work.waiting
        for (const start of work.start) {
          const lease = journal.begin(start), ours = start.stage === "grow"
          if (ours) own.begun(lease)
          jobs.set(lease.id, job(lease).catch(error => { trouble = `A step ended in a way nobody expected: ${text(error)}` }).finally(() => { jobs.delete(lease.id); if (ours) own.over(lease); void look() }))
        }
        for (const goal of work.short) kernel.outOfBudget(goal)
        for (const task of work.spent) kernel.outOfTaskBudget(task)
        if (work.overDay !== null) kernel.capTooLow(work.overDay)
        if (!unsettled.size) trouble = null
      } while (again)
    } catch (error) {
      // The next look tries again. Until then people see why nothing moves.
      trouble = `The engine could not look for work: ${text(error)}`
    } finally { looking = false }
  }

  /** The next time is set before the work, so that a fault in it can never end the rhythm. */
  const every = (ms: number, work: () => void): void => {
    const cancel = clock.after(ms, () => {
      timers.delete(cancel)
      if (phase !== "running") return
      every(ms, work)
      try { work() } catch (error) { trouble = text(error) }
    })
    timers.add(cancel)
  }

  function beat(): void {
    try { journal.beat() } catch (error) {
      // Whoever took over does this work now. Two of them would pay for it twice.
      if (error instanceof LeaseLost) void sessions.stopAll(error.message)
      throw error
    }
    sessions.countTime()
  }

  /** Also says why nothing moves when the engine itself is well but all its work waits. */
  function shown(): EngineSnapshot {
    const known = snapshot(store, flow, profile, goesOn(), outside), seen: EngineSnapshot = { ...known, can: [...known.can ?? [], ...CAN] }
    if (trouble) return { ...seen, state: "stopped", reason: `${sentence(trouble)} It is tried again by itself.` }
    return seen.state === "running" && !store.leases().length && idle[0] ? { ...seen, reason: `Nothing runs right now. ${idle[0].id}: ${idle[0].why}` } : seen
  }

  return {
    read: store, look: looks, evidence, lessons: () => lessons?.list() ?? null,
    snapshot: shown,
    waiting: () => idle,

    async start() {
      if (phase !== "new") throw new Error("This engine was started before. Make a new one.")
      // What a provider says about a model may show that it can never do the work.
      if (!outside.look().length) await sources.look()
      const faults = choiceFaults(o.profile, pick => harnesses.refuses(pick) ?? sources.unfit(pick))
      if (faults.length) throw new ProfileError(faults)
      const repository = await openRepository({ repo: profile.repo, branch: profile.branch, work: join(state, "git"), now, ...(o.startAt ? { startAt: o.startAt } : {}) })
      if (o.factory?.tree && await holdsFactory(o.factory.tree, profile.repo, repository.host.common)) throw new ProfileError([`${profile.repo} is where this factory itself is written down. No engine works there, because its agents could change what they are told and allowed.`])
      lock = lockRepository({ common: repository.host.common, owner, now })
      holds = repository.holds
      host = repository.host
      try {
        const recovering = () => recover({ store, flow, journal, owner, alive: (pid, started) => stillRuns(pid, started), landed: async (_task, _attempt, commit) => (commit && await repository.holds(commit) ? commit : null), sweep: live => o.driver.sweep(live) })
        // What ran when the last engine ended has no result. Its computer goes with the other leftovers.
        for (const run of store.openChecks()) store.againCheck(run.id)
        const recovered = await recovering()
        memory = await createMemory({ dir: join(state, "memory"), db: search, guard: createGuard({ maxBytes: 16 * 1024, privateTerms: () => o.privateTerms ?? [] }), evidenceExists: known, now })
        lessons = createLessons({ read: store, memory, profile, now })
        notes = createNoteActions({ store, memory, dir: join(state, "memory"), lessons })
        prepare = createPreparing({ store, kernel, repository, now })
        skills = createSkills({ db: search, crew, now, used: usedSkill })
        material = { index, memory, crew, skills, answer: answerOf, project: { name: profile.name, promises: profile.paths.promises, checks: profile.recipe.checks } }
        let recent: string[] = []
        const pinned: string[] = []
        const deps: StepDeps = {
          store, kernel, journal, profile, repository, sources: material!, models: sources, sessions, clock, evidence, driver: o.driver, userTest: o.userTest,
          workshop: createWorkshop({ repository, driver: o.driver, profile, work: join(state, "work"), secrets: o.secrets ?? {}, signal: stopping.signal, made: () => { outage.made = now(); outage.tries = 0 } }), computerName: lease => leaseName(owner, lease),
          letter: letter => talking?.letters.send(letter), nameOf: actor => talking?.names.ofActor(actor) ?? actor,
          async head() {
            const revision = await repository.head()
            await index.build(profile.repo, revision)
            if (recent[0] !== revision) { recent = [revision, ...recent.filter(old => old !== revision)].slice(0, KEPT_REVISIONS); index.prune([...recent, ...pinned]) }
            return revision
          },
        }
        const making = createMaking(deps), trial = createTrial(deps, own, {
          making, gone: problemOf, blocked: sessions.blocked,
          async indexed(revision, work) {
            pinned.push(revision)
            try { await index.build(profile.repo, revision); return await work() } finally { pinned.splice(pinned.indexOf(revision), 1) }
          },
        }), toolmaker = createToolmaker(deps, own, { route: (role, among) => route(role, null, null, among) })
        const context = contextTools({ ...material, work: sessions.workOf, instead: trial.instead })
        stepWork = (lease, role) => (recent[0] ? workOf(deps, lease, role, recent[0]) : null)
        const talk = talking = createTalking({
          store, flow, profile, crew, clock, outside, harnesses, models: sources, breaker, ledger, sessions, kernel, server: () => tools!, sources: () => material,
          work: (role, goal, task) => stepWork({ id: 0, goal, task, stage: "code", attempt: null, writes: [], reservedUsd: 0, started: 0 }, role),
        })
        tools = createToolServer({
          core: [...coreTools({ task: grant => context.task(grant), talk: createTalk({ store, kernel, sessions, crew, choose: lead, talking: () => talking }), ledger, clock }), ...talk.tools], deferred: context.deferred,
          // A short session is no attempt. What it looked up is told by its answer.
          record: call => { if (call.attempt > 0) store.addToolCall(call) }, over: attempt => ledger.of(attempt).over, beside: talk.beside, clock,
        })
        reached = await o.extend?.({ about, ask: async (call, card) => kernel.outside(call, card), keep, workshop: { ...toolmaker, again: trial.again, earlier: trial.earlier } }).catch(error => { store.event("engine", "engine", `The connectors cannot be reached: ${(error as Error).message}`); return null }) ?? null
        steps = createSteps(deps, making)
        asked = createAsked(deps, { flow, outside, now, name: run => checkName(owner, run), over: () => void look(), failed: error => { trouble = `The result of a check cannot be stored: ${text(error)}` } })
        phase = "running"
        for (const { task } of recovered.merged) landed(task)
        // A goal whose last task was set aside just before a stop has nothing left that would move it on.
        store.write(() => { for (const goal of store.goals()) if (goal.state === "running") flow.goalProgress(goal.id) })
        every(HEARTBEAT_MS, beat)
        every(LOOK_MS, () => void (recovered.unsure.length ? recovering().then(next => { recovered.unsure = next.unsure; for (const { task } of next.merged) landed(task) }) : Promise.resolve()).then(look, error => { trouble = text(error) }))
        every(TALK_MS, () => talk.look())
        void look().then(() => { if (phase === "running") talk.look() })
        return recovered
      } catch (error) {
        lock.release()
        throw error
      }
    },

    async stop() {
      const started = phase === "running"
      phase = "closing"
      for (const cancel of timers) cancel()
      stopping.abort()
      own.close("The engine was stopped.")
      await Promise.all([talking?.stop(), sessions.stopAll("The engine is being stopped.")])
      await Promise.all([...jobs.values(), asked?.close()])
      await tools?.stop()
      reached?.close()
      // What it keeps for the next computers is of no use to anybody else.
      await o.driver.close?.().catch(() => {})
      if (started) { lock?.release(); try { journal.release() } catch { /* It only spares the next start a wait. */ } }
      looks.close()
      search.close()
      store.close()
    },

    async run(action, actor, { yes = null, once = null } = {}) {
      if (phase !== "running") return OFF
      const result = isNote(action) ? await notes!.run(action, actor, { yes, once }) : await carryOut(action, actor, yes, once)
      void look()
      return result
    },
    async would(action, actor, yes = null) {
      if (phase !== "running") return OFF
      if (isNote(action)) return notes!.would(action, actor, yes)
      const ready = await prepare!(action, actor, yes, true)
      return ready.ok ? kernel.would(action, actor, ready.prepared, yes) : ready.result
    },
  }

  async function carryOut(action: EngineAction, actor: Principal, yes: Principal | null, once: string | null): Promise<ActionResult> {
    const before = once ? store.answerTo(once) : null
    if (before) return before
    const ready = await prepare!(action, actor, yes)
    if (ready.ok) return kernel.run(action, actor, { yes, once, prepared: ready.prepared })
    // Refused before the kernel saw it, and on the record all the same.
    store.write(() => store.addCommand(actor, String(action.kind), JSON.stringify(bodyOf(action, yes)).slice(0, 20_000), ready.result))
    return ready.result
  }

  /** The model that answers colleagues' questions. */
  function lead(): ModelPick | null { const found = route("orchestrator", null, null); return typeof found === "string" ? null : found.pick }
}

const OFF: ActionResult = { ok: false, note: "The engine is not running.", needsPerson: false, id: null }
const text = (error: unknown): string => plainly(error instanceof Error ? error.message : String(error))

/** Holds only what can be read again from the repository and the notes, so a damaged one is thrown away and built anew. */
function openSearch(file: string): Database {
  const open = (): Database => {
    const db = new Database(file, { create: true })
    try {
      const { quick_check: found } = db.query("PRAGMA quick_check(1)").get() as { quick_check: string }
      if (found !== "ok") throw new Error(found)
      return db
    } catch (error) { db.close(); throw error }
  }
  try { return open() } catch {
    for (const end of ["", "-wal", "-shm"]) rmSync(file + end, { force: true })
    return open()
  }
}
