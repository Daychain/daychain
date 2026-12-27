// From a tool to the operation behind it. A model leaves things out and writes numbers as text; what is clear is filled in here, and what is
// not clear is asked. No change happens twice because a model says the same thing twice.

import { LIMITS, type Answer, type Client, type Name, type Options, type Problem, type Tool } from "../../contract"
import { problem } from "../../ends"
import { commandName, fault, isName, operation, operationNames, params, target, type JsonSchema } from "../../operations"
import { findOperations } from "../find"
import { isThing, type Thing } from "./protocol"
import { forAgents } from "./render"

/** What a tool calls it, and what the operation calls it. */
const SAME: Record<string, string> = { for: "of", words: "find", more: "after", since: "mark" }
/** A model reads this many at once. The rest comes with "More:". */
const ROWS = 20
const WINDOW_MS = 10 * 60_000, SAY_MS = 60_000, IMAGE_BYTES = 3_500_000, TEXT_BYTES = 1_000_000

/** A number written as text, or an object written as JSON, is what it means. Everything else stays, and is refused with a sentence. */
export function bend(schema: JsonSchema, value: unknown): unknown {
  const s = target(schema), kinds = Array.isArray(s.type) ? s.type : [s.type]
  if (typeof value === "string" && !kinds.includes("string") && !s.anyOf && s.type) {
    if ((kinds.includes("integer") || kinds.includes("number")) && /^\s*[$#]?-?\d+(\.\d+)?\s*$/.test(value)) return Number(value.replace(/[\s$#]/g, ""))
    if (kinds.includes("boolean") && /^(true|false)$/i.test(value)) return /^true$/i.test(value)
    if (kinds.includes("object") || kinds.includes("array")) { try { return bend(schema, JSON.parse(value)) } catch { if (!kinds.includes("array")) return value } }
  }
  if (typeof value === "number" && s.type === "string") return String(value)
  if (Array.isArray(value)) return s.items ? value.map(item => bend(s.items!, item)) : value
  // { $: … } stands for something that is a list already.
  if (kinds.includes("array") && !Array.isArray(value) && s.items && value !== null && value !== undefined && !(isThing(value) && "$" in value)) return [bend(s.items, value)]
  if (isThing(value) && s.properties) return Object.fromEntries(Object.entries(value).filter(([name, inside]) => !(inside === null && !s.required?.includes(name))).map(([name, inside]) => [name, s.properties![name] ? bend(s.properties![name], inside) : inside]))
  return value
}

export type Choice = { id: string; name: string }
/** What models write although it is not quite the form, and what they mean by it. Seen with Codex: one call given to `read` without a list of steps, and a wait of five minutes. */
export function loosely(tool: Tool, args: Thing): Thing {
  if (tool.name === "wait" && Number(args.seconds) > LIMITS.waitSeconds) return { ...args, seconds: LIMITS.waitSeconds }
  if (tool.name !== "read") return args
  const { steps, factory, ...rest } = args, given = typeof steps === "string" ? parsed(steps) : steps, list = given === undefined && typeof rest.call === "string" ? [rest] : isThing(given) ? [given] : given
  if (!Array.isArray(list)) return args
  return { ...(factory === undefined ? {} : { factory }), steps: list.map((step: unknown, i) => {
    if (!isThing(step)) return step
    const name = String(step.call ?? "").replace(":", "."), input = typeof step.input === "string" ? parsed(step.input) : step.input
    return { as: i ? `it${i + 1}` : "it", ...step, call: name, ...(isThing(input) ? { input: isName(name) ? bend(operation(name).in, input) : input } : {}) }
  }) }
}
const parsed = (text: string): unknown => { try { return JSON.parse(text) } catch { return text } }

/** `again`: it had been done before, and this is the answer from then. `file`: what is in it, when it can be shown. */
export type Called = { call: Name; input: Thing; project: string | null; answer: Answer; again: boolean; file: Uint8Array | null }
export type Needs = { needs: "project"; among: Choice[] }
export type CallOptions = {
  factory: string
  /** The project of the folder. */
  here(): Promise<string | null>
  now(): number
  signal: AbortSignal
  /** While it waits: how many seconds of how many. */
  beat?: (waited: number, of: number) => void
}
const refused = (it: Problem): Answer => ({ got: "problem", problem: it })

/** Which operation a tool calls with this input. The last that applies counts, because the later ones are the more particular ones. */
export function choose(tool: Tool, input: Thing): Name | "any" | null {
  return tool.calls.filter(({ field, value }) => !field || (value === undefined ? input[field] !== undefined : input[field] === value)).at(-1)?.call ?? null
}

/** The input of the operation, from the input of the tool. */
function inputOf(call: Name, given: Thing): Thing {
  const it = operation(call), known = it.in.properties ?? {}, last = params(it.http?.path ?? "").at(-1), out: Thing = {}
  for (const [field, value] of Object.entries(given)) {
    if (value === undefined || value === null) continue
    const name = field === "id" && !known.id && last ? last : SAME[field] && known[SAME[field]] ? SAME[field] : field
    if (known[name]) out[name] = bend(known[name], value)
  }
  return out
}

const PROJECT_ID = /^[a-z0-9][a-z0-9_.-]*$/
async function projectsOf(client: Client, signal: AbortSignal): Promise<Choice[]> {
  const answer = await client.any("projects.list", { limit: 50 }, { signal, fields: ["items.*.id", "items.*.name"] })
  return answer.got === "data" && isThing(answer.data) && Array.isArray(answer.data.items) ? answer.data.items.filter(isThing).map(it => ({ id: String(it.id), name: String(it.name ?? it.id) })) : []
}

/** Fills in the project, or says between which ones somebody has to choose. A name is taken for the id it belongs to. */
export async function fillProject(it: { in: JsonSchema }, input: Thing, client: Client, o: Pick<CallOptions, "here" | "signal">, must: boolean): Promise<Needs | null> {
  if (!it.in.properties?.project || typeof it.in.properties.project !== "object") return null
  // The place in an example that somebody left as it was.
  if (typeof input.project === "string" && input.project.startsWith("<")) delete input.project
  if (typeof input.project === "string" && PROJECT_ID.test(input.project)) return null
  const all = async (): Promise<Choice[]> => projectsOf(client, o.signal)
  if (typeof input.project === "string") {
    const named = input.project.trim().toLowerCase(), found = (await all()).filter(one => one.name.toLowerCase() === named || one.id === named)
    if (found.length === 1) input.project = found[0]!.id
    return null
  }
  const here = await o.here()
  if (here) { input.project = here; return null }
  if (!must) return null
  const choices = await all()
  if (choices.length === 1) { input.project = choices[0]!.id; return null }
  // None at all: the service says it better than we could.
  return choices.length ? { needs: "project", among: choices } : null
}

/** The same words within ten minutes are the same call. */
async function keyOf(parts: unknown, window: number): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([window, parts])))
  return `mcp-${Buffer.from(digest).toString("base64url")}`
}
/** What became of the same call now or in the ten minutes before. */
async function before(client: Client, keys: string[], signal: AbortSignal): Promise<{ key: string; status: number | null } | null> {
  const answer = await client.any("calls.read", { steps: keys.map((key, i) => ({ as: `k${i}`, call: "calls.get", input: { key }, keep: ["known", "done", "status"] })) }, { signal })
  if (answer.got !== "data" || !isThing(answer.data) || !Array.isArray(answer.data.results)) return null
  for (const [i, result] of answer.data.results.entries()) {
    const was = isThing(result) && isThing(result.data) ? result.data : null
    if (was?.known === true) return { key: keys[i]!, status: typeof was.status === "number" ? was.status : null }
  }
  return null
}

async function change(call: Name, input: Thing, client: Client, o: CallOptions, options: Options, say: boolean): Promise<{ answer: Answer; again: boolean }> {
  if (options.try || operation(call).repeat !== "key") return { answer: await client.any(call, input, { ...options, signal: o.signal }), again: false }
  const parts = [o.factory, call, input, options.if ?? null], at = (ms: number, back = 0): Promise<string> => keyOf(parts, Math.floor(o.now() / ms) - back)
  // The same word to an agent can be meant twice. Only what comes within the same minute is a repetition.
  if (say) return { answer: await client.any(call, input, { ...options, key: await at(SAY_MS), signal: o.signal }), again: false }
  const now = await at(WINDOW_MS), was = await before(client, [now, await at(WINDOW_MS, 1)], o.signal)
  // What was refused did nothing, so it may be tried again.
  const failed = was?.status !== null && was?.status !== undefined && was.status >= 400
  const key = !was ? now : failed ? `${now}-${crypto.randomUUID().slice(0, 8)}` : was.key, again = Boolean(was) && !failed
  const answer = await client.any(call, input, { ...options, key, signal: o.signal })
  if (again && answer.got === "ask") {
    // The answer from then says that somebody has to say yes. Meanwhile somebody may have.
    const ask = await client.any("asks.get", { ask: answer.ask.code }, { signal: o.signal })
    if (ask.got === "data" && isThing(ask.data) && ask.data.state !== "open") return { answer: ask, again }
  }
  return { answer, again }
}

/** At most 45 seconds, in short pieces when somebody wants to hear that it goes on. */
async function wait(input: Thing, client: Client, o: CallOptions): Promise<Answer> {
  const most = Math.min(typeof input.seconds === "number" ? input.seconds : LIMITS.waitSeconds, LIMITS.waitSeconds), slice = o.beat ? LIMITS.beatMs / 1_000 : most
  for (let waited = 0; ; ) {
    const seconds = Math.min(slice, most - waited), answer = await client.any("events.wait", { ...input, seconds }, { signal: o.signal })
    waited += seconds
    if (answer.got !== "data" || !isThing(answer.data) || answer.data.reached !== false || waited >= most) return answer
    // "changed" means since the first look, so nothing between two pieces is missed.
    if ((input.until === "changed" || String(input.of).startsWith("room:")) && typeof answer.data.mark === "string") input = { ...input, after: answer.data.mark }
    o.beat?.(waited, most)
  }
}

async function bytesOf(answer: Extract<Answer, { got: "file" }>): Promise<Uint8Array | null> {
  const most = answer.type.startsWith("image/") ? IMAGE_BYTES : /^text\/|json|xml|javascript|csv/.test(answer.type) ? TEXT_BYTES : 0, parts: Uint8Array[] = []
  let size = 0
  if (!most || answer.bytes > most) { await answer.body.cancel().catch(() => {}); return null }
  for await (const part of answer.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > most) return null; parts.push(part) }
  return new Uint8Array(Buffer.concat(parts))
}

/** The name as somebody may write it: `tasks:retry` and `tasks.retry` are the same. */
const nameFrom = (text: unknown): string => String(text ?? "").trim().replace(/^daychain\s+/, "").replace(":", ".").replaceAll("-", "_")
/** Why an agent cannot call this at all, with what the person can do instead. */
function never(name: string): Problem | null {
  if (!isName(name)) {
    const near = findOperations(name.replace(/[._]/g, " "), { among: operationNames.filter(forAgents) }).slice(0, 3).map(it => it.name)
    return problem("not-found", `There is no operation ${JSON.stringify(name.slice(0, 60))}.${near.length ? ` Near it: ${near.join(", ")}.` : ""}`, { at: "call" })
  }
  const it = operation(name)
  if (it.except.agent) return problem("person-only", `${name} is not for agents. ${it.except.agent}`)
  if (it.at === "computer") return problem("only-here", `${name} happens on the person's own computer: daychain ${commandName(name)}`)
  if (it.at === "administrator") return problem("only-here", `${name} is for whoever runs the server: daychain ${commandName(name)}`)
  return null
}

export async function callTool(tool: Tool, given: Thing, client: Client, o: CallOptions): Promise<Called | Needs> {
  const input = { ...given }
  // The factory as a whole, or the project of the folder when the agent works in one.
  if (tool.name === "status" && input.project === undefined) input.project = (await o.here()) ?? undefined
  const chosen = choose(tool, input), end = (call: Name, answer: Answer, more: Partial<Called> = {}): Called => ({ call, input, project: null, again: false, file: null, answer, ...more })
  if (!chosen) return end(tool.calls.find(it => it.call !== "any")?.call as Name, refused(problem("wrong", `${tool.name} needs one of: ${tool.calls.map(it => it.field).filter(Boolean).join(", ")}.`)))

  if (chosen === "calls.read") {
    const steps = (Array.isArray(input.steps) ? input.steps : []).filter(isThing).map(step => ({ ...step, call: nameFrom(step.call) } as Thing & { call: string }))
    let filled: string | null = null
    for (const step of steps) {
      const no = never(step.call)
      if (no) return end("calls.read", refused(no))
      const it = operation(step.call as Name)
      // A client may let `read` pass without asking the person. So this has to be true here as well, and not only in the service.
      if (it.effect !== "reads") return end("calls.read", refused(problem("wrong", `${step.call} changes something. Call it with change.`, { at: "steps" })))
      const own: Thing = isThing(step.input) ? { ...step.input } : {}
      if (own.project === undefined && filled) { if (it.in.properties?.project) own.project = filled } else {
        const need = await fillProject(it, own, client, o, Boolean(it.in.required?.includes("project")))
        if (need) return need
        if (typeof own.project === "string") filled = own.project
      }
      step.input = own
    }
    return end("calls.read", await client.any("calls.read", { steps }, { signal: o.signal }), { input: { steps }, project: filled })
  }

  const name = chosen === "any" ? nameFrom(input.call) : chosen, no = never(name)
  if (no) return end("operations.find", refused(no))
  const call = name as Name, it = operation(call), inside = chosen === "any" ? (bend(it.in, isThing(input.input) ? input.input : {}) as Thing) : inputOf(call, input)
  const need = await fillProject(it, inside, client, o, Boolean(it.in.required?.includes("project")))
  if (need) return need
  if (it.in.properties?.limit && inside.limit === undefined && target(tool.in).properties?.more) inside.limit = ROWS
  // What is not built is found as well. Otherwise somebody goes on looking for a way around it.
  if (call === "operations.find") Object.assign(inside, { all: true, limit: inside.find ? 5 : 1 })
  const about = typeof inside.project === "string" ? inside.project : null
  // Our own copy of the catalogue finds what is wrong at once. A factory that is newer than this door knows better, so only what it is sure of counts.
  const wrong = chosen === "any" ? null : fault(it.in, inside)
  if (wrong?.at && !(wrong.at in inside)) return end(call, refused(problem("wrong", tool.name === "review" && wrong.at === "seen" ? "\"seen\" is missing. show with what: \"change\" gives it, so that the yes is for what you saw." : wrong.says, { at: wrong.at })))
  if (call === "events.wait") return end(call, await wait(inside, client, o), { input: inside, project: about })
  const options: Options = { signal: o.signal, ...(typeof input.if === "string" ? { if: input.if } : {}), ...(input.try === true ? { try: true } : {}) }
  if (it.effect === "reads") {
    const answer = await client.any(call, inside, options)
    return end(call, answer, { input: inside, project: about, file: answer.got === "file" ? await bytesOf(answer) : null })
  }
  const { answer, again } = await change(call, inside, client, o, options, tool.name === "say")
  // A request that was settled meanwhile is shown as one.
  return end(again && answer.got === "data" && isThing(answer.data) && "ways" in answer.data && call !== "asks.get" ? "asks.get" : call, answer, { input: inside, project: about, again })
}
