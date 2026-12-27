// Where the things come from that a form lets a person choose: which list has them, and what each is called there. Nobody
// should have to know the id of anything. What a list answers is data of the factory, so nothing of it is trusted to be there.

import { operation, type Name } from "../../../api/operations"
import { exactTime } from "../format"
import { entries } from "./book"
import { EVENTS } from "./events"
import { answerName } from "./names"

export type Values = Record<string, unknown>
export type Item = { id: string; title: string; says: string }
export type Source = {
  /** The operation that lists them. Null: the app knows them itself. */
  list: Name | null
  /** What is asked beside the fields that the form has already. */
  with?: Values
  /** Where they stand in the answer. Without it: `items`. */
  at?: string | ((data: unknown) => unknown)
  item?: (each: unknown, area: string) => Item | null
  own?: () => Item[]
  /** Its id is a number. */
  number?: true
  /** Its id is the name that people know it by, so it can be shown when the list does not have it. */
  named?: true
  /** A name of this group, when more than one list goes into a choice. */
  group?: string
}

/** Reads a value below a path. Anything may be missing. */
export const at = (value: unknown, path: string): unknown => path.split(".").reduce<unknown>((now, key) => (typeof now === "object" && now !== null && Object.hasOwn(now, key) ? (now as Values)[key] : undefined), value)
const words = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "")
const first = (value: unknown, ...paths: string[]): string => {
  for (const path of paths) {
    const found = words(at(value, path))
    if (found) return found
  }
  return ""
}
const when = (value: unknown, path: string): string => {
  const time = at(value, path)
  return typeof time === "number" ? exactTime(time) : ""
}
/** The line below a name: what tells two of the same name apart. */
const beside = (...parts: string[]): string => parts.filter(Boolean).join(" · ")
/** A state in the words of the app. `area` is what the list is of, such as "goals". */
const said = (each: unknown, area: string, ...paths: string[]): string => {
  const path = paths.find((one) => first(each, one))
  return path ? answerName(area, path.slice(path.lastIndexOf(".") + 1), first(each, path)) : ""
}

/** The name of a thing where nothing else is said: what it calls itself, and its id when it has no name. */
const usual = (each: unknown, area: string): Item | null => {
  const id = first(each, "id", "name", "key")
  if (!id) return null
  const title = first(each, "title", "label", "name", "says", "text", "body", "summary") || id
  return { id, title, says: beside(said(each, area, "state", "status"), title === id ? first(each, "about") : "") }
}
/** A thing with a name of its own: where its id stands, what it is called, and the line below. */
const made = (id: string, title: (each: unknown, area: string) => string = () => "", says: (each: unknown, area: string) => string = () => "") => (each: unknown, area: string): Item | null => {
  const found = words(at(each, id))
  return found ? { id: found, title: title(each, area) || found, says: says(each, area) } : null
}
const of = (...paths: string[]) => (each: unknown): string => first(each, ...paths)
const on = (path: string) => (each: unknown): string => when(each, path)
const state = (path: string) => (each: unknown, area = ""): string => said(each, area, path)
const NAMED: Pick<Source, "item" | "named"> = { item: made("name", of("name"), of("about", "says")), named: true }
const SIGNED: Pick<Source, "item" | "named"> = { item: made("program", of("program"), of("says")), named: true }
/** A list calls a model by its provider and its own name, "codex/gpt". Where the provider is chosen beside it, only its own name counts. */
const modelAlone = (each: unknown): Item | null => {
  const id = first(each, "id"), provider = first(each, "provider")
  return id.startsWith(`${provider}/`) && id.length > provider.length + 1 ? { id: id.slice(provider.length + 1), title: first(each, "label") || id, says: provider } : null
}
const person = made("id", of("name"), of("role"))
const attempt = made("id", (each) => beside(first(each, "task"), first(each, "agent")), (each) => beside(state("outcome")(each), when(each, "started")))
const operations = (effect: "reads" | "changes" | null) => (): Item[] => entries.filter((each) => effect === null || each.changes === (effect === "changes")).map((each) => ({ id: each.name, title: each.says, says: each.subject }))
const zones = (): Item[] => {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone
  return [mine, ...all.filter((zone) => zone !== mine)].filter(Boolean).map((zone) => ({ id: zone, title: zone.replace(/_/g, " ").replace(/\//g, ", "), says: zone === mine ? "This computer" : "" }))
}
const events = (): Item[] => Object.entries(EVENTS).map(([id, title]) => ({ id, title, says: "" }))

/** What a program may do: three sets, and below them everything one by one. */
const rights = (): Item[] => [
  { id: "look", title: "Look at everything", says: "" },
  { id: "work", title: "Work", says: "Starts work, answers, writes and judges" },
  { id: "run", title: "Everything that no person decides", says: "" },
  ...operations("changes")(),
]

const list = (name: Name, more: Omit<Source, "list"> = {}): Source => ({ list: name, item: usual, ...more })
const own = (of: () => Item[]): Source => ({ list: null, own: of })

const PEOPLE = list("people.list", { item: person, group: "People" })
const AGENTS = list("agents.list", { item: made("id", of("name"), of("role")), group: "Colleagues" })
const TASKS = list("tasks.list", { group: "Tasks" })
const GOALS = list("goals.list", { group: "Goals" })
const PROGRAMS = list("programs.list", { group: "Outside agents" })
const PROJECTS = list("projects.list", { group: "Projects" })
const NOTES = list("memory.find")
const partsOf = (kind: string): Source => list("parts.list", { ...NAMED, with: { kind } })

/** By field, and by operation and field where the same field means something else. More than one: they stand in one choice, each under its name. */
const THINGS: Record<string, readonly Source[]> = {
  project: [PROJECTS],
  projects: [PROJECTS],
  goal: [GOALS],
  task: [TASKS],
  depends: [TASKS],
  "tasks.depend:on": [TASKS],
  change: [list("changes.list")],
  agent: [AGENTS],
  "agents:attempt": [list("agents.list", { item: made("attempt", of("name", "id"), of("activity")), number: true })],
  attempt: [list("attempts.list", { item: attempt, number: true })],
  one: [list("attempts.list", { item: attempt, number: true })],
  other: [list("attempts.list", { item: attempt, number: true })],
  question: [list("questions.list")],
  "questions.correct:question": [list("questions.list", { with: { state: "answered" } })],
  option: [list("questions.get", { at: "options", item: made("id", of("label", "title", "says"), of("leadsTo")) })],
  person: [PEOPLE],
  people: [PEOPLE],
  who: [PEOPLE],
  "limits.give:person": [PEOPLE, PROGRAMS],
  "channels.create:direct": [PEOPLE, AGENTS],
  device: [list("devices.list")],
  program: [PROGRAMS],
  "accounts.sign_in:program": [list("accounts.list", SIGNED)],
  // The program that runs a model is no agent from outside.
  "pick.program": [list("accounts.list", SIGNED)],
  webhook: [list("webhooks.list", { item: made("id", of("url"), state("state")) })],
  delivery: [list("webhooks.deliveries", { item: made("id", of("type"), on("at")) })],
  chat: [list("chats.list")],
  message: [list("messages.list")],
  "chats.branch:message": [list("chats.get")],
  "chats.queue:messages": [list("chats.get")],
  channel: [list("channels.list")],
  proposal: [list("proposals.list")],
  "shares.end:id": [list("shares.list", { item: made("id", of("goal"), on("ends")) })],
  "proofs.remove:id": [list("proofs.list")],
  "library.use:id": [list("library.list")],
  "library.remove:id": [list("library.list")],
  "library.save:id": [list("library.list")],
  invite: [list("invites.list", { item: made("id", (each) => first(each, "for.name", "for") || "A further device of yours", (each) => beside(said(each, "invites", "state"), when(each, "ends"))) })],
  token: [list("tokens.list")],
  ask: [list("asks.list", { item: made("id", of("does", "words"), of("by.name")) })],
  job: [list("jobs.list")],
  proof: [list("proof.list", { item: made("id", (each) => beside(first(each, "note"), first(each, "assertion")), state("kind")) })],
  run: [list("validations.list", { item: made("id", on("started"), of("goal")) })],
  comment: [list("comments.list")],
  finding: [list("findings.list", { item: made("id", of("what"), of("where")) })],
  memory: [NOTES],
  replaces: [NOTES],
  "memory.restore:version": [list("memory.get", { at: "earlier", item: made("version", on("at"), of("title")) })],
  "contracts.get:version": [list("contracts.list", { number: true, item: made("version", (each) => `Version ${words(at(each, "version"))}`, on("frozen")) })],
  provider: [list("providers.list", NAMED)],
  "providers.change:name": [list("providers.list", NAMED)],
  "providers.remove:name": [list("providers.list", NAMED)],
  "providers.test:name": [list("providers.list", NAMED)],
  "breakers.reset:name": [list("breakers.list", NAMED)],
  "secrets:name": [list("secrets.list", NAMED)],
  secret: [list("secrets.list", NAMED)],
  "parts:name": [list("parts.list", NAMED)],
  scorer: [partsOf("scorer")],
  benchmark: [partsOf("benchmark")],
  connector: [list("connectors.list")],
  "connectors.look:connector": [list("connectors.find")],
  "connectors.add:connector": [list("connectors.find")],
  "secrets.sign_in:connector": [list("connectors.list")],
  "connectors.allow:tool": [list("connectors.get", { at: "connector.tools", ...NAMED })],
  roles: [list("routing.get", { at: "roles", item: made("role", state("role")) })],
  "routing.set:role": [list("routing.get", { at: "roles", item: made("role", state("role")) })],
  plugin: [list("plugins.list")],
  "plugins.look:source": [list("plugins.find", { item: made("source", of("name"), of("about")) })],
  "plugins.install:source": [list("plugins.find", { item: made("source", of("name"), of("about")) })],
  "imports.update:source": [list("imports.list", { item: made("source") })],
  "imports.remove:source": [list("imports.list", { item: made("source") })],
  wish: [list("wishes.list")],
  improvement: [list("improvements.list")],
  "improvements.join:into": [list("improvements.list")],
  "improvements.sort:into": [list("improvements.list")],
  "improvements.sort:improvements": [list("improvements.list")],
  "improvements.list:like": [list("improvements.list")],
  lesson: [list("lessons.list")],
  signal: [list("signals.list")],
  issue: [list("issues.list")],
  inlet: [list("inlets.list")],
  automation: [list("automations.list")],
  release: [list("releases.list")],
  place: [list("places.list", { item: made("id", of("id"), of("says")) })],
  "domains.check:host": [list("places.get", { at: "domains", item: made("host", of("host"), of("why")) })],
  "domains.remove:host": [list("places.get", { at: "domains", item: made("host", of("host"), of("why")) })],
  copy: [list("copies.list", { item: made("id", on("at"), state("why")) })],
  backup: [list("backups.list", { item: made("id", on("made"), of("where")) })],
  "settings:key": [list("settings.list", { item: made("key", of("about")) })],
  notices: [list("notices.list", { with: { unread: true } })],
  file: [list("changes.get", { at: "files", item: made("path") })],
  "projects.read:path": [list("projects.files", { item: made("path") })],
  "factory.restart:part": [list("factory.doctor", { at: "lines", item: made("what", of("what"), of("found")) })],
  piece: [GOALS, TASKS],
  "comments.add:replyTo": [list("comments.list")],
  "messages.post:quotes": [list("messages.list")],
  "messages.post:thread": [GOALS, TASKS],
  "messages.again:to": [AGENTS],
  "messages.forward:to": [list("channels.list", { group: "Channels" }), AGENTS, PEOPLE],
  "search.all:room": [list("channels.list")],
  "search.all:from": [AGENTS, PEOPLE],
  "grant.may": [own(rights)],
  "messages.post:to": [TASKS, list("channels.list", { group: "Channels" }), AGENTS, PEOPLE],
  thread: [TASKS],
  "messages.list:from": [AGENTS, PEOPLE],
  "records.list:by": [PEOPLE, PROGRAMS],
  "events.wait:of": [GOALS, TASKS, list("questions.list", { group: "Questions" }), list("jobs.list", { group: "Long work" })],
  "notices.mute:about": [GOALS, TASKS, PROJECTS],
  "files.get:of": [list("jobs.list")],
  model: [list("models.list")],
  "pick.model": [list("models.list", { item: modelAlone, named: true })],
  maker: [list("models.list")],
  judge: [list("models.list")],
  call: [own(operations("changes"))],
  "steps.call": [own(operations("reads"))],
  "records.list:operation": [own(operations(null))],
  "operations.get:name": [own(operations(null))],
  zone: [own(zones)],
  types: [own(events)],
}
/** Fields that have the name of a thing and are none, because the operation makes it or takes it from elsewhere. */
const TYPED = new Set(["task.goal", "places.create:place", "issues.connect:place", "products.remark:place", "invites.create:person", "factory.first_owner:person", "programs.request:program", "parts.create:name", "secrets.prepare:name", "work.hand_over:file", "work.return:file", "projects.create:file"])

const areaOf = (name: Name): string => name.slice(0, name.indexOf("."))
/** The lists for a field, or null when there is nothing to choose from and it is written. `inside`: the field that holds it. */
export function thingsFor(name: Name, field: string, inside?: string): readonly Source[] | null {
  if (TYPED.has(inside ? `${inside}.${field}` : `${name}:${field}`)) return null
  for (const key of inside ? [`${inside}.${field}`, field] : [`${name}:${field}`, `${areaOf(name)}:${field}`, field]) if (Object.hasOwn(THINGS, key)) return THINGS[key]!
  return null
}

/** What a list has to be asked with, or the field that has to be chosen before it can be asked. */
export function askFor(source: Source & { list: Name }, field: string, values: Values): { input: Values } | { first: string } {
  const { properties = {}, required = [] } = operation(source.list).in
  const input: Values = { ...source.with }
  for (const name of Object.keys(properties)) {
    // What the form calls the thing itself is no filter for it.
    if (name === field && !required.includes(name)) continue
    const value = values[name]
    if (["project", "goal", "task", "change", "chat", "webhook", "place", "question", "run", "connector", "kind", "memory", "inlet", "automation", "channel"].includes(name) && typeof value === "string" && value) input[name] = value
  }
  const missing = required.find((name) => input[name] === undefined)
  return missing ? { first: missing } : { input }
}

/** The things in an answer. What has no id is nothing that could be chosen. */
export function itemsIn(source: Source, data: unknown): Item[] {
  const found = typeof source.at === "function" ? source.at(data) : at(data, source.at ?? "items")
  if (!Array.isArray(found)) return []
  const known = new Set<string>()
  return found.flatMap((each) => {
    const item = (source.item ?? usual)(each, source.list?.split(".")[0] ?? "")
    if (!item || known.has(item.id)) return []
    known.add(item.id)
    return [item]
  })
}
