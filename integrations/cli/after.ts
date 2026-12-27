// What a person reads after a command: in place of the record a sentence that says what happened, and then what comes next with the command for
// it. Only where the answer itself does not say it. `--whole` shows the record.

import { isBuilt, operation, type Name, type Output } from "../../api/operations"
import { STATES } from "./better"
import { sent } from "./said"

type Lines = (string | false | null | undefined)[]
type For = { /** ` --project shop`, where somebody had to name it. */ project: string; whole: boolean; /** The command waits by itself. */ waits: boolean }
type Table = { [N in Name]?: (data: Output<N>, at: For) => Lines }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const quoted = (text: string, most = 200): string => { const line = text.replace(/\s+/g, " ").trim(); return JSON.stringify(line.length > most ? `${line.slice(0, most - 1)}…` : line) }
const goalLine = (project: string): string => `daychain goal "what will be true when it is done"${project}`
/** With the day, unless it is today. */
const when = (time: number): string => `${new Date(time).toDateString() === new Date().toDateString() ? "" : `${new Date(time).getDate()} ${new Date(time).toLocaleString("en", { month: "short" })} `}${at(time)}`
const at = (time: number): string => `${String(new Date(time).getHours()).padStart(2, "0")}:${String(new Date(time).getMinutes()).padStart(2, "0")}`
const held = ({ projects }: Output<"work.pause">): Lines => projects.map(({ name, state, holds }) => (state === "running" ? `${quoted(name)} goes on.` : `${quoted(name)} is ${state === "unreachable" ? "not there now" : state}.${holds.map(({ says }) => ` ${says}`).join("")}${state === "paused" ? " What agents had begun they finish." : ""}`))

type Message = Output<"messages.get">
/** Whether somebody still has to answer it. */
const isOpen = ({ turns = [] }: Message): boolean => turns.some(({ who, state }) => who !== null && ["waits", "read", "looking", "passed"].includes(state))
const answerLine = (message: Message, { project, waits }: For): string | false => !waits && isOpen(message) && `The answer: daychain wait ${message.id}${project}`

type Improvement = Output<"improvements.start">
const better = ({ id, title, state, into, reason }: Improvement): Lines => [`${id}, ${quoted(title)}. ${into === null ? STATES[state] : `Part of ${into}`}. ${reason}`]
/** An address for reports, with what is shown this one time. */
const opened = ({ inlet, secret, link, how }: Output<"inlets.create">): Lines => [
  `${quoted(inlet.name)} (${inlet.id}) takes reports at ${inlet.url}`, inlet.reach,
  ...(secret === null ? ["The other service signs with the key that you gave. It is not shown again."] : ["The key, which is shown once. Keep it in a safe place now:", `  ${secret}`]),
  ...(link === null ? [] : ["The address with the key in it, for a service that can be given nothing else. Whoever has it can send reports:", `  ${link}`]),
  "What to do at the other service:", ...how.map((step, i) => `  ${i + 1}. ${step}`),
]
const FORM: Record<Output<"inlets.remove">["form"], string> = { plain: "a monitor, a form or curl", github: "GitHub", sentry: "Sentry", standard: "Standard Webhooks" }

/** Where there are sentences, the record is folded. */
const told: Table = {
  "signals.report": ({ says }) => [says],
  "improvements.start": better, "improvements.later": better, "improvements.edit": better, "improvements.place": better, "improvements.decline": better, "improvements.open": better, "improvements.repaired": better, "improvements.join": better, "improvements.unjoin": better, "improvements.keep_here": better,
  "inlets.create": opened, "inlets.renew": opened, "inlets.remove": ({ id, name }) => [`${quoted(name)} (${id}) is closed. Whatever is sent there now is turned away.`],
  "inlets.list": ({ items }) => items.flatMap(({ id, name, form, url, state, last, reach }) => [`${id}  ${name}`, `    For ${FORM[form]}, at ${url}`, `    ${state === "off" ? "It takes nothing, because the project is put away." : last === null ? "Nothing has come in yet." : `Something came in last at ${when(last)}.`}${reach === null ? "" : ` ${reach}`}`]),
  "goals.create": ({ id, title }) => [`${id} has begun: ${quoted(title)}.`, "First it is written down what will be true when it is done, then it is divided into tasks, built and tried out."],
  "goals.cancel": ({ id, title }) => [`${id}, ${quoted(title)}, is cancelled. What is in the project already stays there.`],
  "tasks.create": ({ id, title }) => [`${id} is on the list: ${quoted(title)}.`],
  "tasks.retry": ({ id, title }) => [`${id}, ${quoted(title)}, is tried again.`],
  "tasks.cancel": ({ id, title }) => [`${id}, ${quoted(title)}, is dropped.`],
  "plans.reject": ({ id, title }) => [`${id}, ${quoted(title)}, is planned again with your note.`],
  "messages.post": sent, "messages.again": sent, "messages.withdraw": ({ id, wish, promise }) => [wish?.says ?? promise?.says ?? `What came of ${id} is taken back.`],
  "work.pause": held, "work.resume": held,
  "tasks.why": ({ says, waitsFor, next }, { project }) => [says, ...waitsFor.map(({ kind, id }) => kind === "question" && id !== null && `Answer it with: daychain answer ${id}${project}`), next],
  "trouble.list": ({ items }) => [!items.length && "Nothing is wrong that the factory knows of."],
  "questions.answer": ({ id, answered, options }) => { const chosen = options.find(({ id }) => id === answered?.option); return answered ? [`${id} is answered: ${quoted(answered.words || chosen?.label || "", 1_000)}.${chosen?.leadsTo ? ` ${chosen.leadsTo}` : ""}`] : [] },
  "approvals.give": ({ asks, problems }) => [!asks.length && !problems.length && "You said yes. The factory starts for this project now, which takes a few seconds."],
  "jobs.get": ({ id, state, says, result, error, made }) => [
    state === "waits" ? `It waits for its turn: ${says}` : state === "running" ? `${says} It began at ${at(made)}.` : says,
    ...(state === "done" && isRecord(result) && Array.isArray(result["notes"]) ? result["notes"].filter(note => typeof note === "string") : []),
    ...(isRecord(error) ? [error["detail"] !== says && typeof error["detail"] === "string" && error["detail"], typeof error["next"] === "string" && error["next"]] : []),
    (state === "waits" || state === "running") && `It goes on by itself. This comes back when it has ended: daychain wait ${id}`,
  ],
}
const next: Table = {
  "improvements.list": ({ items }, { project }) => { const first = items.find(({ state }) => state === "new") ?? items[0]; return [first && `Read one with: daychain improvement ${first.id}${project}`, first?.state === "new" && `When it is right as it stands there, say so: daychain improvements:edit ${first.id} --understood${project}`] },
  "improvements.get": ({ improvement: { id, state } }, { project }) => [
    state === "new" && `When it is right as it stands there, say so: daychain improvements:edit ${id} --understood${project}`, ["new", "ready"].includes(state) && `Make a goal of it now: daychain improvements:start ${id}${project}`,
    ["new", "ready"].includes(state) && `Put it aside: daychain improvements:decline ${id} "why"${project}`, ["declined", "quiet", "better", "watching"].includes(state) && `Bring it back: daychain improvements:open ${id}${project}`,
  ],
  "signals.report": ({ improvement }, { project }) => [improvement !== null && `Read it with: daychain improvement ${improvement.id}${project}`],
  "inlets.create": ({ inlet }, { project }) => [`What came in and what became of it: daychain inlets:deliveries ${inlet.id}${project}`],
  "inlets.list": ({ items }, { project }) => [items[0] ? `What came in and what became of it: daychain inlets:deliveries ${items[0].id}${project}` : `Other services cannot send reports yet. An owner makes an address for one with: daychain inlets:create "Errors of the shop"${project}`],
  "approvals.get": ({ asks, problems, folded }, { project, whole }) => [
    !asks.length && !problems.length && "Nothing waits for a yes.", !whole && rest(folded, project), asks.length > 0 && !problems.length && `An owner says yes to it with: daychain approvals:give${project}`,
  ],
  "projects.setup": ({ asks, problems, folded }, { project, whole }) => [!whole && rest(folded, project), asks.length > 0 && !problems.length && `Nobody works on it before an owner says yes to this: daychain approvals:give${project}`],
  "approvals.give": ({ asks, problems }, { project }) => [!asks.length && !problems.length && `Then give it work with: ${goalLine(project)}`],
  "projects.found": ({ project }) => [`Answer the questions about it with: daychain projects:setup --project ${project}`],
  "projects.list": ({ items }) => [!items.length && 'Make the first one with: daychain projects:create --name "Garden shop"'],
  "jobs.get": ({ operation, state, project, result }) => [state === "done" && operation === "projects.create" && project !== null && (isRecord(result) && result["hasFactory"] === true ? `Read what it may do, and say yes: daychain approvals:give --project ${project}` : `Answer them with: daychain projects:setup --project ${project}`)],
  "goals.create": (_, { project }) => ["Before that you may be asked something. This tells what happens, and what waits for you:", `  daychain follow${project}`],
  "goals.list": ({ items }, { project }) => [!items.length && `Give it work with: ${goalLine(project)}`],
  "goals.get": ({ goal }, { project, whole }) => [!whole && `Every point, task and check of it: daychain goals:get ${goal.id} --whole${project}`],
  "tasks.get": ({ task }, { project, whole }) => [!whole && `What was tried, said and found: daychain tasks:get ${task.id} --whole${project}`],
  "models.list": () => ["Another one is there when its program is signed in. Which are: daychain accounts:list"],
  "goals.cancel": (_, { project }) => [`Give it other work with: ${goalLine(project)}`],
  "work.pause": ({ projects }) => [projects.length > 0 && `An owner lets it go on with: daychain resume${projects.length === 1 ? ` ${projects[0]!.id}` : ""}`],
  "plans.reject": (_, { project }) => [`What happens now: daychain follow${project}`],
  "work.resume": () => ["What it works on: daychain status"],
  "questions.answer": ({ answered }, { project }) => [answered && `What happens now: daychain follow${project}`],
  "questions.list": ({ items }, { project }) => { const open = items.find(({ answered }) => !answered); return [open && `Read one and answer it with: daychain answer ${open.id}${project}`] },
  "changes.get": ({ id, state }, { project }) => [state === "waits-for-yes" && `It waits for a yes. Its lines: daychain changes:diff ${id}${project}`, state === "waits-for-yes" && `Then: daychain changes:approve ${id}${project}`],
  "changes.diff": ({ change, part, files }, { project }) => { const other = part === "code" ? "tests" as const : "code" as const, left = files.filter(file => file.part === other).length; return [left > 0 && `${left === 1 ? "One file" : `${left} files`} with ${other === "tests" ? "tests" : "code"} ${left === 1 ? "is" : "are"} not shown: daychain changes:diff ${change} --part ${other}${project}`] },
  "plans.get": ({ goal, state }, { project }) => [state === "waits-for-yes" && `It waits for a yes: daychain plans:approve ${goal}${project}`],
  "questions.get": ({ id, answered }, { project }) => [!answered && `Answer it with: daychain answer ${id}${project}`],
  "messages.post": (message, at) => [answerLine(message, at)], "messages.again": (message, at) => [answerLine(message, at)],
  "messages.get": (message, at) => [
    answerLine(message, at), message.turns?.some(({ again }) => again) && `Ask once more: daychain messages:again ${message.id}${at.project}`,
    message.wish && ["with-quin", "work", "goal"].includes(message.wish.state) && `This comes back when the wish is done: daychain wait ${message.wish.id}${at.project}`,
    message.wish?.back && isBuilt(operation("messages.withdraw")) && `Take the wish back: daychain messages:withdraw ${message.id}${at.project}`,
  ],
}
const rest = (folded: number | undefined, project: string): string | null => (folded ? `${folded} more ${folded === 1 ? "setting is as Daychain brings it" : "settings are as Daychain brings them"} for every new project. Read ${folded === 1 ? "all of it" : "all of them"} with: daychain approvals:get --whole${project}` : null)

const lines = (table: Table, name: Name, data: unknown, o: { project?: string | null; whole?: boolean; waits?: boolean }): string[] => ((table[name] as ((data: unknown, at: For) => Lines) | undefined)?.(data, { project: o.project ? ` --project ${o.project}` : "", whole: o.whole ?? false, waits: o.waits ?? false }) ?? []).filter((line): line is string => typeof line === "string" && line !== "")
export const instead = (name: Name, data: unknown, o: { project?: string | null } = {}): string[] => lines(told, name, data, o)
export const afterwards = (name: Name, data: unknown, o: { project?: string | null; whole?: boolean; waits?: boolean } = {}): string[] => lines(next, name, data, o)
