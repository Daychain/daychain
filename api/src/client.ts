// The client of a factory for everybody who is no agent: the command line, the app, a script, the agents' door. It is made from the catalogue at
// run time and typed from it. Nothing of Bun or Node is used here, so that a page can use it as well.

import { HEADERS, LIMITS, PREFIX, type Answer, type Line, type MakeClient, type Options, type Problem, type SignIn, type StreamItem, type Surface, type Trial } from "../contract"
import { CallError, NeedsPerson, problem } from "../ends"
import { errors, isName, operation, params, type ErrorCode, type Input, type Name, type Operation, type Output } from "../operations"

/** The factory did not answer. `sent: "no"`: the call never left, so nothing can have happened. "maybe": ask calls.get with `key` what became of it. */
export class NoAnswer extends Error {
  constructor(readonly where: string, readonly sent: "no" | "maybe", readonly key: string | null = null, why = "") {
    super(`${where} does not answer.${why ? ` ${why}` : ""}${sent === "maybe" && key ? ` It may have got the call. Its key is ${key}.` : ""}`)
  }
}

/** A read waits this long for its answer, a change longer: whoever stops waiting for a change does not know whether it was done. */
const READ_MS = 20_000, CHANGE_MS = 35_000
/** A stream says something every LIMITS.beatMs. After three times that long without a word, the line counts as broken. */
const QUIET_MS = 3 * LIMITS.beatMs
/** Waits before the next try of a broken stream. The last one is used from then on. */
const AGAIN_MS = [500, 1_000, 2_000, 5_000, 15_000, 30_000]

const pause = (ms: number, signal?: AbortSignal): Promise<void> => new Promise(done => {
  if (signal?.aborted) return done()
  const end = (): void => { clearTimeout(timer); signal?.removeEventListener("abort", end); done() }
  const timer = setTimeout(end, ms)
  signal?.addEventListener("abort", end)
})

/** The address, the body and the headers of one call. */
export function requestOf(name: Name, input: Record<string, unknown>, o: Options & { key?: string }): { path: string; init: RequestInit } {
  const it = operation(name), http = it.http!, inPath = new Set(params(http.path)), query = new URLSearchParams(), rest: Record<string, unknown> = {}
  const path = http.path.replace(/\{(\w+)\}/g, (_, field: string) => {
    const value = String(input[field] ?? "")
    // "." and ".." would be taken out of the address on the way, and another operation would be called.
    if (!value || value === "." || value === "..") throw new CallError(problem("wrong", value ? `${field} cannot be "${value}".` : `"${field}" is missing.`, { at: field }))
    return encodeURIComponent(value)
  })
  for (const [field, value] of Object.entries(input)) {
    if (inPath.has(field) || value === undefined) continue
    if (http.method === "POST" && !it.body) rest[field] = value
    // A list is the same name several times.
    else for (const one of Array.isArray(value) ? value : [value]) query.append(field, String(one))
  }
  if (o.fields?.length) query.set("fields", o.fields.join(","))
  const headers: Record<string, string> = { accept: it.gives === "stream" ? "text/event-stream" : it.gives === "file" ? "*/*" : "application/json" }
  if (http.method === "POST" && !it.body) headers["content-type"] = "application/json"
  if (o.key) headers[HEADERS.key] = o.key
  if (o.if) headers[HEADERS.if] = o.if
  if (o.try) headers[HEADERS.try] = "1"
  if (o.wait) headers[HEADERS.prefer] = `wait=${Math.min(o.wait, LIMITS.waitSeconds)}`
  const asked = query.toString()
  return { path: `${PREFIX}${path}${asked ? `?${asked}` : ""}`, init: { method: http.method, headers, ...(http.method === "POST" && !it.body ? { body: JSON.stringify(rest) } : {}) } }
}

async function textOf(response: Response): Promise<string> {
  // A factory can be somebody else's computer. What it sends is taken up to the limit that the calls themselves have, and not further.
  const parts: Uint8Array[] = [], most = LIMITS.answerBytes * 2
  let size = 0
  if (!response.body) return ""
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > most) { await reader.cancel().catch(() => {}); throw new CallError(problem("too-large", "The factory sent more than a call can answer.")) }
    parts.push(value)
  }
  const whole = new Uint8Array(size)
  let at = 0
  for (const part of parts) { whole.set(part, at); at += part.length }
  return new TextDecoder().decode(whole)
}

const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const json = (text: string): unknown => { try { return JSON.parse(text) } catch { return undefined } }

/** What a refusal says. Something that is not one of our problems comes from an older service, or from something in between. */
function problemOf(response: Response, body: unknown): Problem {
  const request = response.headers.get(HEADERS.request) ?? ""
  if (isThing(body) && typeof body.code === "string" && Object.hasOwn(errors, body.code) && typeof body.detail === "string") {
    const row = errors[body.code as ErrorCode], text = (field: string, otherwise: string): string => (typeof body[field] === "string" ? body[field] as string : otherwise)
    return {
      type: `urn:daychain:problem:${body.code}`, title: text("title", row.title), status: response.status, detail: body.detail, code: body.code as ErrorCode, next: text("next", row.next),
      retry: typeof body.retry === "number" ? body.retry : null, ...(typeof body.at === "string" ? { at: body.at } : {}), ...(body.now === undefined ? {} : { now: body.now }), request: text("request", request),
    }
  }
  const said = isThing(body) && typeof body.error === "string" ? ` It said: ${JSON.stringify(body.error.slice(0, 300))}.` : ""
  if (response.status === 401) return problem("signed-out", `The factory does not know this sign-in.${said}`, { request })
  if (response.status === 404 || response.status === 405) return problem("protocol", `What answers there does not know these calls. Either it is an older Daychain or something else.${said}`, { request })
  if (response.status === 429) return problem("slow-down", "Too many calls.", { request, retry: Number(response.headers.get("retry-after")) || 2 })
  return problem("broken", `The answer had the status ${response.status} and no reason.${said}`, { request })
}

const isAsk = (body: unknown): body is Output<"asks.get"> => isThing(body) && typeof body.code === "string" && Array.isArray(body.does) && Array.isArray(body.ways)
const isTrial = (body: unknown): body is Trial => isThing(body) && Array.isArray(body.would) && typeof body.possible === "boolean"

async function answerOf(it: Operation, response: Response, o: Options): Promise<Answer> {
  if (!response.ok) return { got: "problem", problem: problemOf(response, json(await textOf(response))) }
  if (it.gives === "file" && !o.try) {
    const result = response.headers.get(HEADERS.result)
    return { got: "file", type: response.headers.get("content-type") ?? "application/octet-stream", bytes: Number(response.headers.get("content-length") ?? 0), sha256: response.headers.get(HEADERS.sha256) ?? "", fields: result ? json(result) ?? null : null, body: response.body ?? new Blob([]).stream() }
  }
  const body = json(await textOf(response))
  if (body === undefined) return { got: "problem", problem: problem("protocol", "What answered there does not speak like a factory.", { request: response.headers.get(HEADERS.request) ?? "" }) }
  if (o.try && isTrial(body)) return { got: "try", trial: body }
  // An answer to asks.get is a request as well, but it is what was asked for. Only 202 says that something waits.
  if (response.status === 202 && isAsk(body)) return { got: "ask", ask: body }
  if (it.takes === "long" || response.status === 202) return { got: "job", job: body as Output<"jobs.get"> }
  return { got: "data", data: body, version: response.headers.get("etag")?.replace(/^(?:W\/)?"(.*)"$/, "$1") ?? null, mark: response.headers.get(HEADERS.mark) }
}

/** Server-sent events, as they come in any pieces. */
export async function* readEvents(body: ReadableStream<Uint8Array>, quietMs = QUIET_MS, signal?: AbortSignal): AsyncGenerator<StreamItem> {
  const reader = body.getReader(), decoder = new TextDecoder()
  // Whoever stops is heard here as well. A signal that was joined from two others does not always reach an answer that is under way.
  const stopped = new Promise<"quiet">(done => { if (signal?.aborted) done("quiet"); else signal?.addEventListener("abort", () => done("quiet"), { once: true }) })
  let held = "", id = "", kind = "", data: string[] = []
  const take = (): StreamItem | null => {
    const text = data.join("\n"), was = kind, value = json(text)
    data = []; kind = ""
    if (was === "still") return { still: true }
    if (was === "gap" || (isThing(value) && value.gap === true)) return { gap: true, mark: isThing(value) && typeof value.mark === "string" ? value.mark : id }
    return text === "" ? null : { id, data: value }
  }
  try {
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const quiet = new Promise<"quiet">(done => { timer = setTimeout(() => done("quiet"), quietMs) })
      const piece = await Promise.race([reader.read(), quiet, stopped])
      clearTimeout(timer)
      if (piece === "quiet" || piece.done) return
      held += decoder.decode(piece.value, { stream: true })
      if (held.length > LIMITS.answerBytes) return
      for (let end; (end = /\r\n|\n|\r(?!$)/.exec(held)); ) {
        const line = held.slice(0, end.index)
        held = held.slice(end.index + end[0].length)
        if (line === "") { const item = take(); if (item) yield item; continue }
        if (line.startsWith(":")) { yield { still: true }; continue }
        const at = line.indexOf(":"), field = at < 0 ? line : line.slice(0, at), value = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "")
        if (field === "data") data.push(value)
        else if (field === "id" && !value.includes("\0")) id = value
        else if (field === "event") kind = value
      }
    }
  } finally { void reader.cancel().catch(() => {}) }
}

/** What the caller is. It is only what it says of itself, and the service never decides anything by it. */
const AGENT: Record<Surface, string> = { app: "daychain-app", browser: "daychain-browser", command: "daychain-command", agent: "daychain-mcp", call: "daychain-client", webhook: "daychain-webhook" }

export const makeClient: MakeClient = (line: Line, signIn: SignIn | null, o = {}) => {
  let closed = false
  const agent = AGENT[o.surface ?? "call"]

  async function reach(path: string, init: RequestInit, key: string | null, most: number | null, signal?: AbortSignal): Promise<Response> {
    if (closed) throw new NoAnswer(line.where, "no", null, "The line was closed.")
    const headers = { ...(init.headers as Record<string, string>), "user-agent": agent, ...(signIn ? { authorization: `Bearer ${signIn.token}` } : {}) }
    const signals = [...(signal ? [signal] : []), ...(most === null ? [] : [AbortSignal.timeout(most)])]
    try { return await line.fetch(path, { ...init, headers, redirect: "error", ...(signals.length ? { signal: AbortSignal.any(signals) } : {}) }) } catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof NoAnswer) throw new NoAnswer(error.where, error.sent, error.sent === "maybe" ? key : null)
      throw new NoAnswer(line.where, "maybe", key)
    }
  }

  async function any(name: string, input: unknown, given: Options = {}): Promise<Answer> {
    if (!isName(name)) return { got: "problem", problem: problem("not-found", `There is no operation named "${name}".`) }
    const it = operation(name)
    if (!it.http) return { got: "problem", problem: problem("not-found", `${name} is no call at a factory. ${it.except.call ?? ""}`.trim()) }
    if (it.gives === "stream") return { got: "stream", events: follow(input as Input<"events.stream">, given) }
    const key = given.key ?? (it.repeat === "key" && !given.try ? crypto.randomUUID() : undefined), options = { ...given, ...(key ? { key } : {}) }
    let request
    try { request = requestOf(name, isThing(input) ? input : {}, options) } catch (error) {
      if (error instanceof CallError) return { got: "problem", problem: error.problem }
      throw error
    }
    const waits = (given.wait ?? (name === "events.wait" ? Number((input as { seconds?: number }).seconds ?? LIMITS.waitSeconds) : 0)) * 1_000
    const most = (it.gives === "file" ? 10 * 60_000 : it.effect === "reads" ? READ_MS : CHANGE_MS) + waits
    // With a key, or when it only reads, sending it again does nothing twice. So a line that breaks once is no reason to trouble anybody.
    const again = Boolean(key) || it.repeat === "safe"
    for (let tries = 0; ; tries++) {
      try {
        const response = await reach(request.path, request.init, key ?? null, most, given.signal), answer = await answerOf(it, response, given)
        if (answer.got === "problem" && answer.problem.code === "running" && tries < 5) { await pause((answer.problem.retry ?? 1) * 1_000, given.signal); continue }
        return answer
      } catch (error) {
        if (given.signal?.aborted) throw error
        if (error instanceof CallError) return { got: "problem", problem: error.problem }
        const silent = error instanceof NoAnswer ? error : new NoAnswer(line.where, "maybe", key ?? null)
        if (!again || tries >= 1 || silent.sent === "no") throw silent
        await pause(AGAIN_MS[tries]!, given.signal)
      }
    }
  }
  const ask = <N extends Name>(name: N, input: Input<N>, options?: Options) => any(name, input, options) as Promise<Answer<Output<N>>>

  async function* follow(input: Input<"events.stream">, given: Options = {}): AsyncGenerator<StreamItem> {
    const it = operation("events.stream")
    let after = input.after ?? null, broke = 0, met = false
    while (!closed && !given.signal?.aborted) {
      try {
        const { path, init } = requestOf("events.stream", { ...input, after: after ?? undefined }, {})
        if (after) (init.headers as Record<string, string>)["last-event-id"] = after
        // The time limit holds for the beginning only. From then on the stream has to say something now and then.
        const stop = new AbortController(), began = setTimeout(() => stop.abort(), READ_MS), signal = given.signal ? AbortSignal.any([given.signal, stop.signal]) : stop.signal
        const response = await reach(path, init, null, null, signal).finally(() => clearTimeout(began))
        if (!response.ok || !response.body) {
          const { problem: refused } = await answerOf(it, response, {}) as Extract<Answer, { got: "problem" }>
          if (refused.code === "gone" && after) { after = null; yield { gap: true, mark: "" }; continue }
          if (!(met && errors[refused.code].retry)) throw new CallError(refused)
        } else {
          met = true
          for await (const item of readEvents(response.body, QUIET_MS, given.signal)) {
            broke = 0
            if ("id" in item && item.id) after = item.id
            if ("gap" in item && item.mark) after = item.mark
            yield item
          }
        }
      } catch (error) {
        if (given.signal?.aborted) return
        // Before the first word it is an answer: the factory is not there. Later it is a break, and it goes on by itself.
        if (error instanceof CallError || !met) throw error
      }
      if (closed || given.signal?.aborted) return
      await pause(AGAIN_MS[Math.min(broke++, AGAIN_MS.length - 1)]!, given.signal)
    }
  }

  return {
    where: line.where, any, ask, follow,
    async call(name, input, options) {
      const answer = await ask(name, input, options)
      if (answer.got === "problem") throw new CallError(answer.problem)
      if (answer.got === "ask") throw new NeedsPerson(answer.ask)
      if (answer.got === "job") return answer.job as never
      if (answer.got !== "data") throw new Error(`${name} gives a ${answer.got}. Use ask, file or follow for it.`)
      return answer.data
    },
    async file(name, input, options) {
      const answer = await any(name, input, options)
      if (answer.got === "problem") throw new CallError(answer.problem)
      if (answer.got === "ask") throw new NeedsPerson(answer.ask)
      if (answer.got !== "file") throw new Error(`${name} gives no file.`)
      return answer
    },
    async send(input, body) {
      const key = crypto.randomUUID(), { path, init } = requestOf("files.send", input, { key })
      const response = await reach(path, { ...init, headers: { ...(init.headers as Record<string, string>), "content-type": "application/octet-stream" }, body, ...(body instanceof Blob ? {} : { duplex: "half" }) } as RequestInit, key, 30 * 60_000)
      const answer = await answerOf(operation("files.send"), response, {})
      if (answer.got === "problem") throw new CallError(answer.problem)
      if (answer.got !== "data") throw new Error(`files.send gives a ${answer.got}.`)
      return answer.data as Output<"files.send">
    },
    close() { closed = true; line.close() },
  }
}
