// The door for agents. A message comes in, what belongs to it goes out: it knows no line, and the same call gives the same text over standard
// input and over HTTP, in the newest form of the protocol and in the older ones.
//
// It keeps nothing between two calls. What has to be remembered is with the client: a question carries its own state, and the name of a long
// wait says what it waits for. So a client may start it three times, go away and come back, or send every message somewhere else.

import { randomBytes } from "node:crypto"
import { ASK_CODE, LIMITS, MCP, type Answer, type Ask, type Client, type ClientCan, type Door, type DoorOptions, type Name, type Rpc, type Tool } from "../../contract"
import { fault as faultIn, isName, operation } from "../../operations"
import { instructions, toolsNow } from "../../operations/tools"
import { NoAnswer } from "../client"
import { bend, callTool, fillProject, loosely, type Called, type Choice } from "./call"
import { listing } from "./listing"
import { getPrompt, listPrompts } from "./prompts"
import { canOf, CODE, fault, hello, isNewest, isThing, META, note, result, RpcFault, type Keep, type Thing } from "./protocol"
import { callDigest, openPage, pageOf, seal, unseal, whichProject, type Question } from "./questions"
import { placeOf, renderTool, type Rendered } from "./render"
import { follow, listResources, placeFrom, templates, uriOf, type Place } from "./resources"

/** What the line adds to the options of the contract. */
export type Own = {
  /** Signs what goes to the client and comes back. The same for every message that may be answered here. */
  secret?: Uint8Array
  /** Whose door this is: an answer to a question counts for the same caller only. */
  who?: string
  /** False when nothing can be sent after the answer: then the older protocols get no questions and no news. */
  stays?: boolean
  now?: () => number
  can?: (name: Name) => boolean
  /** The random word of the marks, for tests. */
  word?: string
}
type Factory = { name: string; client: Client; isDefault: boolean }
type Send = (message: Rpc) => void
type Told = { kind: "complete"; body: Thing } | { kind: "input_required"; body: Thing } | { kind: "task"; body: Thing }

const HOUR: Keep = { ms: 3_600_000, scope: "private" }, MOMENT: Keep = { ms: 5_000, scope: "private" }
/** Shorter than the minute after which many clients give up on a tool. */
const PERSON_MS = 40_000, STATE_MS = 15 * 60_000
const words = (text: string, isError = false): Thing => ({ content: [{ type: "text", text }], ...(isError ? { isError } : {}) })
const contentOf = (it: Rendered): Thing => ({ content: [{ type: "text", text: it.text }, ...it.images.map(({ type, data }) => ({ type: "image", data, mimeType: type }))], ...(it.isError ? { isError: true } : {}) })
/** The factory is off, or the line to it broke. In the second case nobody knows what became of a change, and the same words again are safe. */
const silent = (error: NoAnswer, changes: boolean): string => (error.sent === "maybe" && changes
  ? `The factory (${error.where}) did not answer in time. It may have got the call.\n\nNext: make the same call once more. Within ten minutes nothing is done twice.`
  : `The factory (${error.where}) does not answer, so nothing was done.\n\nNext: tell the person to start it with: daychain up`)

// ── A long wait, as the newest protocol has it ───────────────────────────────

/** The name of a wait says everything about it. It gives no right: whoever asks for it needs the sign-in as for every call. */
type Wait = { f: string; p: string | null; o: string; u: string; m: string | null; c: number }
const waitName = (it: Wait): string | null => { const name = `w1.${Buffer.from(JSON.stringify([it.f, it.p, it.o, it.u, it.m, Math.floor(it.c / 1_000)])).toString("base64url")}`; return name.length <= 128 ? name : null }
function waitFrom(name: unknown): Wait {
  try {
    const [f, p, o, u, m, c] = JSON.parse(Buffer.from(/^w1\.([\w-]{1,1000})$/.exec(String(name))![1]!, "base64url").toString()) as [string, string | null, string, string, string | null, number]
    if ([f, o, u].every(it => typeof it === "string") && Number.isSafeInteger(c)) return { f, p, o, u, m, c: c * 1_000 }
  } catch { /* Not one of ours. */ }
  throw new RpcFault(CODE.params, "Unknown task")
}
/** A request or a job is over soon, a goal takes its time. */
const pollMs = (of: string): number => (/^(?:job_|ask_)|^[A-Z0-9]{4}$/.test(of) ? 3_000 : 15_000)

export function makeDoor(o: DoorOptions, own: Own = {}): Door {
  const secret = own.secret ?? randomBytes(32), who = own.who ?? "", now = own.now ?? Date.now, stays = own.stays ?? true, tools = toolsNow(own.can), tool = (name: string): Tool => tools.find(it => it.name === name)!
  /** Questions of ours to a client of the older protocols, and what they wait for. */
  const asked = new Map<string, (answer: Rpc) => void>(), followed = new Map<string, AbortController>(), closed = new AbortController()

  async function factoryNamed(name: unknown): Promise<Factory | string> {
    const all = await o.factories()
    if (!all.length) return "No factory is known on this computer yet.\n\nNext: tell the person to start one with: daychain up"
    if (name === undefined || name === null) return all.find(it => it.isDefault) ?? all[0]!
    return all.find(it => it.name === name) ?? `There is no factory named ${JSON.stringify(String(name).slice(0, 60))}. Known: ${all.map(it => it.name).join(", ")}.`
  }

  /** For the older protocols: a message to the client, and its answer. Null: nobody answered in time, or said no. */
  async function askNow(question: Question, send: Send, signal: AbortSignal): Promise<Thing | null> {
    const id = `daychain-${crypto.randomUUID()}`
    return new Promise(done => {
      const end = (answer: Thing | null, late = false): void => { clearTimeout(timer); signal.removeEventListener("abort", gone); asked.delete(id); if (late && !signal.aborted) send(note("notifications/cancelled", { requestId: id, reason: "Nobody answered in time." })); done(answer) }
      const gone = (): void => end(null), timer = setTimeout(() => end(null, true), PERSON_MS)
      signal.addEventListener("abort", gone)
      asked.set(id, answer => end(isThing(answer.result) && answer.result.action === "accept" ? answer.result : null))
      send({ jsonrpc: "2.0", id, method: question.method, params: question.params })
    })
  }

  const render = (it: Tool, called: Called, given: Thing): Rendered => renderTool(it, called.call, called.answer, { most: LIMITS.toolChars, part: placeOf(given.more).part, now: now(), input: { ...given, ...(called.call === "calls.read" ? called.input : {}) }, project: called.project, about: called.input, bytes: called.file, ...(own.word ? { word: own.word } : {}) })

  /** What became of a request after the page was opened. */
  async function settled(client: Client, code: string, signal: AbortSignal): Promise<Answer> {
    await client.any("events.wait", { of: code, until: "done", seconds: LIMITS.waitSeconds }, { signal })
    return client.any("asks.get", { ask: code }, { signal })
  }

  async function call(params: Thing, can: ClientCan, send: Send, signal: AbortSignal): Promise<Told> {
    const it = tools.find(one => one.name === params.name)
    if (!it) throw new RpcFault(CODE.params, `Unknown tool: ${String(params.name).slice(0, 60)}`)
    const done = (body: Thing): Told => ({ kind: "complete", body }), out = await o.signedOut()
    if (out) return done(words(out, true))
    const { more, ...rest } = loosely(it, isThing(params.arguments) ? params.arguments : {}), given = bend(it.in, { ...rest, ...(typeof more === "string" ? { more } : {}) }) as Thing, wrong = faultIn(it.in, given)
    if (wrong) return done(words(`${wrong.says}${it.name === "change" || it.name === "read" ? " find gives the right form with an example." : ""}`, true))
    const all = given.factory === undefined ? await o.factories() : []
    if (it.name === "status" && all.length > 1 && given.project === undefined && given.since === undefined) return done(await everywhere(it, all, given, signal))
    const factory = await factoryNamed(given.factory), first = typeof factory === "string" ? factory : await right(factory, all, it, given, signal)
    if (typeof first === "string") return done(words(first, true))
    return calledAt(first, all.length > 1, it, given, more, params, can, send, signal)
  }
  /** Nobody said which factory, and there are several: the answer says which one it was. */
  const at = (name: string, text: string): string => `In the factory "${name}":\n\n${text}`
  /** How all of them stand. One that does not answer keeps the others from nobody. */
  async function everywhere(it: Tool, all: Factory[], given: Thing, signal: AbortSignal): Promise<Thing> {
    const texts = await Promise.all(all.map(async factory => {
      try {
        const called = await callTool(it, { ...given }, factory.client, { factory: factory.name, here: async () => null, now, signal })
        return at(factory.name, "needs" in called ? "" : render(it, called, { ...given, factory: factory.name }).text)
      } catch (error) { if (signal.aborted || !(error instanceof NoAnswer)) throw error; return at(factory.name, silent(error, false)) }
    }))
    return words(texts.join("\n\n"))
  }
  /** The usual one, unless the project or the thing that was named is only in another. Two factories can both have a goal G2, so this looks no further than what is not here at all. */
  async function right(usual: Factory, all: Factory[], it: Tool, given: Thing, signal: AbortSignal): Promise<Factory> {
    const { project } = given, of = it.name === "wait" ? given.for : null
    if (all.length < 2 || (typeof project !== "string" && typeof of !== "string")) return usual
    const has = async (factory: Factory): Promise<boolean> => {
      try {
        if (typeof project === "string") { const answer = await factory.client.any("projects.list", { limit: 200 }, { signal, fields: ["items.*.id", "items.*.name"] }), items = answer.got === "data" && isThing(answer.data) && Array.isArray(answer.data.items) ? answer.data.items.filter(isThing) : []; return items.some(one => one.id === project || String(one.name).toLowerCase() === project.toLowerCase()) }
        return ASK_CODE.test(of as string) && (await factory.client.any("asks.get", { ask: of as string }, { signal })).got === "data"
      } catch { return false }
    }
    if (await has(usual)) return usual
    const others = all.filter(factory => factory.name !== usual.name), found = (await Promise.all(others.map(async factory => (await has(factory) ? [factory] : [])))).flat()
    return found.length === 1 ? found[0]! : usual
  }

  async function calledAt(factory: Factory, several: boolean, it: Tool, given: Thing, more: unknown, params: Thing, can: ClientCan, send: Send, signal: AbortSignal): Promise<Told> {
    const done = (body: Thing): Told => ({ kind: "complete", body }), { client } = factory, of = callDigest(it.name, params.arguments), state = params.requestState === undefined ? null : unseal(secret, who, params.requestState, of, now())
    const said = isThing(params.inputResponses) ? params.inputResponses : {}
    if (params.requestState !== undefined && !state) throw new RpcFault(CODE.params, "This answer came too late or belongs to another call. Call the tool again.")

    // The person was sent to the page of a request. The call itself was made before and is not made again.
    if (state?.about === "page" && state.ask) {
      const opened = isThing(said.page) && said.page.action === "accept", answer = opened ? await settled(client, state.ask, signal) : await client.any("asks.get", { ask: state.ask }, { signal })
      return done(contentOf(render(it, { call: "asks.get", input: {}, project: null, answer: waitsStill(answer), again: false, file: null }, {})))
    }
    let chosen = state?.about === "project" && isThing(said.project) && said.project.action === "accept" && isThing(said.project.content) && typeof said.project.content.project === "string" ? said.project.content.project : null
    const asks = can.asksWith.form && (isNewest(can) || stays), placed = more === undefined ? given : { ...given, more: placeOf(more).after ?? undefined }

    // A client that knows tasks does not hold the line for something that takes an hour.
    if (it.name === "wait" && can.tasks) { const task = await waitAsTask(it, factory, placed, signal); if (task) return task }
    const waits = it.name === "wait" && can.progress !== null
    const beat = (waited: number, most: number): void => { if (!signal.aborted) send(note("notifications/progress", { progressToken: can.progress, progress: waited, total: most, message: `Waited ${waited} of ${most} seconds.` })) }
    let beats = 0
    const still = can.progress === null || waits ? null : setInterval(() => { beats++; if (!signal.aborted) send(note("notifications/progress", { progressToken: can.progress, progress: beats, message: "Still at it." })) }, LIMITS.beatMs)
    try {
      for (;;) {
        const called = await callTool(it, placed, client, { factory: factory.name, here: async () => chosen ?? await o.projectHere(factory.name), now, signal, ...(waits ? { beat } : {}) })
        if ("needs" in called) {
          if (asks && !chosen && !state) {
            const question = whichProject(called.among, can)
            if (isNewest(can)) return { kind: "input_required", body: { inputRequests: { project: question }, requestState: seal(secret, who, { about: "project", of, ends: now() + STATE_MS }) } }
            const answer = await askNow(question, send, signal), content = isThing(answer?.content) ? answer.content : {}
            if (typeof content.project === "string") { chosen = content.project; continue }
          }
          return done(words(whichOne(it, called.among), true))
        }
        const { answer } = called
        if (answer.got === "ask" && !called.again) { const page = await atPage(it, answer.ask, client, can, of, send, signal); if (page) return page }
        if (answer.got === "job" && can.tasks) {
          const task = taskOf({ f: factory.name, p: null, o: answer.job.id, u: "done", m: null, c: now() }, `${answer.job.operation} goes on by itself.`)
          if (task) return task
        }
        const shown = render(it, called, several ? { ...given, factory: factory.name } : given)
        if (several) shown.text = at(factory.name, shown.text)
        // "Done" would be wrong when it was done before and not again.
        if (called.again && !shown.isError && answer.got !== "ask") shown.text = `The same call was made a few minutes ago. This is what became of it. Nothing was done twice.\n\n${shown.text}`
        return done(contentOf(shown))
      }
    } finally { if (still) clearInterval(still) }
  }

  /** Still open: the same words as at the beginning, so that the model says how to confirm it and not that it is done. */
  const waitsStill = (answer: Answer): Answer => (answer.got === "data" && isThing(answer.data) && answer.data.state === "open" ? { got: "ask", ask: answer.data as unknown as Ask } : answer)
  const whichOne = (it: Tool, among: Choice[]): string => `Which project is it about? ${among.map(one => one.id).join(", ")}.\n\nNext: call ${it.name} again with the project${it.name === "read" || it.name === "change" ? " in the input" : ""}. Ask the person when you do not know.`

  /** Offers to open the page of a request, where the client can do that. Null: it cannot, and the answer has the ways in words. */
  async function atPage(it: Tool, ask: Ask, client: Client, can: ClientCan, of: string, send: Send, signal: AbortSignal): Promise<Told | null> {
    const page = can.asksWith.url && (isNewest(can) || stays) ? pageOf(ask) : null
    if (!page) return null
    const question = openPage(ask, page, can)
    if (isNewest(can)) return { kind: "input_required", body: { inputRequests: { page: question }, requestState: seal(secret, who, { about: "page", ask: ask.code, of, ends: now() + STATE_MS }) } }
    if (!(await askNow(question, send, signal))) return null
    // The page is open. Whoever takes longer than the client waits for a tool finds the answer with `wait`.
    const answer = waitsStill(await client.any("asks.get", { ask: ask.code }, { signal }))
    return { kind: "complete", body: contentOf(render(it, { call: "asks.get", input: {}, project: null, answer, again: false, file: null }, {})) }
  }

  const taskOf = (it: Wait, says: string): Told | null => { const taskId = waitName(it); return taskId ? { kind: "task", body: { taskId, status: "working", statusMessage: says, createdAt: new Date(it.c).toISOString(), lastUpdatedAt: new Date(now()).toISOString(), ttlMs: null, pollIntervalMs: pollMs(it.o) } } : null }
  async function waitAsTask(it: Tool, factory: Factory, given: Thing, signal: AbortSignal): Promise<Told | null> {
    const first = await callTool(it, { ...given, seconds: 0 }, factory.client, { factory: factory.name, here: () => o.projectHere(factory.name), now, signal })
    if ("needs" in first || first.answer.got !== "data" || !isThing(first.answer.data)) return null
    if (first.answer.data.reached !== false) return { kind: "complete", body: contentOf(render(it, first, given)) }
    const until = String(first.input.until ?? "needs-you-or-done"), mark = until === "changed" && typeof first.answer.data.mark === "string" ? first.answer.data.mark : null
    return taskOf({ f: factory.name, p: first.project, o: String(first.input.of), u: until, m: mark, c: now() }, `Waits for ${String(first.input.of)}.`)
  }
  async function getTask(params: Thing, signal: AbortSignal): Promise<Thing> {
    const wait = waitFrom(params.taskId), out = await o.signedOut(), at = new Date(now()).toISOString()
    const task = (status: string, more: Thing): Thing => ({ taskId: params.taskId, status, createdAt: new Date(wait.c).toISOString(), lastUpdatedAt: at, ttlMs: null, pollIntervalMs: pollMs(wait.o), ...more })
    if (out) return task("completed", { result: words(out, true) })
    const factory = await factoryNamed(wait.f)
    if (typeof factory === "string") throw new RpcFault(CODE.params, "Unknown task")
    const input = { of: wait.o, until: wait.u, seconds: 0, ...(wait.p ? { project: wait.p } : {}), ...(wait.m ? { after: wait.m } : {}) }
    let answer: Answer
    // A factory that starts again is no reason to lose a wait of hours.
    try { answer = await factory.client.any("events.wait", input, { signal }) } catch (error) { if (signal.aborted) throw error; return task("working", { statusMessage: "The factory does not answer now. It is asked again." }) }
    if (answer.got === "problem" && answer.problem.retry !== null) return task("working", { statusMessage: "The factory cannot say it now. It is asked again." })
    if (answer.got === "data" && isThing(answer.data) && answer.data.reached === false) return task("working", { statusMessage: `Waits for ${wait.o}.` })
    return task("completed", { result: contentOf(render(tool("wait"), { call: "events.wait", input, project: wait.p, answer, again: false, file: null }, {})) })
  }

  async function read(params: Thing, can: ClientCan, signal: AbortSignal): Promise<Thing> {
    const place = placeFrom(params.uri, tools), gone = (): never => { throw new RpcFault(isNewest(can) ? CODE.params : CODE.gone, "Resource not found", { uri: String(params.uri).slice(0, 500) }) }
    if (!place) return gone()
    const out = await o.signedOut()
    if (out) throw new RpcFault(CODE.inside, out)
    const factory = await factoryNamed(place.factory ?? undefined)
    if (typeof factory === "string") return gone()
    const it = tool(place.what === "status" ? "status" : "show"), given = place.what === "status" ? {} : { what: place.what, id: place.id }
    const called = await callTool(it, { ...given, ...(place.project ? { project: place.project } : {}) }, factory.client, { factory: factory.name, here: async () => null, now, signal })
    if ("needs" in called || (called.answer.got === "problem" && called.answer.problem.code === "not-found")) return gone()
    const shown = render(it, called, given), uri = String(params.uri)
    if (shown.isError) throw new RpcFault(CODE.inside, shown.text)
    return { contents: [{ uri, mimeType: "text/plain", text: shown.text }, ...shown.images.map(({ type, data }) => ({ uri, mimeType: type, blob: data }))] }
  }

  /** The beginning of a value, for a client that completes what somebody types. */
  async function complete(params: Thing, signal: AbortSignal): Promise<Thing> {
    const argument = isThing(params.argument) ? params.argument : {}, name = String(argument.name ?? ""), begun = String(argument.value ?? "").toLowerCase(), before = isThing(params.context) && isThing(params.context.arguments) ? params.context.arguments : {}
    const values = (all: string[]): Thing => { const found = all.filter(it => it.toLowerCase().startsWith(begun)); return { completion: { values: found.slice(0, 100), total: found.length, hasMore: found.length > 100 } } }
    if (name === "what" && isThing(params.ref) && params.ref.type === "ref/resource") return values(tool("show").calls.flatMap(it => it.value ?? []))
    const factory = await o.signedOut() ? "" : await factoryNamed(undefined)
    if (typeof factory === "string") return values([])
    const kind = name === "change" ? "change" : name === "id" ? String(before.what ?? "") : "", list = name === "project" ? "projects.list" : tool("show").calls.find(it => it.value === kind)?.call.replace(/\.\w+$/, ".list")
    if (!list || !isName(list)) return values([])
    const it = operation(list), input: Thing = { ...(it.in.properties?.limit ? { limit: 100 } : {}), ...(typeof before.project === "string" ? { project: before.project } : {}) }
    const answer = await fillProject(it, input, factory.client, { here: () => o.projectHere(factory.name), signal }, true).then(() => factory.client.any(list, input, { signal })).catch(() => null)
    return values(answer?.got === "data" && isThing(answer.data) && Array.isArray(answer.data.items) ? answer.data.items.filter(isThing).map(it => String(it.id)) : [])
  }

  const placesOf = (uris: unknown): Place[] => (Array.isArray(uris) ? uris.slice(0, 100) : []).flatMap(uri => placeFrom(uri, tools) ?? [])
  /** News about some addresses, until the signal ends it. */
  async function news(places: Place[], tell: (uri: string) => void, signal: AbortSignal): Promise<void> {
    const byFactory = new Map<string | null, Place[]>()
    for (const place of places) byFactory.set(place.factory, [...(byFactory.get(place.factory) ?? []), place])
    await Promise.all([...byFactory].map(async ([name, some]) => { const factory = await o.signedOut() ? "" : await factoryNamed(name ?? undefined); if (typeof factory !== "string") await follow(factory.client, some, tell, signal) }))
  }
  /** The newest protocol: one request that stays open and tells what changed. It ends when the client takes it back. */
  async function listen(message: Rpc, can: ClientCan, send: Send, signal: AbortSignal): Promise<Rpc | null> {
    const wanted = isThing(message.params?.notifications) ? message.params.notifications : {}, places = placesOf(wanted.resourceSubscriptions), mine = { [`${META}subscriptionId`]: message.id }
    // The lists stay as they are while somebody is connected, so there is no news of them to promise.
    send(note("notifications/subscriptions/acknowledged", { notifications: places.length ? { resourceSubscriptions: places.map(uriOf) } : {}, _meta: mine }))
    if (places.length) await news(places, uri => send(note("notifications/resources/updated", { uri, _meta: mine })), signal)
    else await new Promise<void>(done => { if (signal.aborted) done(); else signal.addEventListener("abort", () => done()) })
    return closed.signal.aborted ? result(message, can, { _meta: mine }, { version: o.version }) : null
  }

  async function answer(message: Rpc, can: ClientCan, send: Send, signal: AbortSignal): Promise<Rpc | null> {
    const params = message.params ?? {}, newest = isNewest(can), give = (body: object, keep?: Keep): Rpc => result(message, can, body, { version: o.version, ...(keep ? { keep } : {}) })
    const only = (): RpcFault => new RpcFault(CODE.method, `Method not found: ${String(message.method).slice(0, 80)}`)
    switch (message.method) {
      case "server/discover": return give(hello(can, { version: o.version, instructions }), HOUR)
      case "initialize": return give(hello(can, { version: o.version, instructions }))
      case "ping": if (newest) throw only(); return give({})
      case "tools/list": return give({ tools: listing((await o.factories().catch(() => [])).length, own.can) }, HOUR)
      case "tools/call": { const told = await call(params, can, send, signal); return result(message, can, told.body, { version: o.version, kind: told.kind }) }
      case "resources/list": { const factory = await o.signedOut() ? "" : await factoryNamed(undefined); return give({ resources: await listResources(typeof factory === "string" ? null : factory.client, null, signal) }, MOMENT) }
      case "resources/templates/list": return give({ resourceTemplates: templates(tools) }, HOUR)
      case "resources/read": return give(await read(params, can, signal), MOMENT)
      case "resources/subscribe": case "resources/unsubscribe": {
        if (newest || !stays) throw only()
        const uri = String(params.uri), [place] = placesOf([uri])
        if (!place) throw new RpcFault(CODE.gone, "Resource not found", { uri: uri.slice(0, 500) })
        followed.get(uri)?.abort(); followed.delete(uri)
        if (message.method === "resources/subscribe") { const until = new AbortController(); followed.set(uri, until); void news([place], () => send(note("notifications/resources/updated", { uri })), until.signal).catch(() => {}) }
        return give({})
      }
      case "prompts/list": return give({ prompts: listPrompts() }, HOUR)
      case "prompts/get": return give(getPrompt(params.name, params.arguments))
      case "completion/complete": return give(await complete(params, signal))
      case "subscriptions/listen": if (!newest) throw only(); return listen(message, can, send, signal)
      case "tasks/get": case "tasks/update": case "tasks/cancel": {
        if (!newest) throw only()
        if (!can.tasks) throw new RpcFault(CODE.ability, "Missing required client capability", { requiredCapabilities: { extensions: { [MCP.tasks]: {} } } })
        if (message.method === "tasks/get") return give(await getTask(params, signal))
        // Nothing is asked while a task waits, and there is nothing to stop: only whoever waits stops waiting.
        waitFrom(params.taskId)
        return give({})
      }
      default: throw only()
    }
  }

  return {
    async handle(message, send, { signal, session }) {
      if (!isThing(message) || message.jsonrpc !== "2.0") return send(fault(undefined, CODE.request, "This is no JSON-RPC 2.0 message."))
      if (message.method === undefined) { asked.get(String(message.id))?.(message); return }
      // A notification has no answer. The one that takes a call back belongs to the line, which knows its calls.
      if (message.id === undefined || message.id === null) return
      const own = AbortSignal.any([signal, closed.signal])
      try {
        const end = await answer(message, canOf(message, session), send, own)
        if (end && !signal.aborted) send(end)
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof RpcFault) return send(fault(message.id, error.code, error.message, error.data))
        const off = error instanceof NoAnswer ? error : null
        // What went wrong inside is for whoever looks for the fault. The message of an error can have words of a call in it, so it is left out.
        if (!off) console.error(`daychain: ${error instanceof Error ? `${error.name} ${error.stack?.split("\n").find(line => line.includes("/src/"))?.trim() ?? ""}` : "a fault"} in ${message.method}`)
        // A factory that is off is nothing wrong with the message. The model has to read it, so it is an answer.
        if (message.method === "tools/call") {
          const changes = tools.find(it => it.name === message.params?.name)?.effect === "changes"
          return send(result(message, canOf(message, session), words(off ? silent(off, changes) : "Something went wrong in Daychain itself.\n\nNext: try once more. If it stays, tell the person.", true), { version: o.version }))
        }
        send(fault(message.id, CODE.inside, off ? "The factory does not answer. Start it with: daychain up" : "A fault in Daychain."))
      }
    },
    close() { closed.abort(); for (const it of followed.values()) it.abort(); followed.clear() },
  }
}
