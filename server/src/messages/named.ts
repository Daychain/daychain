// Agents have a name for people, and an engine knows only their seats. What api/ reads of a project goes through here, so that "coder-1" has the same name
// in a list, under a change and in an event as in a talk with her. The texts of agents go through here too: where one says "T9", a person reads what T9 is.
// Which texts those are stands in the catalogue (`told`), and `names` beside them says where the names are, so that they can be opened.

import type { PortEvent, ProjectPort } from "../../../api/contract"
import { isName, type JsonSchema, operation, shapes, target } from "../../../api/operations"
import { agentActor } from "../../../api/src/ports/shape"
import type { Id } from "../protocol"
import { type Link, spelled } from "./codes"
import { openThings, type Things } from "./things"

type Thing = Record<string, unknown>
const isThing = (value: unknown): value is Thing => typeof value === "object" && value !== null
/** An agent stands in answers as whoever did something, or as a row of the list of agents. */
const isAgent = (it: Thing): boolean => typeof it["id"] === "string" && typeof it["name"] === "string" && (it["kind"] === "agent" ? "through" in it : "program" in it && "role" in it && "activity" in it)

type Told = { text: string; goal: Id | null }
/** The shape of what an event is about, by the first word of its kind. */
const ABOUT: Record<string, string> = { goal: "Goal", task: "Task", attempt: "Attempt", agent: "Agent", question: "Question", decision: "Decision", finding: "Finding", validation: "Validation", change: "Change" }
const goalIn = (it: Thing, things: Things, project: Id, otherwise: Id | null): Id | null => {
  for (const given of [it["goal"], it["id"], it["about"] && isThing(it["about"]) ? it["about"]["id"] : null]) if (typeof given === "string" && /^G\d/.test(given)) return given
  for (const given of [it["task"], it["id"], it["about"] && isThing(it["about"]) ? it["about"]["id"] : null]) { const goal = typeof given === "string" && /^T\d/.test(given) ? things.goalOf(project, given) : null; if (goal) return goal }
  return otherwise
}
/** Hands every text that agents wrote to `see`, and gives a copy with what comes back. */
function through(schema: JsonSchema, value: unknown, goal: Id | null, o: { things: Things; project: Id; see(text: string, goal: Id | null, links: (of: readonly Link[]) => void): string }, path = "", links: (field: string, of: readonly Link[]) => void = () => {}): unknown {
  const at = target(schema)
  if (value === null || value === undefined) return value
  if (at.anyOf) return through(at.anyOf.find(part => part.type !== "null") ?? {}, value, goal, o, path, links)
  if (typeof value === "string") return at["x-told"] ? o.see(value, goal, of => links(path, of.filter(link => at.maxLength === undefined || link.start + link.length < at.maxLength))) : value
  if (Array.isArray(value)) return at.items ? value.map((one, i) => through(at.items!, one, goal, o, `${path}[${i}]`, links)) : value
  if (!isThing(value)) return value
  const own = goalIn(value, o.things, o.project, goal), known = at.properties
  if (!known) return typeof at.additionalProperties === "object" ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, through(at.additionalProperties as JsonSchema, one, own, o, `${path}.${key}`, links)])) : value
  // What stands inside a shape that can name things itself is named there, and otherwise by the shape around it.
  const mine: Thing[] = [], here = known["names"] !== undefined, add = here ? (field: string, of: readonly Link[]): void => void mine.push(...of.map(link => ({ in: field, ...link }))) : links
  const copy = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, known[key] ? through(known[key], one, own, o, here || !path ? key : `${path}.${key}`, add) : one]))
  return mine.length ? { ...copy, names: mine } : copy
}

export function namedPort(port: ProjectPort, nameOf: (project: Id, seat: Id) => string, things: Things = openThings({ nameOf, now: Date.now })): ProjectPort {
  things.from(port)
  /** The same answer with names in its texts. */
  async function spoken(schema: JsonSchema, value: unknown, goal: Id | null, signal?: AbortSignal): Promise<unknown> {
    const all = (): Told[] => { const said: Told[] = []; through(schema, value, goal, { things, project: port.id, see: (text, of) => { said.push({ text, goal: of }); return text } }); return said }
    const said = all()
    if (!said.length) return value
    await things.learn(port, said, signal)
    // Of which goal a task is may be known only now, and a point is known by its goal.
    await things.learn(port, all(), signal)
    const look = things.look(port.id)
    return through(schema, value, goal, { things, project: port.id, see(text, of, links) { const found = spelled(text, look, of); links(found.links); return found.text } })
  }
  /** A copy with the names. `was`: what they were called, for a sentence that has the old name in it. */
  function renamed(value: unknown, was: Map<string, string>): unknown {
    if (Array.isArray(value)) return value.map(one => renamed(one, was))
    if (!isThing(value)) return value
    const copy = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, renamed(one, was)]))
    if (!isAgent(value) || !/-[1-9]\d*$/.test(value["id"] as string)) return copy
    const name = nameOf(port.id, value["id"] as string)
    was.set(value["name"] as string, name)
    return { ...copy, name }
  }
  const said = (text: string, was: Map<string, string>): string => [...was].sort(([a], [b]) => b.length - a.length).reduce((words, [old, name]) => words.replaceAll(old, name), text)
  /** An event is told with names as well, in its sentence and in what it is about. */
  async function toldOf(event: PortEvent): Promise<PortEvent> {
    const shape = shapes[ABOUT[event.type.split(".")[0]!] ?? ""], data = isThing(event.data) ? event.data : null, goal = goalIn({ ...data, id: event.id ?? data?.["id"] }, things, port.id, null)
    await things.learn(port, [{ text: event.says, goal }])
    return { ...event, says: spelled(event.says, things.look(port.id), goal).text, ...(shape && data ? { data: await spoken(shape, data, goal) } : {}) } as PortEvent
  }
  return {
    ...port,
    read: (async (name: string, input: unknown, signal: AbortSignal) => {
      const found = renamed(await (port.read as (name: string, input: unknown, signal: AbortSignal) => Promise<unknown>)(name, input, signal), new Map())
      return isName(name) ? spoken(operation(name).out, found, isThing(input) ? goalIn({ goal: input["goal"], task: input["task"] ?? input["change"] }, things, port.id, null) : null, signal) : found
    }) as ProjectPort["read"],
    async *events(after, signal) {
      for await (const event of port.events(after, signal)) {
        // The service tells of messages itself: only it knows who may read the room, and an event of an engine holds words.
        if (event.type === "message.posted") { yield { at: event.at, type: "log", id: null, says: "" }; continue }
        const was = new Map<string, string>(), next = { ...event, ...(event.data === undefined ? {} : { data: renamed(event.data, was) }) }
        // A try names its agent by the seat alone, and its sentence has the name that api/ makes of it. Whoever reads a name there for the first time
        // has to know what it is.
        const seat = isThing(event.data) ? event.data["agent"] : null
        if (typeof seat === "string" && /-[1-9]\d*$/.test(seat)) was.set(agentActor(seat).name, `${nameOf(port.id, seat)} (${seat.replace(/-\d+$/, "").replaceAll("_", " ")})`)
        yield await toldOf(was.size ? { ...next, says: said(event.says, was) } : next)
      }
    },
  }
}
