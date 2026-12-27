// Calls over HTTP. Nothing is decided here: an address and a body become one call for the dispatcher, and its answer becomes a response. The only
// things that belong to HTTP itself are who is at the line, which page may call at all, and what a browser or a proxy keeps.

import { HEADERS, LIMITS, OURS, PREFIX, PROGRAM_TOKEN, type Answer, type Api, type Caller, type Options, type Part, type Peer, type Problem, type StreamItem } from "../contract"
import { problem } from "../ends"
import { all, beside, operation, PUBLIC, target, type JsonSchema, type Name } from "../operations"
import type { Come } from "./dispatch"
import { digest } from "./fit"
import { limiter } from "./oauth/where"
import { cut, plain } from "./words"

// ── Addresses ────────────────────────────────────────────────────────────────

type Route = { name: Name; method: string; steps: string[] }
const steps = (path: string): string[] => path.split("/").slice(1)
/** What stands in an address by its name comes before a place that takes anything: /goals/G12/contract is not the goal "contract". */
const ROUTES: Route[] = all.flatMap(([name, it]) => (it.http ? [{ name, method: it.http.method, steps: steps(it.http.path) }] : [])).sort((a, b) => weight(b) - weight(a))
function weight({ steps }: Route): number { return steps.reduce((sum, step, i) => sum + (step.startsWith("{") ? 0 : 2 ** (12 - i)), 0) }

/** Which operation belongs to an address below /api/v1. */
export function routeOf(method: string, path: string): { name: Name; params: Record<string, string> } | null {
  const given = steps(path)
  for (const route of ROUTES) {
    if (route.method !== method || route.steps.length !== given.length || !route.steps.every((step, i) => (step.startsWith("{") ? given[i] !== "" : step === given[i]))) continue
    try { return { name: route.name, params: Object.fromEntries(route.steps.flatMap((step, i) => (step.startsWith("{") ? [[step.slice(1, -1), decodeURIComponent(given[i]!)]] : []))) } } catch { return null }
  }
  return null
}

// ── What came in ─────────────────────────────────────────────────────────────

/** Text from an address as the kind of value that the schema wants. What does not fit stays text, and the check of the input says so. */
function valueOf(schema: JsonSchema, given: string[]): unknown {
  const s = target(schema), text = given[0]!, kinds = [s.type].flat()
  if (kinds.includes("array")) return given.map(one => valueOf(s.items ?? {}, [one]))
  if (kinds.includes("integer") || kinds.includes("number")) return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text
  if (kinds.includes("boolean")) return ["true", "1", ""].includes(text) ? true : ["false", "0"].includes(text) ? false : text
  if (kinds.includes("object") || (!s.type && !s.enum)) try { return JSON.parse(text) } catch { return text }
  return text
}
function fromQuery(name: Name, query: URLSearchParams): Record<string, unknown> {
  const { properties = {} } = operation(name).in, input: Record<string, unknown> = {}
  for (const field of new Set(query.keys())) if (field !== "fields" || Object.hasOwn(properties, "fields")) input[field] = Object.hasOwn(properties, field) ? valueOf(properties[field]!, query.getAll(field)) : query.get(field)
  return input
}
async function textOf(request: Request, most: number): Promise<string | null> {
  if (!request.body) return ""
  const reader = request.body.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > most) { await reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(parts))
}

// ── What goes out ────────────────────────────────────────────────────────────

/** Our own mark at the end of an ETag, so that the version before it can be sent back as it is. */
const BODY = /\.~[A-Za-z0-9_-]{10}$/
const inHeader = (value: unknown): string => JSON.stringify(value).replace(/[^\x20-\x7e]/g, sign => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`)
const clean = (text: string): string => text.replace(/[^\x20-\x7e]/g, "?").replaceAll('"', "'")

function answerWith(name: Name | null, answer: Answer, request: Request, id: string, options: Options): Response {
  const base = { [HEADERS.request]: id, "x-content-type-options": "nosniff", vary: "Authorization" }
  const json = (status: number, body: unknown, more: Record<string, string> = {}): Response => new Response(JSON.stringify(body ?? null), { status, headers: { ...base, "content-type": "application/json", "cache-control": "no-store", ...more } })
  switch (answer.got) {
    case "problem": return refusal(answer.problem, id)
    case "try": return json(200, answer.trial)
    case "ask": return json(202, answer.ask)
    case "job": return json(202, answer.job)
    case "stream": return stream(answer.events, base)
    case "file": return new Response(answer.body, { headers: {
      ...base, "content-type": answer.type, "content-length": String(answer.bytes), [HEADERS.sha256]: answer.sha256, [HEADERS.result]: inHeader(answer.fields), "cache-control": "private, no-cache", etag: `"${answer.sha256}"`,
      // It may be a page that an agent wrote. Nothing in it may run in the name of this address.
      "content-disposition": "attachment", "content-security-policy": "sandbox; default-src 'none'",
    } })
    case "data": {
      const more: Record<string, string> = answer.mark ? { [HEADERS.mark]: answer.mark } : {}
      if (request.method !== "GET" && operation(name!).effect === "changes") return json(200, answer.data, { ...more, ...(answer.version ? { etag: `"${clean(answer.version)}"` } : {}) })
      // The place in the record is another one each time and says nothing about the thing itself.
      const { mark: _, ...rest } = (typeof answer.data === "object" && answer.data !== null && !Array.isArray(answer.data) ? answer.data : { data: answer.data }) as Record<string, unknown>, etag = `"${clean(answer.version ?? "")}.~${digest([rest, options.fields ?? null]).slice(0, 10)}"`
      const headers = { ...more, etag, "cache-control": "private, no-cache" }
      if (request.headers.get("if-none-match")?.split(",").some(one => one.trim().replace(/^W\//, "") === etag)) return new Response(null, { status: 304, headers: { ...base, ...headers } })
      return json(200, answer.data, headers)
    }
  }
}
export const refusal = (why: Problem, id: string): Response => new Response(JSON.stringify({ ...why, request: why.request || id }), { status: why.status, headers: {
  "content-type": "application/problem+json", "cache-control": "no-store", "x-content-type-options": "nosniff", [HEADERS.request]: id, ...(why.retry === null ? {} : { "retry-after": String(why.retry) }), ...(why.code === "signed-out" ? { "www-authenticate": "Bearer realm=\"daychain\"" } : {}),
} })
function stream(events: AsyncIterable<StreamItem>, base: Record<string, string>): Response {
  const items = events[Symbol.asyncIterator](), encoder = new TextEncoder()
  const lines = (item: StreamItem): string => ("still" in item ? ": still\n\n" : "gap" in item ? `event: gap\nid: ${item.mark}\ndata: ${JSON.stringify({ mark: item.mark })}\n\n` : `id: ${item.id}\ndata: ${JSON.stringify(item.data)}\n\n`)
  const body = new ReadableStream<Uint8Array>({
    // Something goes out at once, so that whoever asked knows that the line stands.
    start(to) { to.enqueue(encoder.encode(": here\n\n")) },
    async pull(to) { try { const { done, value } = await items.next(); if (done) to.close(); else to.enqueue(encoder.encode(lines(value))) } catch { to.close() } },
    async cancel() { await items.return?.() },
  })
  return new Response(body, { headers: { ...base, "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } })
}

// ── The line itself ──────────────────────────────────────────────────────────

export type Line = { callerOf(request: Request, peer: Peer): Promise<Caller | Problem>; fetch: Api["fetch"] }
export function createHttp(o: {
  now(): number
  call(caller: Caller, name: string, input: unknown, options: Options, come: Come): Promise<Answer>
  person(token: string): Extract<Caller, { kind: "person" }> | null
  /** Null: nobody knows this sign-in. "off": shut out. */
  program(token: string): Omit<Extract<Caller, { kind: "program" }>, "surface" | "says"> | "off" | null
  addresses(): string[]
  parts(): Part[]
  log(line: string): void
}): Line {
  const strangers = limiter(60, o.now)
  /** Null: no sign-in came with it. */
  const tokenOf = (request: Request): string | null => { const given = request.headers.get("authorization"); return given === null ? null : /^Bearer +(\S{1,500})$/i.exec(given.trim())?.[1] ?? "" }
  function lookUp(token: string, request: Request, peer: Peer): Caller | Problem {
    if (!PROGRAM_TOKEN.test(token)) return o.person(token) ?? problem("signed-out", "This sign-in is not known here, or it ended.")
    const found = o.program(token), says = request.headers.get("user-agent")
    if (found === "off") return problem("signed-out", "This program was shut out. A person can let it in again.")
    return found ? { ...found, surface: peer.surface, says: says ? cut(plain(says).trim(), 200) || null : null } : problem("signed-out", "This sign-in is not known here, or it ended.")
  }
  /** Whether this comes from the computer itself. A page always says where it is from, or the app says it for the page. What only this computer may do is never done for one. */
  const here = (request: Request, peer: Peer): boolean => peer.here && !request.headers.has("origin") && !request.headers.has(HEADERS.page)
  const callerOf = async (request: Request, peer: Peer): Promise<Caller | Problem> => {
    const token = tokenOf(request)
    return token === null ? { kind: "nobody", here: here(request, peer), surface: peer.surface } : lookUp(token, request, peer)
  }
  /** Pages of somebody else never call here, also not with a sign-in that they got hold of. */
  const foreignPage = (request: Request): boolean => {
    const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site")
    if (site === "cross-site" || site === "same-site") return true
    if (origin === null) return false
    const own = [new URL(request.url).origin, ...o.addresses().flatMap(address => (URL.canParse(address) ? [new URL(address).origin] : []))]
    // Behind something that ends https, the page says https and the request itself does not.
    return !own.includes(origin) && !(URL.canParse(origin) && new URL(origin).host === request.headers.get("host"))
  }

  async function call(request: Request, peer: Peer, url: URL, id: string): Promise<Response> {
    const no = (code: Problem["code"], detail: string, more: { at?: string; retry?: number } = {}): Response => refusal(problem(code, detail, { ...more, request: id }), id), path = url.pathname.slice(PREFIX.length)
    if (foreignPage(request)) return no("not-allowed", "A page from another address cannot call the factory.")
    const route = routeOf(request.method, path)
    if (!route) { const other = ["GET", "POST"].find(method => routeOf(method, path)); return no("not-found", other ? `This address is for ${other}, and you sent ${clean(cut(request.method, 20))}.` : `There is no call at ${PREFIX}${clean(cut(path, 100))}. GET ${PREFIX}/operations lists all of them.`) }
    const { name, params } = route, it = operation(name)
    const found = await callerOf(request, peer)
    if ("code" in found && !PUBLIC.includes(name)) return refusal({ ...found, request: id }, id)
    const caller: Caller = "code" in found ? { kind: "nobody", here: here(request, peer), surface: peer.surface } : found
    if (caller.kind === "nobody" && it.effect === "changes" && !strangers(peer)) return no("slow-down", "Too many tries without a sign-in from this address.", { retry: 60 })

    let input: Record<string, unknown> = request.method === "GET" || it.body ? fromQuery(name, url.searchParams) : {}
    if (request.method === "POST" && !it.body) {
      if (Number(request.headers.get("content-length") ?? 0) > LIMITS.bodyBytes) return no("too-large", `A call can have at most ${LIMITS.bodyBytes} bytes. Send a file with files.send first.`)
      const text = await textOf(request, LIMITS.bodyBytes)
      if (text === null) return no("too-large", `A call can have at most ${LIMITS.bodyBytes} bytes. Send a file with files.send first.`)
      if (text.trim()) {
        // Without this a form on any page could send something here.
        if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return no("wrong", "Send the input as JSON, with the header Content-Type: application/json.")
        let said: unknown
        try { said = JSON.parse(text) } catch { return no("wrong", "The body is no JSON.") }
        if (typeof said !== "object" || said === null || Array.isArray(said)) return no("wrong", "The input has to be an object with its fields.")
        input = said as Record<string, unknown>
      }
    }
    for (const [field, text] of Object.entries(params)) {
      const value = valueOf(it.in.properties![field]!, [text])
      if (input[field] !== undefined && input[field] !== value) return no("wrong", `The address says ${clean(cut(text, 60))} and the input says something else.`, { at: field })
      input[field] = value
    }
    const last = request.headers.get("last-event-id")
    if (name === "events.stream" && last) input.after = last

    const header = (name: string): string | undefined => request.headers.get(name) ?? undefined, wait = /(?:^|[,;\s])wait=(\d{1,4})\b/.exec(request.headers.get(HEADERS.prefer) ?? "")?.[1], fields = beside(it).includes("fields") ? null : url.searchParams.get("fields"), seen = header(HEADERS.if)?.trim().replace(/^W\//, "").replace(/^"(.*)"$/, "$1").replace(BODY, version => (request.headers.get(HEADERS.if)!.includes(`"${version}`) || request.headers.get(HEADERS.if)!.trim() === version ? version : ""))
    const options: Options = {
      key: header(HEADERS.key) ?? header(HEADERS.action), ...(seen && seen !== "*" ? { if: seen } : {}), ...(["1", "true"].includes(header(HEADERS.try) ?? "") ? { try: true } : {}),
      ...(fields ? { fields: fields.split(",").map(field => field.trim()).filter(Boolean).slice(0, 100) } : {}), ...(wait ? { wait: Math.min(Number(wait), LIMITS.waitSeconds) } : {}), signal: request.signal,
    }
    // A quiet line would be cut after a few seconds otherwise. A stream says something now and then by itself, and a file may take its time.
    peer.timeout(request, it.gives === "stream" || it.gives === "file" || it.body ? 0 : LIMITS.waitSeconds + 30)
    const token = tokenOf(request), come: Come = {
      from: peer.from, door: peer.door === true && !request.headers.has(HEADERS.page), request: id, body: it.body ? request.body : null,
      ...(token === null ? {} : { still: () => { const now = lookUp(token, request, peer); return "code" in now ? null : now } }),
    }
    return answerWith(name, await o.call(caller, name, input, options, come), request, id, options)
  }

  return {
    callerOf,
    async fetch(request, peer) {
      const url = new URL(request.url), path = url.pathname
      if (!OURS.some(start => (start.endsWith("/") ? path.startsWith(start) : path === start || path.startsWith(`${start}/`)))) return null
      const id = `rq_${crypto.randomUUID().slice(0, 13).replace("-", "")}`
      try {
        if (path.startsWith(`${PREFIX}/`)) return await call(request, peer, url, id)
        for (const part of o.parts()) { const answer = await part.fetch(request, peer); if (answer) return answer }
        return refusal(problem("not-found", "There is nothing at this address.", { request: id }), id)
      } catch (error) {
        o.log(`${id} ${request.method} ${path} broke: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
        return refusal(problem("broken", `A fault in Daychain. Its number is ${id}, and the log of the factory has the reason.`, { request: id }), id)
      }
    },
  }
}
