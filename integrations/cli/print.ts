// An answer for a person at a terminal. It is made from the schema of the operation, so a new operation reads well without a line here.
// `say` of the terminal writes out hidden characters, so nothing that an agent wrote can move the cursor or hide a line.

import { bold, dim, green, red, yellow } from "../../cli/src/terminal"
import type { Trial, WayContext } from "../../api/contract"
import { commandsAt, fault, isTime, nameOf, nextTyped, target, type JsonSchema, type Name, type Operation, type Output } from "../../api/operations"
import { afterwards, instead } from "./after"
import { printList, printOne, printTexts } from "./better"
import { printFile, printFolder, printPlaces } from "./repository"
import { printMessage, printPage, printRooms, type Message, type Page } from "./said"

type Terminal = Pick<WayContext["terminal"], "say">
type Thing = Record<string, unknown>
const isThing = (value: unknown): value is Thing => typeof value === "object" && value !== null && !Array.isArray(value)
const cut = (text: string, most: number): string => { const line = text.replace(/\s+/g, " ").trim(); return line.length > most ? `${line.slice(0, most - 1)}…` : line }

export const label = (field: string): string => field.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`).replaceAll("_", " ")
const inner = (schema: JsonSchema): JsonSchema => { const s = target(schema); return s.anyOf ? target(s.anyOf.find(part => target(part).type !== "null") ?? {}) : s }
/** The name of the shape, also of one that may be missing. */
const shapeOf = (schema: JsonSchema): string | null => nameOf(schema) ?? (schema.anyOf ? schema.anyOf.map(nameOf).find(Boolean) ?? null : null)
const isMoney = (schema: JsonSchema): boolean => [schema.type].flat().includes("number") && (schema.examples?.[0] === 4.2 || /[Dd]ollar/.test(schema.description ?? ""))

export const clock = (at: number, now = Date.now()): string => {
  const date = new Date(at), today = new Date(now), time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
  if (date.toDateString() === today.toDateString()) return time
  return `${date.getDate()} ${date.toLocaleString("en", { month: "short" })}${date.getFullYear() === today.getFullYear() ? "" : ` ${date.getFullYear()}`} ${time}`
}
export const money = (dollars: number): string => `$${dollars.toFixed(2)}`
const size = (bytes: number): string => (bytes < 1_000 ? `${bytes} bytes` : bytes < 1e6 ? `${(bytes / 1e3).toFixed(1)} kB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(2)} GB`)

const MANY = 16
/** Several texts as one: with commas between names, and with nothing between sentences that have their own sign at the end. */
const joined = (texts: readonly unknown[]): string => texts.map((text, i) => { const now = String(text).trim(), last = i === texts.length - 1; return last ? now : /[.:;,!?]$/.test(now) ? `${now} ` : `${now}, ` }).join("")
/** One value on one line, or null when it needs more than that. */
function short(value: unknown, schema: JsonSchema, field = ""): string | null {
  const s = inner(schema)
  if (value === null || value === undefined || value === "") return "-"
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "number") return isTime(s) ? clock(value) : isMoney(s) ? money(value) : field === "bytes" ? size(value) : field === "part" ? `${Math.round(value * 100)}%` : String(value)
  if (typeof value === "string") return value.includes("\n") ? null : value
  if (Array.isArray(value)) return value.every(item => typeof item !== "object" || item === null) ? (!value.length ? "none" : value.length > MANY ? `${value.length}: ${value.slice(0, 8).join(", ")} and ${value.length - 8} more. --json has them all` : joined(value)) : value.length ? null : "none"
  if (isThing(value) && shapeOf(schema) === "ModelPick") return `${[value["provider"], value["program"]].find(Boolean) ?? ""}${value["model"] ? `/${value["model"]}` : ""}${value["effort"] ? ` (${value["effort"]})` : ""}`
  if (isThing(value) && shapeOf(schema) === "Actor") return `${value["name"]}${value["for"] ? ` (for ${value["for"]})` : ""}`
  if (isThing(value) && typeof value["kind"] === "string" && typeof value["id"] === "string" && Object.keys(value).length === 2) return `${value["kind"]} ${value["id"]}`
  return null
}

const ID = ["id", "code", "key", "name", "file"], TITLE = ["title", "name", "says", "summary", "label", "what", "does", "body", "text", "about", "operation", "note"], STATE = ["state", "status", "outcome", "result", "verdict"], SKIP = ["mark", "seen", "version", "created"]
/** The value at a path of `brief`, such as spend.today, with its schema. */
function at(value: unknown, schema: JsonSchema, path: string): [unknown, JsonSchema] {
  for (const field of path.split(".")) { schema = inner(schema).properties?.[field] ?? {}; value = isThing(value) ? value[field] : undefined }
  return [value, schema]
}

/** Things inside of a thing on one line: how many are how, or which they are. "3 pass, 1 fail" is mostly what somebody came for. */
function counted(value: unknown[], schema: JsonSchema): string {
  const of = inner(inner(schema).items ?? {}).properties ?? {}, state = STATE.find(field => field in of), found = value.filter(isThing)
  if (state) { const by = new Map<string, number>(); for (const item of found) { const how = String(item[state]); by.set(how, (by.get(how) ?? 0) + 1) } return [...by].map(([how, many]) => `${many} ${how}`).join(", ") }
  const field = [...ID, ...TITLE].find(name => name in of) ?? Object.keys(of)[0]
  const names = field ? found.flatMap(item => { const text = short(item[field], of[field]!); return text && text !== "-" ? [cut(text, 60)] : [] }) : []
  return names.length > 6 ? `${names.slice(0, 5).join(", ")} and ${names.length - 5} more` : names.join(", ") || String(value.length)
}

/** What a list says in the words of the machine, although it says it in plain ones as well. `--whole` has it. */
const RAW: Record<string, string[]> = { Task: ["stage"], Question: ["options"] }
/** Things of the same kind, one line each: which, what, how it is. */
function rows(terminal: Terminal, items: unknown[], schema: JsonSchema, indent: number, brief?: string[], whole = true): void {
  if (!items.every(isThing)) { for (const item of items) terminal.say(short(item, schema) ?? JSON.stringify(item), indent); return }
  const known = Object.keys(inner(schema).properties ?? {}), first = (from: string[], not: string[] = []): string | undefined => from.find(field => known.includes(field) && !not.includes(field))
  const id = first(ID), title = first(TITLE, id ? [id] : []), state = first(STATE), left = (brief?.filter(path => path !== "seen" && path !== "mark") ?? known.filter(field => !SKIP.includes(field)).slice(0, 7)).filter(path => ![id, title, state].includes(path) && (whole || !RAW[shapeOf(schema) ?? ""]?.includes(path)))
  // A task of a plan has its title one step further in, in what was written down for it.
  const holder = title ? undefined : known.find(field => inner(inner(schema).properties![field]!).properties?.["title"])
  const titleOf = (item: Thing): unknown => (title ? Array.isArray(item[title]) ? joined(item[title]) : item[title] : holder && isThing(item[holder]) ? item[holder]["title"] : "")
  const lines = items.map(item => ({
    id: id ? cut(String(item[id] ?? ""), 60) : "", state: state ? cut(short(item[state], known.length ? inner(schema).properties![state]! : {}) ?? "", 40) : "", title: cut(String(titleOf(item) ?? ""), 160),
    more: left.flatMap(path => { const [value, of] = at(item, schema, path), text = short(value, of, path.split(".").at(-1)) ?? (Array.isArray(value) ? counted(value, of) : null); return text === null || text === "-" || text === "none" || text === "no" || (text === "0" && ["waiting", "questions", "working"].includes(path)) || (text === "member" && path === "needs" && !whole) ? [] : [text === "yes" ? label(path.split(".").at(-1)!) : inner(of).type === "string" || shapeOf(of) === "Actor" || isTime(inner(of)) ? cut(text, 160) : `${label(path.split(".")[0]!)} ${cut(text, 120)}`] }),
  }))
  const wideId = Math.min(24, Math.max(0, ...lines.map(line => line.id.length))), wideState = Math.min(16, Math.max(0, ...lines.map(line => line.state.length)))
  for (const line of lines) {
    // One without a name of its own begins with the first thing that is known of it.
    if (!line.id && !line.title) line.title = line.more.shift() ?? "-"
    terminal.say([...(wideId ? [bold(line.id.padEnd(wideId))] : []), ...(wideState ? [line.state.padEnd(wideState)] : []), line.title].join("  ").trimEnd(), indent)
    if (line.more.length) terminal.say(dim(line.more.join(" · ")), indent + 4)
  }
}

function thing(terminal: Terminal, value: Thing, schema: JsonSchema, indent: number, deep: number): void {
  const fields = inner(schema).properties ?? {}, later: [string, unknown, JsonSchema][] = [], lines: [string, string][] = []
  for (const [field, one] of Object.entries(value)) {
    const of = fields[field] ?? {}
    if (SKIP.includes(field) || one === null || (Array.isArray(one) && !one.length)) continue
    const text = short(one, of, field)
    if (text === null) later.push([field, one, of]); else lines.push([label(field), text])
  }
  const wide = Math.max(0, ...lines.map(([name]) => name.length))
  for (const [name, text] of lines) terminal.say(`${dim(name.padEnd(wide))}  ${text}`, indent)
  for (const [field, one, of] of later) {
    terminal.say()
    terminal.say(bold(label(field)), indent)
    show(terminal, one, of, indent + 2, deep + 1)
  }
}

function show(terminal: Terminal, value: unknown, schema: JsonSchema, indent: number, deep: number): void {
  const line = short(value, schema)
  if (line !== null) terminal.say(line, indent)
  else if (typeof value === "string") for (const part of value.split("\n")) terminal.say(part, indent)
  else if (Array.isArray(value)) rows(terminal, value, inner(schema).items ?? {}, indent)
  // Something without a schema, or very far inside: as it is.
  else if (!inner(schema).properties || deep > 4) for (const part of JSON.stringify(value, null, 2).split("\n")) terminal.say(part, indent)
  else thing(terminal, value as Thing, schema, indent, deep)
}

const paintDiff = (line: string): string => (line.startsWith("+") && !line.startsWith("+++") ? green(line) : line.startsWith("-") && !line.startsWith("---") ? red(line) : line.startsWith("@@") ? dim(line) : line)

/** Our own sentences in an answer name commands. They have to lead to the factory that gave it. What others wrote stays as it is. */
function led(value: unknown, schema: JsonSchema, factory: string, field = ""): unknown {
  const s = inner(schema)
  if (typeof value === "string") return s["x-foreign"] && field !== "words" ? value : commandsAt(value, factory)
  if (Array.isArray(value)) return value.map(item => led(item, s.items ?? {}, factory))
  return isThing(value) ? Object.fromEntries(Object.entries(value).map(([name, inside]) => [name, led(inside, s.properties?.[name] ?? { "x-foreign": true }, factory, name)])) : value
}

// ── What has a form of its own ───────────────────────────────────────────────

/** All that an owner says yes to. Nothing of it is cut, and what a yes would weaken is never folded: the service gives short sentences only where it may. */
function approval(terminal: Terminal, { asks, problems, inShort }: Output<"approvals.get">, whole: boolean): void {
  for (const { what, fix } of problems) { terminal.say(what); if (fix) terminal.say(fix, 4) }
  if (problems.length && asks.length) terminal.say()
  if (!asks.length) return
  terminal.say(bold("What an owner says yes to:"))
  if (inShort && !whole) for (const line of pointed(inShort)) terminal.say(line, 4)
  else for (const { key, says } of asks) for (const [i, line] of says.entries()) terminal.say(i ? line : `${line}  ${dim(key)}`, 4)
}
/** Each thing with a mark of its own, so that several of them do not run into one. A line that belongs to the one above it stays as it is. */
export const pointed = (lines: readonly string[]): string[] => (lines.length < 2 ? [...lines] : lines.map(line => (/^(?:\s|- )/.test(line) ? line : `- ${line}`)))
/** A question as somebody asks it: what it is about, and then what can be answered and what comes of it. */
function question(terminal: Terminal, { id, title, body, options, needs, answered }: Output<"questions.get">): void {
  terminal.say(`${bold(id)}  ${title}`)
  if (body.trim()) { terminal.say(); for (const line of body.split("\n")) terminal.say(line, 4) }
  if (options.length) {
    const wide = Math.min(12, Math.max(...options.map(option => option.id.length)))
    terminal.say(); terminal.say(bold("You can answer:"))
    for (const option of options) { terminal.say(`${bold(option.id.padEnd(wide))}  ${option.label}`, 4); if (option.leadsTo) terminal.say(dim(option.leadsTo), 6 + wide) }
  }
  if (needs !== "member" && !answered) { terminal.say(); terminal.say(`Only an ${needs} can answer it.`) }
  if (answered) { terminal.say(); terminal.say(`${answered.by.name} answered at ${clock(answered.at)}: ${answered.words || answered.option}`) }
}
/** The models that can be chosen, and how to get the others. */
function found(terminal: Terminal, { about, models, missing = [], notes }: Output<"projects.found">): void {
  if (about) terminal.say(about)
  for (const note of notes) terminal.say(note)
  if (about || notes.length) terminal.say()
  if (models.length) { terminal.say(bold("Models that can work here:")); rows(terminal, models.map(({ id, label, local }) => ({ id, label: `${label}${local ? ", on this computer" : ""}` })), { type: "object", properties: { id: { type: "string" }, label: { type: "string" } } }, 4) }
  else terminal.say("No model can work here yet.")
  for (const { says, fix } of missing) terminal.say(`${says}${fix ? ` To use it: ${fix}` : ""}`)
}
/** What a change made different, a line for each thing, and in which files. The files themselves stand in the history of the factory. */
function changed(terminal: Terminal, { says, files, needsYes, written }: Output<"parts.eject">, whole: boolean): void {
  for (const line of pointed(says)) terminal.say(line)
  if (files.length) terminal.say()
  for (const { path, what, diff } of files) { terminal.say(`${what === "made" ? "Made" : what === "removed" ? "Taken away" : "Changed"}: ${path}`); if (whole) for (const line of diff.split("\n")) terminal.say(paintDiff(line), 4) }
  if (!written) terminal.say("Nothing was changed.")
  else if (needsYes) terminal.say("It does not count yet: something in this factory still waits for an owner's yes.")
}
/** What will be true, for whoever agreed to it. How each point is tried stands in the whole record. */
function points(terminal: Terminal, { goal, version, frozen, assertions }: Output<"contracts.get">): void {
  terminal.say(`${bold(goal)}  ${assertions.length === 1 ? "One point" : `${assertions.length} points`} will be true when it is done.${frozen === null ? "" : ` Written down at ${clock(frozen)}${version > 1 ? `, for the ${version === 2 ? "second" : version === 3 ? "third" : `${version}th`} time` : ""}.`}`)
  for (const { id, title, behaviour } of assertions) { terminal.say(); terminal.say(`${title}  ${dim(id)}`, 4); terminal.say(behaviour, 6) }
}
const FORMS: Record<string, (terminal: Terminal, data: never, whole: boolean) => void> = { Approval: approval, FileChange: changed, Question: question, ProjectFound: found, IssueText: printTexts, ImprovementPage: (terminal, page: Output<"improvements.get">, whole) => printOne(terminal, page, clock, whole) }, FOLDED: typeof FORMS = { Contract: points, Message: (terminal, message: Message) => printMessage(terminal, message, clock, { among: [message] }) }
/** Answers whose shape has no name of its own. With --whole the record is there. */
const OF: { [N in Name]?: (terminal: Terminal, data: Output<N>) => void } = {
  "improvements.list": printList, "projects.files": (terminal, folder) => printFolder(terminal, folder, size), "projects.read": printFile, "projects.search": printPlaces,
}
/** A page of messages is a talk, and the rooms are a list to choose from. Neither is a list of records. */
const PAGES: typeof FORMS = { Message: (terminal, page: Page) => printPage(terminal, page, clock), Channel: (terminal, page: Output<"channels.list">) => printRooms(terminal, page, clock) }

/** `factory`: its name when it is not the one that is used without --at. `project`: when somebody had to name it. `whole`: also what is folded. */
export type Where = { name?: Name; factory?: string | null; project?: string | null; whole?: boolean; /** The command stays until there is an answer, so nobody is told how to wait for it. */ waits?: boolean }
export function printData(terminal: Terminal, it: Pick<Operation, "out" | "brief" | "more">, data: unknown, where: Where = {}): void {
  let said = ""
  const count: Terminal = { say: (text = "", indent) => { said += `${text}\n`; terminal.say(text, indent) } }, more = where.name ? afterwards(where.name, data, where) : [], sentences = where.name && !where.whole ? instead(where.name, data, where) : []
  if (sentences.length) { for (const line of [...sentences, ...more]) terminal.say(commandsAt(line, where.factory ?? null)); return }
  const own = where.name && !where.whole && !fault(it.out, data) ? OF[where.name] as ((terminal: Terminal, data: unknown) => void) | undefined : undefined, shown = where.factory ? led(data, it.out, where.factory) : data
  if (own) own(count, shown); else answer(count, it, shown, where.whole ?? false)
  // How it stands is said even when its words do not have it. The words of a status are about nothing else.
  const state = isThing(data) && typeof data["words"] === "string" && typeof data["state"] === "string" && where.name !== "factory.status" ? data["state"].replace(/[-_]/g, " ") : null
  if (state && ![state, String((data as Thing)["state"])].some(word => said.includes(word))) count.say(`${label("state")}: ${state}`)
  if (!said && !more.length) terminal.say("There is nothing to show.")
  if (said && more.length) terminal.say()
  for (const line of more) terminal.say(commandsAt(line, where.factory ?? null))
}
function answer(terminal: Terminal, it: Pick<Operation, "out" | "brief" | "more">, data: unknown, whole: boolean): void {
  const schema = target(it.out), form = FORMS[nameOf(it.out) ?? ""] ?? (whole ? undefined : FOLDED[nameOf(it.out) ?? ""])
  if (form && isThing(data) && !fault(it.out, data)) return form(terminal, data as never, whole)
  const page = whole ? undefined : PAGES[shapeOf(schema.properties?.["items"]?.items ?? {}) ?? ""]
  if (page && !fault(it.out, data)) return page(terminal, data as never, whole)
  if (!isThing(data)) return show(terminal, data, schema, 2, 0)
  const { words, items, next, text, ...rest } = data as Thing & { words?: unknown; items?: unknown[] }, fields = schema.properties ?? {}
  if (typeof words === "string") for (const part of words.split("\n")) terminal.say(part)
  // The service wrote these words to be enough. What they were made of is there for whoever asks for the whole of it.
  if (typeof words === "string" && words && "mark" in data && !Array.isArray(items) && !whole) return
  if (nameOf(it.out) === "Diff" && !text) terminal.say("No lines are changed in this part.")
  else if (nameOf(it.out) === "Diff") {
    for (const part of String(text ?? "").split("\n")) terminal.say(paintDiff(part), 0)
  } else if (text !== undefined) rest["text"] = text
  if (Array.isArray(items)) {
    if (items.length) rows(terminal, items, fields["items"]?.items ?? {}, 2, it.brief?.some(path => path in (inner(fields["items"]?.items ?? {}).properties ?? {})) ? it.brief : undefined, whole)
    else if (typeof words !== "string") terminal.say("There is nothing here.")
    // Whatever else came with the list, such as the areas of a search.
    if (Object.keys(rest).some(field => !SKIP.includes(field) && rest[field] !== null)) { terminal.say(); thing(terminal, rest, schema, 2, 0) }
  } else if (nameOf(it.out) !== "Diff") {
    const left = typeof words === "string" ? Object.fromEntries(Object.entries(rest).filter(([, value]) => typeof value === "object" && value !== null)) : rest
    const listed = (field: string, value: unknown[], of: JsonSchema): void => { if (SKIP.includes(field) || !value.length) return; terminal.say(); terminal.say(bold(label(field))); rows(terminal, value, inner(of).items ?? {}, 4) }
    if (typeof words === "string") for (const [field, value] of Object.entries(left)) {
      if (Array.isArray(value)) listed(field, value, fields[field] ?? {})
      // Of a thing inside, such as the last check, the lists: which behaviour was seen working, and which was not.
      else if (isThing(value) && nameOf(it.out)?.includes("Goal")) for (const [name, inside] of Object.entries(value)) if (Array.isArray(inside) && inside.some(isThing)) listed(`${label(field)}, ${label(name)}`, inside, inner(fields[field] ?? {}).properties?.[name] ?? {})
    } else thing(terminal, left, schema, 2, 0)
  }
  // Only a list goes on. Elsewhere the word means what comes next.
  if (typeof next === "string" && next && Array.isArray(items)) { terminal.say(); terminal.say(dim(`There is more: add --after ${next}`)) }
  if (/shown once/.test(it.more ?? "")) { terminal.say(); terminal.say(yellow("This is shown once. Keep it in a safe place now.")) }
}

export function printTrial(terminal: Terminal, trial: Trial, where: Where = {}): void {
  if (!trial.possible) {
    terminal.say(red("This would be refused."))
    const next = trial.problem && nextTyped(trial.problem.code, trial.problem.next, where.name ?? null, trial.problem.at)
    if (trial.problem) terminal.say(trial.problem.detail)
    if (next) terminal.say(commandsAt(next, where.factory ?? null))
    return
  }
  terminal.say(bold(trial.asks ? "After a person's yes, this would happen:" : "This would happen:"))
  for (const line of trial.would) terminal.say(line, 4)
  if (trial.checked === false) terminal.say("Not checked: this command cannot say beforehand whether it is possible.")
  if (trial.costs) terminal.say(dim(`Costs: ${trial.costs}`), 4)
  for (const { path, diff } of trial.files) { terminal.say(); terminal.say(bold(path)); for (const line of diff.split("\n")) terminal.say(paintDiff(line), 4) }
  terminal.say()
  terminal.say("Nothing was changed.")
}
