// Everything that matters now, in a few sentences for a person. No model writes them: they are put together from the record, the same way each
// time. What waits on somebody comes first, then what runs, then the rest. Words from outside stand in quotation marks.

import type { Millis } from "../contract"
import type { Output } from "../operations"
import type { Shapes } from "./ports/shape"
import { named, planOf, workOf } from "./ports/story"
import { count, few, line, listed, quote, span, upper, usd, when } from "./words"

type Goal = Shapes["goal"]
type Task = Shapes["task"]
type Project = Shapes["project"]
type Agent = Shapes["agent"]
type Waiting = Output<"factory.status">["waiting"][number]
type Trouble = Output<"factory.status">["trouble"][number]
const MOST = 2_500
const OVER = ["done", "done_with_exceptions", "canceled"]
/** The most important sentences first, and whole ones only. */
function join(parts: readonly (string | 0 | null | false | undefined)[]): string {
  const all = parts.filter((part): part is string => !!part)
  let text = ""
  for (const [i, part] of all.entries()) { if (text.length + part.length + 1 > MOST - 40) return `${text}\n${upper(count(all.length - i, "more thing"))} is left out.`.replace("things is", "things are"); text += `${text ? "\n" : ""}${part}` }
  return text
}
const few3 = <T>(items: readonly T[], say: (item: T) => string, most = 5): string => `${items.slice(0, most).map(say).join(" ")}${items.length > most ? ` And ${few(items.length - most)} more.` : ""}`

/** `known` false: an engine does not answer, so there can be more than this. "Nothing waits" is only said when it is known. */
function waitingWords(items: readonly Waiting[], now: Millis, known: boolean): string {
  const you = items.filter(item => item.you), others = items.length - you.length
  return [
    // Each on a line of its own, which ends with what to type.
    you.length ? `${upper(count(you.length, "thing waits", "things wait"))} for you:\n${you.slice(0, 4).map(item => `- ${line(item.says)}${now - item.since < 60_000 ? "" : ` It has waited for ${span(now - item.since)}.`}${item.do ? `\n  ${upper(TO_DO[item.kind])}: ${item.do}${item.kind === "improvement" ? `\n  Not now, with: ${item.do.replace("improvements:start", "improvements:later")}` : ""}` : ""}`).join("\n")}${you.length > 4 ? `\nAnd ${few(you.length - 4)} more.` : ""}`
      : known ? "Nothing waits for you." : "Whether something waits for you is not known now.",
    others && `${upper(count(others, "thing waits", "things wait"))} for somebody else.`,
  ].filter(Boolean).join("\n")
}
const TO_DO: Record<Waiting["kind"], string> = { question: "answer it with", ask: "say yes or no with", proposal: "look at it with", approval: "go on with", improvement: "yes, with" }

/** Its name, and the id by which every call and command knows it. */
const called = (project: Pick<Project, "id" | "name">): string => `${quote(project.name, 80)}${project.id === project.name ? "" : ` (${project.id})`}`
/** The whole command, with each reason that somebody has to have seen. */
const goesOn = ({ id, holds }: Project): string => { const lifts = holds.filter(hold => hold.liftedBy === "owner").map(hold => ` --lifts ${hold.reason}`); return lifts.length ? `An owner can let it go on with: daychain resume ${id}${lifts.join("")}.` : "" }
/** What somebody asked for and did not go on with. Nothing else reminds of it. */
const openLine = (codes: readonly string[], program: boolean): string | null => (!codes.length ? null : program ? `${upper(count(codes.length, "request of yours waits", "requests of yours wait"))} on a person: ${codes.slice(0, 8).join(", ")}.` : `${upper(count(codes.length, "request of your own is", "requests of your own are"))} still open. See ${codes.length === 1 ? "it" : "them"} with: daychain asks:list`)
const money = (spend: { today: number; limit: number | null }): string => `Today it cost ${usd(spend.today)}${spend.limit === null ? "" : ` of at most ${usd(spend.limit)}`}.`
const troubleLine = (item: Trouble): string => `${line(item.what)} ${line(item.next)}${item.fix ? ` What you can do: ${line(item.fix)}` : ""}`
const flag = (several: boolean, project: string): string => (several ? ` --project ${project}` : "")
const give = (several: boolean, project: string): string => `daychain goal "what will be true when it is done"${flag(several, project)}`

/** "since 11:24 (3 minutes)". The number alone says little, and the time alone has to be worked out. */
const sinceThen = (at: Millis, now: Millis): string => `since ${when(at, now).replace(/^(at|on) /, "")}${now - at < 60_000 ? "" : ` (${span(now - at)})`}`
/** An agent with a name of its own is a stranger to whoever reads it the first time, so what it is stands beside it. */
const whoIs = ({ name, role }: Agent): string => { const is = role.replaceAll("_", " "); return line(name).toLowerCase().startsWith(is) ? line(name) : `${line(name)} (${is})` }
/** One project at work: who does what, since when, and what comes then. */
export type AtWork = { goals: readonly Goal[]; agents: readonly Agent[]; tasks: readonly Task[] }
function workLines(goal: Goal, { agents, tasks }: Omit<AtWork, "goals">, now: Millis, several: boolean): string[] {
  const mine = tasks.filter(task => task.goal === goal.id), of = (agent: Agent): Task | undefined => mine.find(task => task.id === agent.task), busy = agents.filter(agent => (agent.task ? of(agent) : agent.goal === goal.id)), waits = mine.filter(task => task.status === "todo" && !busy.some(agent => agent.task === task.id)), stuck = waits.filter(task => !task.waiting && !task.blockedBy.length)
  return [
    ...few4(busy, agent => { const task = of(agent), [does, then] = workOf(agent.role, { on: task ? named(task.id, task.title) : goal.id, whole: !task, ...planOf(goal) }); return `- ${whoIs(agent)} ${does}, ${sinceThen(agent.since, now)}.${then ? ` ${then}` : ""}` }),
    ...few4(waits.filter(task => task.waiting), task => `- ${named(task.id, task.title)}, waits for an answer.`),
    ...few4(waits.filter(task => !task.waiting && task.blockedBy.length), task => `- ${named(task.id, task.title)}, waits for ${listed(task.blockedBy)}.`),
    ...(stuck.length ? [`- ${upper(count(stuck.length, "more task waits", "more tasks wait"))} for ${stuck.length === 1 ? "its" : "their"} turn.`] : []),
    ...(busy.length || goal.questions || goal.state === "paused" ? [] : [`- Nobody works on it at this moment.${mine.length ? "" : " It begins as soon as somebody is free."} What happens can be followed with: daychain follow${flag(several, goal.project)}`]),
  ]
}
const few4 = <T>(items: readonly T[], say: (item: T) => string): string[] => [...items.slice(0, 4).map(say), ...(items.length > 4 ? [`- And ${few(items.length - 4)} more.`] : [])]
const doneOf = ({ tasks: { all, done } }: Goal): string => (!all ? "" : done === 0 ? ` ${all === 1 ? "Its one task is not done yet" : `None of its ${few(all)} tasks is done yet`}.` : done === all ? ` ${all === 1 ? "Its one task is done" : `All ${few(all)} tasks are done`}.` : ` ${upper(few(done))} of ${few(all)} tasks ${done === 1 ? "is" : "are"} done.`)
/** A goal that is not over, with everybody who is at it. */
const goalLines = (goal: Goal, work: AtWork, o: { now: Millis; several: boolean }): string => [
  `${goal.state === "paused" ? `${named(goal.id, goal.title)}, stands still.` : goal.questions && !work.agents.length ? `${named(goal.id, goal.title)}, goes on when it has its answer.` : `The factory works on ${named(goal.id, goal.title)}.`}${doneOf(goal)}`, ...workLines(goal, work, o.now, o.several),
].join("\n")
/** Null: another line has said all there is, that it waits for somebody or that its engine does not answer. */
function stateLines(project: Project, work: AtWork | undefined, o: { now: Millis; several: boolean; trouble: readonly Trouble[] }): string | null {
  if (project.waitsFor === "start") return `${called(project)} is just starting. In a few seconds it takes work: ${give(o.several, project.id)}`
  // That is said with what waits for somebody.
  if (project.waitsFor && project.state !== "running" && project.state !== "paused") return null
  if (project.state === "unreachable") return o.trouble.length ? null : `The engine of ${called(project)} does not answer.`
  if (project.state !== "running" && project.state !== "new") return `${called(project)} is ${project.state}. ${project.holds.length ? [...project.holds.map(hold => [line(hold.says), { owner: "", itself: "It ends by itself.", administrator: "Whoever runs the server ends it.", nobody: "It does not go on here." }[hold.liftedBy]].filter(Boolean).join(" ")), goesOn(project)].filter(Boolean).join(" ") : line(project.reason)}`
  const open = (work?.goals ?? []).filter(goal => !isOver(goal))
  if (!open.length) return project.working && !work ? `${called(project)} works: ${count(project.working, "agent")} at it.` : `${called(project)} has nothing to do. Give it work with: ${give(o.several, project.id)}`
  return `${o.several ? `${called(project)}:\n` : ""}${open.slice(0, 3).map(goal => goalLines(goal, work!, o)).join("\n")}${open.length > 3 ? `\nAnd ${few(open.length - 3)} more goals.` : ""}`
}

export const factoryWords = (o: { several?: boolean; name: string; projects: readonly Project[]; work?: ReadonlyMap<string, AtWork>; waiting: readonly Waiting[]; spend: { today: number; limit: number | null }; trouble: readonly Trouble[]; finished: readonly Goal[]; open?: readonly string[]; program?: boolean; now: Millis }): string => { const several = o.several ?? o.projects.length > 1; return join([
  waitingWords(o.waiting, o.now, !o.projects.some(isSilent)), o.trouble.length && `Something is wrong. ${few3(o.trouble, troubleLine, 4)}`,
  ...o.projects.slice(0, 8).map(project => stateLines(project, o.work?.get(project.id), { ...o, several })), o.projects.length > 8 && `And ${few(o.projects.length - 8)} more projects.`,
  !o.projects.length && `There is no project here yet, or none that you may see. Make one with: daychain projects:create --name "Garden shop"`,
  o.finished.length && `Finished in the last day: ${few3(o.finished, goal => `${goal.id}, ${quote(goal.title, 100)}.`)} See what it can do now with: daychain goals:get ${o.finished[0]!.id}${flag(several, o.finished[0]!.project)}`,
  o.spend.today > 0 && `${money(o.spend)}${o.projects.length > 1 ? ` By project: ${few3(o.projects, project => `${project.id} ${usd(project.spend.today)}${project.spend.limit === null ? "" : ` of ${usd(project.spend.limit)}`}.`, 8)}` : ""}`,
  openLine(o.open ?? [], o.program ?? false),
]) }
const isSilent = (project: Project): boolean => project.state === "unreachable" && project.waitsFor !== "start"

export const projectWords = (o: { several?: boolean; project: Project; goals: readonly Goal[]; tasks?: readonly Task[]; agents: readonly Agent[]; waiting: readonly Waiting[]; decided: readonly Shapes["decision"][]; trouble: readonly Trouble[]; open?: readonly string[]; program?: boolean; now: Millis }): string => join([
  waitingWords(o.waiting, o.now, !isSilent(o.project)), o.trouble.length && few3(o.trouble, troubleLine, 3), stateLines(o.project, { goals: o.goals, agents: o.agents, tasks: o.tasks ?? [] }, { ...o, several: o.several ?? false }),
  o.decided.length && `Agents decided ${count(o.decided.length, "thing")} without a person in the last day. The latest: ${quote(o.decided[0]!.summary, 200)}. All of them: daychain decisions:list${flag(o.several ?? false, o.project.id)}`, o.project.spend.today > 0 && money(o.project.spend), openLine(o.open ?? [], o.program ?? false),
])

const NEXT: Record<Goal["state"], string> = {
  draft: "It is being written down what will be true when it is done.", contract: "It is agreed what will be true, and now it is divided into tasks.", planned: "Its plan waits for a yes.", running: "It is being built.", validating: "The finished product is being tried out.",
  done: "It is done.", done_with_exceptions: "It is done, except for what is not proven.", paused: "It stands still.", canceled: "It was cancelled.",
}
export function goalWords(o: Omit<Output<"goals.get">, "words" | "mark">, now: Millis, more: { agents?: readonly Agent[]; several?: boolean } = {}): string {
  const { goal, tasks, questions, findings, validation, contract } = o, several = more.several ?? false, over = isOver(goal), done = goal.state === "done" || goal.state === "done_with_exceptions", at = flag(several, goal.project)
  // The words of the engine are for its record. A person hears them only where nothing else says why.
  // What the tester met beside the points belongs to what an owner has to know at the end.
  const met = done ? /The user also met: (.+?)"?$/s.exec(line(goal.reason))?.[1] : undefined
  const why = ["paused", "canceled"].includes(goal.state) ? line(goal.reason).replace(/^The engine says: /, "") : ""
  const points = contract?.assertions ?? [], of = (id: string) => validation?.verdicts.find(verdict => verdict.assertion === id), title = (id: string): string => quote(points.find(point => point.id === id)?.title ?? id, 200)
  const proven = points.filter(({ id }) => of(id)?.result === "pass"), open = points.filter(({ id }) => of(id)?.result !== "pass"), list = (all: readonly { id: string }[], say: (id: string) => string): string => all.slice(0, 20).map(({ id }) => `\n- ${say(id)}`).join("") + (all.length > 20 ? `\n- And ${few(all.length - 20)} more.` : "")
  return join([
    `${goal.id}, ${quote(goal.title)}. ${planOf(goal).again ? NEXT.draft : NEXT[goal.state]}${why ? ` ${why}` : ""}${done ? ` It took ${span(goal.updated - goal.created)}.` : ""}`,
    done && proven.length > 0 && `What it can do now:${list(proven, title)}`,
    done && (validation ? open.length > 0 && `Not proven:${list(open, id => { const found = of(id); return `${title(id)}: ${found ? `${found.result === "fail" ? "it is not right" : "nobody could tell"}. ${quote(found.observed, 200)}` : "it was not tried in the last check."}` })}` : "Nobody has tried out the finished product yet, so nothing of it is proven."),
    met && `Whoever tried it out also met this, which nobody has agreed on or repaired: ${quote(met, 600)}`,
    questions.length > 0 && !over && few3(questions, question => `${question.id} waits for ${question.needs === "owner" ? "an owner" : "an answer"}: ${quote(question.title, 200)}. Answer it with: daychain answer ${question.id}${at}`, 3),
    !over && doneOf(goal).trim(),
    !over && goal.state !== "paused" && workLines(goal, { agents: more.agents ?? [], tasks }, now, several).join("\n"),
    findings.length > 0 && `${upper(count(findings.length, "fault is", "faults are"))} open. The worst: ${quote([...findings].sort((a, b) => ["blocker", "major", "minor"].indexOf(a.severity) - ["blocker", "major", "minor"].indexOf(b.severity))[0]!.what, 200)}.`,
    !done && validation && `Tried out ${when(validation.ended ?? validation.started, now)}: ${validation.verdicts.filter(verdict => verdict.result === "pass").length} of ${count(validation.verdicts.length, "point")} proven.`,
    !over && points.length > 0 && `${upper(count(points.length, "point"))} will be true when it is done. Read them with: daychain contracts:get ${goal.id}${at}`,
    done && `To try it, get a copy of the project with: daychain result${at}\nGo on with: ${give(several, goal.project)}`,
    `It cost ${usd(goal.spent)}${goal.budget === null ? "" : ` of at most ${usd(goal.budget)}`}.`,
  ])
}
/** Where a task is, in place of the engine's name for the stage. */
const STAGE: Record<string, string> = { tests: "The tests for it are being written.", code: "It is being built.", check: "It is being tested.", review: "Another agent looks it over.", sign: "Its sensitive part is being looked at.", merge: "It is going into the project.", rescue: "Somebody looks for the reason why it does not succeed." }
/** `names`: what the agents are called, by their id. */
export function taskWords(o: Omit<Output<"tasks.get">, "words" | "mark">, now: Millis, names: ReadonlyMap<string, string> = new Map()): string {
  const { task, attempts, findings, handoffs, change } = o, last = attempts[0], works = attempts.filter(attempt => attempt.outcome === "running"), refused = attempts.filter(attempt => attempt.outcome === "rejected"), open = findings.filter(finding => finding.state === "open")
  const nameOf = (seat: string): string => { const name = names.get(seat); return name ? line(name) : agentName(seat) }
  return join([
    `${named(task.id, task.title)}, ${{ todo: "is to do.", in_progress: "is being worked on.", in_review: "is being checked.", done: "is done and in the project.", canceled: "was dropped." }[task.status]}${["in_progress", "in_review"].includes(task.status) && STAGE[task.stage] ? ` ${STAGE[task.stage]}` : ""}`,
    task.waiting && "It waits for an answer. daychain questions:list shows what is asked.", task.blockedBy.length > 0 && `First ${listed(task.blockedBy)} ${task.blockedBy.length === 1 ? "has" : "have"} to be done.`,
    works.length > 0 ? `${upper(listed(works.map(attempt => `${nameOf(attempt.agent)} is at it ${sinceThen(attempt.started, now)}`)))}.` : !["done", "canceled"].includes(task.status) && !task.blockedBy.length && !task.waiting && line(task.reason),
    refused.length > 0 && `${upper(count(refused.length, "try was", "tries were"))} not accepted. The last time: ${quote(refused[0]!.detail || refused[0]!.reason, 300)}.`, last && works.length === 0 && last.outcome !== "rejected" && !["done", "canceled"].includes(task.status) && `The last try, by ${nameOf(last.agent)}, ${last.outcome === "accepted" ? "was accepted" : last.outcome === "stopped" ? "was stopped" : "was lost, and not because of the work"}.`,
    open.length > 0 && `${upper(count(open.length, "fault is", "faults are"))} open. The first: ${quote(open[0]!.what, 200)}.`, handoffs[0]?.next && `What to do next, in the words of the agent: ${quote(handoffs[0].next, 300)}.`,
    change && change.files.length > 0 && `The change touches ${count(change.files.length, "file")}, ${change.files.reduce((n, file) => n + file.added, 0)} lines more and ${change.files.reduce((n, file) => n + file.removed, 0)} fewer. Read it with: daychain changes:diff ${task.id}`, `It cost ${usd(task.cost)}.`,
  ])
}
const agentName = (seat: string): string => upper(seat.replaceAll(/[-_]/g, " "))

type Event = Output<"events.since">["items"][number]
const NAMES: [string, (n: number) => string][] = [
  ["question.asked", n => count(n, "question was asked", "questions were asked")], ["ask.made", n => count(n, "request was made", "requests were made")], ["goal.done", n => count(n, "goal was finished", "goals were finished")], ["goal.canceled", n => count(n, "goal was cancelled", "goals were cancelled")], ["goal.created", n => count(n, "goal was made", "goals were made")],
  ["task.merged", n => count(n, "task was done", "tasks were done")], ["finding.reported", n => count(n, "fault was reported", "faults were reported")], ["decision.made", n => count(n, "thing was decided", "things were decided")], ["attempt.started", n => count(n, "try began", "tries began")], ["message.posted", n => count(n, "message was written", "messages were written")],
]
/** What stands for itself comes in full, the rest is counted. */
export function sinceWords(items: readonly Event[], o: { more: boolean; spent: number | null }): string {
  if (!items.length) return "Nothing happened since then."
  const counted = NAMES.flatMap(([type, say]) => { const n = items.filter(item => item.type === type).length; return n ? [say(n)] : [] }), LOUD = ["question.asked", "ask.made", "goal.done", "goal.canceled", "work.held", "trouble.began", "work.resumed", "trouble.ended", "task.merged"]
  return join([
    counted.length ? `${upper(listed(counted))}.` : `${upper(count(items.length, "thing"))} changed.`, ...LOUD.flatMap(type => items.filter(item => item.type === type)).slice(0, 12).map(item => line(item.says)), o.spent !== null && o.spent > 0 && `It cost ${usd(o.spent)}.`, o.more && "There is more: ask again with the new mark.",
  ])
}
export const isOver = (goal: Pick<Goal, "state">): boolean => OVER.includes(goal.state)
