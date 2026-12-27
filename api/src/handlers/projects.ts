// The factory as a whole, its projects, and stopping and going on.

import type { Output } from "../../operations"
import { isAmbiguous, type At, type Kit, type MakeOwns } from "../kit"
import { type AtWork, factoryWords, isOver, projectWords } from "../pictures"
import { isRefusal, refuse } from "../refuse"
import { enough } from "../rights"
import { line, quote } from "../words"
import { whole as proposalsOf } from "./service"
import { act, foreign, paged, personFor, whoOf, will } from "./shared"

const DAY = 24 * 3_600_000
type Project = Output<"projects.get">
type Waiting = Output<"factory.status">["waiting"][number]
type Trouble = Output<"factory.status">["trouble"][number]

/** One project, also when its engine is silent: that is something to know, and no reason to show nothing. */
export async function projectAt(kit: Kit, port: ReturnType<Kit["ports"]>[number], at: At): Promise<Project> {
  const found = await port.read("projects.get", { project: port.id }, at.signal).catch((error: unknown): Project => {
    if (!isRefusal(error)) throw error
    return { id: port.id, name: port.id, state: "unreachable", reason: error.message, holds: [], counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 0, spend: { today: 0, limit: null, total: 0 }, branch: "", can: [], updated: at.now }
  })
  return { ...found, can: kit.can(port) }
}
/** What waits on a person, the oldest first. `you`: whether the person behind this call may decide it. */
export async function waitingFor(kit: Kit, at: At, projects: readonly Project[], whole: boolean): Promise<Waiting[]> {
  const caller = whoOf(at.caller), found: Waiting[] = [], several = isAmbiguous(kit, at), flag = (project: string): string => (several ? ` --project ${project}` : "")
  // Before anybody works there. A project whose rules were changed goes on with the old ones, and the new ones wait all the same.
  for (const { id, name, waitsFor, since, state } of projects) if (waitsFor === "setup" || waitsFor === "yes") found.push({
    kind: "approval", id, project: id, since: since ?? at.now, you: kit.role(caller, id) === "owner", do: waitsFor === "setup" ? `daychain projects:setup --project ${id}` : `daychain approvals:give --project ${id}`,
    says: waitsFor === "setup" ? `${quote(name, 80)} needs a few answers before anybody can work on it: what it is, how much it may spend, and which model does the work.` : state === "running" || state === "paused" ? `The rules of ${quote(name, 80)} were changed. It goes on with those that you agreed to before, until an owner says yes to the new ones.` : `${quote(name, 80)} is set up. An owner reads what it may do, and says yes. Then it begins.`,
  })
  // One thing for the whole factory: everything stands still, no engine asks about it, and otherwise an owner would read that nothing waits.
  const back = projects.filter(({ holds }) => holds.some(({ reason, liftedBy }) => reason === "restored" && liftedBy === "owner")), one = projects.length === 1 ? back[0] : undefined
  if (back.length) found.push({
    kind: "approval", id: back[0]!.id, project: one?.id ?? null, since: Math.min(...back.flatMap(({ holds }) => holds.filter(({ reason }) => reason === "restored").map(({ since }) => since))), you: back.every(({ id }) => kit.role(caller, id) === "owner"),
    says: `${one && !whole ? quote(one.name, 80) : "The factory"} was put back to an earlier copy, and stands still until an owner has looked at it.`,
    do: `daychain resume${one ? ` ${one.id}` : ""}${[...new Set(projects.flatMap(({ holds }) => holds.filter(({ liftedBy }) => liftedBy === "owner").map(({ reason }) => reason)))].map(reason => ` --lifts ${reason}`).join("")}`,
  })
  await Promise.all(kit.ports(caller).filter(port => projects.some(project => project.id === port.id) && port.can("questions.list")).map(async port => {
    const { items } = await port.read("questions.list", { project: port.id, limit: 200 }, at.signal).catch(() => ({ items: [] }))
    for (const question of items) found.push({ kind: "question", id: question.id, project: port.id, says: quote(question.title, 400), since: question.opened, you: enough(kit.role(caller, port.id), question.needs), do: `daychain answer ${question.id}${flag(port.id)}` })
  }))
  // A goal that could not go on asks no question, and nothing happens to it until somebody looks.
  await Promise.all(kit.ports(caller).filter(port => projects.some(project => project.id === port.id) && port.can("goals.list")).map(async port => {
    const { items } = await port.read("goals.list", { project: port.id, state: ["draft", "contract", "planned", "running", "validating", "paused"], limit: 200 }, at.signal).catch(() => ({ items: [] }))
    // Nobody asks about it either, and until somebody agrees the work goes on by the old list.
    for (const { id, title, proposed } of items) if (proposed) found.push({ kind: "approval", id, project: port.id, says: `${line(kit.known(proposed.by).name)} proposes another list of what will be true after goal ${id}, ${quote(title, 150)}. ${line(proposed.says)}`, since: proposed.since, you: enough(kit.role(caller, port.id), "member"), do: `daychain contracts:list ${id}${flag(port.id)}` })
    for (const goal of items) if (goal.held) found.push({ kind: "approval", id: goal.id, project: port.id, says: `${line(kit.known(goal.held.by).name)} holds goal ${goal.id}, ${quote(goal.title, 150)}.${goal.held.why ? ` The reason: ${quote(goal.held.why, 200)}` : ""}`, since: goal.held.since, you: enough(kit.role(caller, port.id), "member"), do: `daychain goals:resume ${goal.id}${flag(port.id)}` })
    else if (goal.state === "paused" && !goal.questions) found.push({ kind: "approval", id: goal.id, project: port.id, says: `Goal ${goal.id}, ${quote(goal.title, 150)}, stands still. ${line(goal.reason).replace(/^The engine says: /, "")}`.slice(0, 500), since: goal.updated, you: enough(kit.role(caller, port.id), "member"), do: goal.tasks.all ? `daychain goals:get ${goal.id}${flag(port.id)}` : `daychain plans:reject ${goal.id} "what it should do differently"${flag(port.id)}` })
  }))
  for (const ask of kit.asks.list(caller, "open")) if (ask.project === null ? whole : projects.some(project => project.id === ask.project)) {
    const row = kit.asks.row(ask.id)!
    if (row.own) continue
    found.push({ kind: "ask", id: ask.code, project: ask.project, says: `${ask.by.name} asks: ${ask.does[0] ?? ask.operation}`, since: ask.made, you: kit.asks.mine(row, { kind: "person", person: caller.person, signIn: caller.signIn, surface: caller.surface }), do: `daychain confirm ${ask.code}` })
  }
  // They come without their project, so each project is asked for its own.
  if (kit.brought("proposals.list")) await Promise.all(kit.ports(caller).filter(port => projects.some(project => project.id === port.id)).map(async port => {
    for (const item of await proposalsOf<Output<"proposals.list">["items"][number]>(kit, "proposals.list", port.id, at)) if (item.state === "open") found.push({ kind: "proposal", id: item.id, project: port.id, says: item.title, since: at.now, you: kit.role(caller, port.id) === "owner", do: `daychain proposals:confirm ${item.id}` })
  }))
  // One at a time in each project, and only when there is time for it.
  if (kit.brought("improvements.settings")) await Promise.all(projects.map(async ({ id }) => {
    const { asks = null, asked = null } = (await kit.own("improvements.settings", { project: id }, at).catch(() => null)) ?? {}
    if (asks) found.push({ kind: "improvement", id: asks.id, project: id, says: `Shall ${quote(asks.title, 200)} be ${asks.kind === "wish" ? "made" : "repaired"} now?`, since: asked ?? at.now, you: enough(kit.role(caller, id), "member"), do: `daychain improvements:start ${asks.id}${flag(id)}` })
  }))
  return found.sort((a, b) => a.since - b.since)
}
/** The codes of what whoever asks has asked for and nobody has answered. */
const openOf = (kit: Kit, at: At, project: string | null): { open: string[]; program: boolean } => {
  const program = at.caller.kind === "program"
  return { program, open: kit.asks.list(at.caller, "open").filter(ask => (project === null || ask.project === null || ask.project === project) && (program || kit.asks.row(ask.id)?.own)).map(ask => ask.code) }
}
/** Who is at which goal, for the sentences about it. An engine that does not answer leaves them out. */
async function workIn(port: ReturnType<Kit["ports"]>[number], project: Project, at: At): Promise<AtWork> {
  const some = <T>(name: "goals.list" | "agents.list" | "tasks.list", input: object): Promise<T[]> => (port.can(name) && project.state !== "unreachable" ? port.read(name, { project: port.id, limit: 200, ...input } as never, at.signal).then(it => (it as { items: T[] }).items, () => []) : Promise.resolve([]))
  const [goals, agents, tasks] = await Promise.all([some<AtWork["goals"][number]>("goals.list", {}), some<AtWork["agents"][number]>("agents.list", { state: "working" }), some<AtWork["tasks"][number]>("tasks.list", {})])
  return { goals: goals.filter(goal => !isOver(goal)), agents, tasks }
}
export async function troubleOf(kit: Kit, at: At, projects: readonly Project[]): Promise<Trouble[]> {
  const other = await foreign(kit, at), known = ((await kit.own("trouble.list", { limit: 200 }, at))?.items ?? []).filter(item => !other(item))
  const silent = projects.filter(project => project.state === "unreachable" && project.waitsFor !== "start" && !known.some(item => item.id.includes(project.id))).map((project): Trouble => ({ id: `engine:${project.id}`, what: `The engine of ${quote(project.name, 80)} does not answer.`, next: "It is asked again by itself. Its work is kept and goes on when it is there again.", fix: null, since: at.now, fixes: "factory" }))
  return [...known, ...silent]
}

export const projectOwns: MakeOwns = kit => {
  const targets = (at: At, project: string | undefined, name: "work.pause" | "work.resume") => (project !== undefined ? [kit.port(at)] : kit.ports(at.caller).filter(port => port.can(name)))
  const liftable = (project: Project) => project.holds.filter(hold => hold.liftedBy === "owner")
  /** Every project that is meant, with what an owner can lift there. Refused when that is not what the caller saw. */
  async function held(at: At, input: { project?: string; lifts: string[] }) {
    const all = await Promise.all(targets(at, input.project, "work.resume").map(async port => ({ port, project: await port.read("projects.get", { project: port.id }, at.signal) }))), holds = all.filter(({ project }) => liftable(project).length), reasons = new Set(holds.flatMap(({ project }) => liftable(project).map(hold => hold.reason as string)))
    if (reasons.size !== new Set(input.lifts).size || !input.lifts.every(lift => reasons.has(lift))) refuse("changed", reasons.size ? `What an owner can lift now is: ${[...reasons].join(", ")}. You named: ${input.lifts.join(", ") || "nothing"}.` : "Nothing holds the work back that an owner could lift.", { at: "lifts", now: all.map(({ project }) => ({ project: project.id, holds: project.holds })) })
    return holds
  }

  return {
    "factory.status": {
      async run(_, at) {
        const ports = kit.ports(at.caller), projects = await Promise.all(ports.map(port => projectAt(kit, port, at)))
        const [waiting, trouble, work, goals] = await Promise.all([waitingFor(kit, at, projects, true), troubleOf(kit, at, projects), Promise.all(ports.map(async (port, i) => [port.id, await workIn(port, projects[i]!, at)] as const)), Promise.all(ports.filter(port => port.can("goals.list")).map(port => port.read("goals.list", { project: port.id, state: ["done", "done_with_exceptions"], limit: 200 }, at.signal).then(it => it.items, () => [])))])
        const limits = projects.map(project => project.spend.limit), limit = projects.length && limits.every(each => each !== null) ? limits.reduce((all, each) => all! + each!, 0) : null, spend = { today: projects.reduce((all, project) => all + project.spend.today, 0), limit }
        const finished = goals.flat().filter(goal => at.now - goal.updated < DAY).sort((a, b) => b.updated - a.updated), { name } = await kit.about(at)
        const state = projects.some(project => project.state === "running" || project.state === "new") || !projects.length ? "running" : projects.some(project => project.state === "paused") ? "paused" : "stopped"
        return { words: factoryWords({ name, projects, work: new Map(work), waiting, spend, trouble, finished, ...openOf(kit, at, null), several: isAmbiguous(kit, at), now: at.now }), mark: "", name, state, projects, waiting, working: projects.reduce((all, project) => all + project.working, 0), spend, trouble, finished }
      },
    },
    "projects.list": {
      async run(input, at) {
        const own = await kit.own("projects.list", { ...input, archived: input.archived }, at)
        if (own) return { ...own, items: own.items.filter(item => kit.sees(at.caller, item.id)) }
        const all = paged(kit.ports(at.caller), input, port => port.id)
        return { ...all, items: await Promise.all(all.items.map(port => projectAt(kit, port, at))) }
      },
    },
    "projects.get": { run: (_, at) => projectAt(kit, kit.port(at), at) },
    "projects.status": {
      async run(_, at) {
        const port = kit.port(at), project = await projectAt(kit, port, at), late = port.can("decisions.list") && project.state !== "unreachable" ? port.read("decisions.list", { project: port.id, limit: 200, since: at.now - DAY }, at.signal).then(it => it.items, () => []) : Promise.resolve([])
        const [{ goals, agents, tasks }, decided, waiting, trouble] = await Promise.all([workIn(port, project, at), late, waitingFor(kit, at, [project], false), troubleOf(kit, at, [project])])
        const picture = { project, goals: [...goals], agents: [...agents], waiting, decided: decided.slice(0, 50), trouble: trouble.filter(item => item.fixes === "person" || item.id.includes(project.id)) }
        return { words: projectWords({ ...picture, tasks, ...openOf(kit, at, port.id), several: isAmbiguous(kit, at), now: at.now }), mark: "", ...picture }
      },
    },

    "work.pause": {
      async run(input, at) {
        // Where nobody has begun yet there is nothing to hold. It stands in the answer as it is.
        const all = targets(at, input.project, "work.pause"), ports = all.filter(port => port.rests?.()?.no !== "not-now")
        if (!ports.length && all.length) refuse("not-now", "Nobody works there yet, so there is nothing to hold.")
        const ends = await Promise.allSettled(ports.map(port => act(port, "work.pause", input, at)))
        // Whoever wants everything to stop has to hear when a part of it did not.
        const not = ports.flatMap((port, i) => (ends[i]!.status === "rejected" ? [{ port, why: (ends[i] as PromiseRejectedResult).reason as Error }] : []))
        if (not.length === 1 && ports.length === 1) throw not[0]!.why
        if (not.length) refuse("engine-silent", `${ports.length - not.length} of ${ports.length} projects are paused. Not paused: ${not.map(({ port, why }) => `${quote(port.id, 60)} (${isRefusal(why) ? why.message : "a fault in Daychain"})`).join(", ")}`, { retry: 5 })
        return { projects: await Promise.all(all.map(port => projectAt(kit, port, at))) }
      },
    },
    "work.resume": {
      async run(input, at) {
        const holds = await held(at, input)
        for (const { port, project } of holds) await act(port, "work.resume", { lifts: liftable(project).map(hold => hold.reason) }, at)
        return { projects: await Promise.all((input.project === undefined ? holds.map(({ port }) => port) : [kit.port(at)]).map(port => projectAt(kit, port, at))) }
      },
      async would(input, at) {
        const holds = await held(at, input)
        return will(holds.map(({ project }) => `Work goes on in ${quote(project.name, 80)}. This held it back and is lifted: ${liftable(project).map(hold => hold.says.replace(/\.$/, "")).join("; ")}.${project.holds.length > liftable(project).length ? ` This stays: ${project.holds.filter(hold => hold.liftedBy !== "owner").map(hold => hold.says.replace(/\.$/, "")).join("; ")}.` : ""}`))
      },
      async decides(input, at) {
        for (const { port, project } of await held(at, input)) { const why = await personFor(port, "work.resume", { lifts: liftable(project).map(hold => hold.reason) }, at); if (why !== null) return why }
        return null
      },
    },
  }
}
