// Waits until something is so, for callers that cannot follow a stream. It looks first and listens then, so nothing is missed in between, and it
// looks again whenever something happened that has to do with it. After at most 45 seconds it answers with how things stand.

import { ASK_CODE, LIMITS, type Id } from "../contract"
import type { Input, Output } from "../operations"
import type { Seen } from "./events"
import { versionOf } from "./fit"
import { asked } from "./handlers/shared"
import { isAmbiguous, type At, type Kit } from "./kit"
import { isOver } from "./pictures"
import { Refused, refuse } from "./refuse"
import { aimAtTalk } from "./talk"
import { count, line, quote } from "./words"

type State = Output<"events.wait">["state"]
type Look = { state: State; words: string; now: unknown; /** Changes when it changes. */ version: string }
type Until = NonNullable<Input<"events.wait">["until"]>
/** How to look at it, and which events have to do with it. `until`: where only one thing can be waited for. `after`: the mark that came with the call. */
export type Target = { look(after?: string): Promise<Look>; hears(seen: Seen): boolean; again: number; until?: Until }

/** It is looked at again after this time, whether something was told or not. An answer in a conversation is written in seconds, and tells nothing. */
const AGAIN_MS = 5_000, TOLD_MS = 15_000, WRITTEN_MS = 700, CALM_MS = 60

/** Which project has this. A program that sees one project need not name it. */
async function projectOf(kit: Kit, at: At, of: string, named: Id | undefined): Promise<Id> {
  if (named !== undefined) return named
  const ports = kit.ports(at.caller)
  if (ports.length === 1) return ports[0]!.id
  if (of.startsWith("room:")) return refuse("wrong", `Say in which project that room is, with \`project\`: ${ports.map(({ id }) => id).join(", ")}.`, { at: "project" })
  const [name, field] = /^(m|w|pr)_/.test(of) ? ["messages.get", "message"] as const : of.startsWith("G") ? ["goals.get", "goal"] as const : /^T\d/.test(of) ? ["tasks.get", "task"] as const : ["questions.get", "question"] as const
  const found = (await Promise.all(ports.map(port => kit.call(name, { project: port.id, [field]: of }, at).then(answer => (answer.got === "data" ? [port.id] : []))))).flat()
  if (found.length === 1) return found[0]!
  return refuse(found.length ? "wrong" : "not-found", found.length ? `${of} is there in ${count(found.length, "project")}: ${found.join(", ")}. Say which one with \`project\`.` : `There is no ${of} in any project that you see.`, found.length ? { at: "project" } : {})
}

async function aim(kit: Kit, at: At, of: string, named: Id | undefined): Promise<Target> {
  const inProject = (project: Id) => (seen: Seen): boolean => seen.event.project === project
  if (/^G\d+$/.test(of)) {
    const project = await projectOf(kit, at, of, named), where = isAmbiguous(kit, at) ? ` --project ${project}` : ""
    return { again: AGAIN_MS, hears: inProject(project), look: async () => {
      const found = await asked(kit, "goals.get", { project, goal: of }, at), { goal, questions } = found, first = questions[0]
      const state: State = goal.state === "canceled" ? "failed" : isOver(goal) ? "done" : questions.length || ["planned", "paused"].includes(goal.state) ? "needs-you" : "waiting"
      const words = state === "needs-you" ? first ? `Goal ${goal.id} waits on ${first.needs === "owner" ? "an owner" : "a person"}: ${quote(first.title, 300)} Answer it with: daychain answer ${first.id}${where}` : goal.state === "paused" ? `Goal ${goal.id}, ${quote(goal.title, 200)}, stands still and needs a person. ${line(goal.reason)}` : `The plan of goal ${goal.id} waits for a yes. Look at it with: daychain plans:get ${goal.id}${where}` : found.words
      return { state, words, now: found, version: versionOf([goal, questions]) }
    } }
  }
  if (/^T\d+(?:-[\w.]+)?$/.test(of)) {
    const project = await projectOf(kit, at, of, named)
    return { again: AGAIN_MS, hears: inProject(project), look: async () => {
      const found = await asked(kit, "tasks.get", { project, task: of }, at), { task } = found
      return { state: task.status === "done" ? "done" : task.status === "canceled" ? "failed" : task.waiting ? "needs-you" : "waiting", words: found.words, now: found, version: versionOf(task) }
    } }
  }
  // A project that the service keeps itself has longer names for its questions.
  if (/^Q\d+$|:q:/.test(of)) {
    const project = await projectOf(kit, at, of, named), where = isAmbiguous(kit, at) ? ` --project ${project}` : ""
    let before: Output<"questions.get"> | null = null
    return { again: TOLD_MS, hears: inProject(project), look: async () => {
      const found = await kit.call("questions.get", { project, question: of }, at)
      // A project may show only its open ones. One that was there and is gone was answered.
      if (found.got === "problem" && found.problem.code === "not-found") {
        const told = kit.events.last("question.answered", project, of)
        if (before || told) return { state: "done", words: told ? told.says : `Question ${of} is answered.`, now: before, version: "answered" }
      }
      if (found.got !== "data") throw found.got === "problem" ? new Refused(found.problem.code, found.problem.detail) : new Refused("broken", "The question could not be read.")
      const now = found.data as Output<"questions.get">
      before = now
      return now.answered ? { state: "done", words: `${line(now.answered.by.name)} answered: ${quote(now.answered.words, 600)}`, now, version: versionOf(now) } : { state: "waiting", words: `Question ${of} waits on ${line(now.waitsOn)}: ${quote(now.title, 300)} Answer it with: daychain answer ${of}${where}`, now, version: versionOf(now) }
    } }
  }
  if (of.startsWith("job_")) return { again: TOLD_MS, hears: seen => seen.event.id === of, look: async () => {
    const job = await asked(kit, "jobs.get", { job: of }, at)
    return { state: job.state === "done" ? "done" : job.state === "failed" || job.state === "stopped" ? "failed" : "waiting", words: job.says, now: job, version: versionOf(job) }
  } }
  if (of.startsWith("ask_") || ASK_CODE.test(of.toUpperCase())) {
    const ask = kit.asks.get(at.caller, of)
    if (ask) return { again: TOLD_MS, hears: seen => seen.event.id === ask.id, look: async () => {
      const now = await asked(kit, "asks.get", { ask: ask.id }, at), by = now.settledBy ? line(now.settledBy.name) : "Nobody"
      const why = (now.result as { problem?: { detail?: string } } | null)?.problem?.detail ?? "Look at how things stand before you ask again.", code = now.code
      const says = {
        open: `Request ${code} waits for a person. ${now.ways[0] ? `They can answer it with: ${now.ways[0]}` : ""}`.trim(), no: `${by} said no to request ${code}.`, withdrawn: `Request ${code} was taken back.`, ended: `Nobody answered request ${code} in time.`, stale: `Request ${code} counts no more, because things changed. Nothing was done.`,
        yes: `${by} said yes to request ${code}${{ running: ". It is being carried out.", done: ", and it was carried out.", failed: `, and it could not be done: ${why}`, unknown: `, and nobody knows whether it was done. ${why}` }[now.carried ?? "unknown"]}`,
      }[now.state]
      const state: State = now.state === "open" || now.carried === "running" ? "waiting" : now.state === "no" || now.carried === "done" ? "done" : "failed"
      return { state, words: says, now, version: `${now.state} ${now.carried}` }
    } }
  }
  if (/^ch_|^[0-9a-f]{8}-[0-9a-f]{4}-/.test(of)) return { again: WRITTEN_MS, hears: seen => seen.event.id === of, look: async () => {
    const { items } = await asked(kit, "chats.get", { chat: of, limit: 200 }, at), last = [...items].sort((a, b) => a.at - b.at).at(-1) ?? null, state = last?.state ?? "done"
    return { state: state === "streaming" ? "waiting" : state === "failed" ? "failed" : "done", words: state === "streaming" ? "The answer is being written." : last ? quote(last.body || last.error, 3_000) : "Nothing was said yet.", now: last, version: versionOf([last?.id, state]) }
  } }
  const talk = await aimAtTalk(kit, at, of, () => projectOf(kit, at, of, named), (id, project) => aim(kit, at, id, project))
  if (talk) return talk
  const whole = of === "factory", project = whole ? null : kit.ports(at.caller).find(port => port.id === of)?.id ?? refuse("not-found", `There is nothing here that is called ${quote(of, 60)}.`)
  return { again: AGAIN_MS, hears: seen => whole || seen.event.project === project, look: async () => {
    const picture = project === null ? await asked(kit, "factory.status", {}, at) : await asked(kit, "projects.status", { project }, at), working = "working" in picture ? picture.working : picture.agents.length, goals = "goals" in picture ? picture.goals : (await Promise.all(kit.ports(at.caller).filter(port => port.can("goals.list")).map(port => asked(kit, "goals.list", { project: port.id, limit: 200 }, at).then(it => it.items, () => [])))).flat().filter(goal => !isOver(goal))
    const open = picture.waiting.filter(item => item.you)
    return { state: open.length ? "needs-you" : !goals.length && !working ? "done" : "waiting", words: picture.words, now: picture, version: versionOf([picture.waiting, goals, picture.trouble, working]) }
  } }
}

/** The same call, always with the rights of the moment in which it is looked at. */
const live = (at: At): At => ({ ...at, get caller() { return at.still() ?? refuse("signed-out", "Whoever waited was signed out or shut out in between.") } })

export async function waitFor(kit: Kit, input: Input<"events.wait">, given: At): Promise<Output<"events.wait">> {
  const at = live(given), { of, after } = input, ends = Date.now() + Math.min(input.seconds ?? LIMITS.waitSeconds, LIMITS.waitSeconds) * 1_000, target = await aim(kit, at, of, input.project), until: Until = target.until ?? input.until ?? "needs-you-or-done"
  /** Also that something happened is only told to whoever may see it. */
  const hears = (seen: Seen): boolean => { const now = given.still(); return now !== null && kit.hears(now, seen) && target.hears(seen) }
  let stirred = false, wake = (): void => {}
  const stop = kit.events.hear(seen => { if (hears(seen)) { stirred = true; wake() } }), gone = (): void => wake()
  at.signal.addEventListener("abort", gone)
  // A wait that is open when its program is shut out ends with that, and not when its time is over.
  const deaf = given.caller.kind === "program" ? kit.programs.hear(given.caller.program.id, () => { stirred = true; wake() }) : null
  try {
    let first: string | null = null
    for (;;) {
      stirred = false
      const mark = kit.events.mark(), now = await target.look(after), over = now.state === "done" || now.state === "failed"
      // Somebody who names a mark wants to hear of what came since then, and that may have been before this call.
      if (first === null) {
        const early = until === "changed" && after !== undefined && !target.until, since = early ? kit.events.since(after, hears, 1) : null
        if (early && (since === null || since.items.length)) return { reached: true, state: over ? now.state : "changed", words: now.words, now: now.now as never, mark }
        first = now.version
      }
      const reached = over || now.state === "changed" || (until === "changed" ? now.version !== first : now.state === "needs-you" && until !== "done"), left = ends - Date.now()
      if (reached) return { reached: true, state: until === "changed" && !over ? "changed" : now.state, words: now.words, now: now.now as never, mark }
      if (left <= 0 || at.signal.aborted) return { reached: false, state: now.state, words: now.words, now: null, mark }
      if (!stirred) await new Promise<void>(done => { const timer = setTimeout(done, Math.min(left, target.again)); wake = () => { clearTimeout(timer); done() } })
      // Several things often change at once. One look is enough for them.
      if (!at.signal.aborted && Date.now() < ends) await Bun.sleep(CALM_MS)
    }
  } finally { stop(); deaf?.(); at.signal.removeEventListener("abort", gone) }
}
