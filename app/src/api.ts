// One typed call per route in the wire contract. Nothing here throws: every call
// resolves to a Result, so callers handle the failure where it happened. Every answer
// is checked before anybody sees it (check.ts).

import type { Channel, Id, Millis, NewToken, Resolve } from "@protocol"
import { checked, reads, type Check } from "./check"

export type Failure = {
  ok: false
  /** The HTTP status, or 0 when the service could not be reached at all. */
  status: number
  /** One plain sentence, ready to show. */
  error: string
  /** The name of the reason, from the calls under /api/v1. */
  code?: string
  /** Nothing was done yet: this request waits for a yes, and after it the factory does what was asked. */
  ask?: string
}
export type Result<T> = { ok: true; data: T } | Failure

/** `before` is the id of the oldest message already held (exact), or a time. */
export type MessageQuery = { thread?: Id; channel?: Channel; agent?: Id; before?: Id | Millis; limit?: number }

export type Api = ReturnType<typeof createApi>

/** The part of fetch the app uses. Tests pass their own. `lost` says that the connection broke: whatever answers next may be another program. */
export type Fetcher = ((input: string, init?: RequestInit) => Promise<Response>) & { lost?: () => void }

const seg = encodeURIComponent

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value))
  const text = search.toString()
  return text ? `?${text}` : ""
}

function sentence(status: number, body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string" && body.error) return body.error
  if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string" && body.detail) return body.detail
  if (status === 401) return "This token is not valid any more."
  if (status === 403) return "Your role does not allow this."
  if (status === 404) return "This could not be found."
  if (status >= 500) return "The service had a problem. Try again."
  return `The request failed (${status}).`
}

/** A question that nobody answered by then has failed. A write has no such end: nobody would know whether it was done. */
const PATIENCE_MS = 30_000

/** `onLeft` hears how many records of an answer could not be read. */
export function createApi(getToken: () => string | null, fetcher: Fetcher = (input, init) => fetch(input, init), onLeft?: (count: number) => void) {
  async function call<T>(check: Check<T>, method: string, path: string, body?: unknown, open = false, stop?: AbortSignal): Promise<Result<T>> {
    const headers: Record<string, string> = { Accept: "application/json" }
    const token = getToken()
    if (token && !open) headers.Authorization = `Bearer ${token}`
    if (body !== undefined) headers["Content-Type"] = "application/json"
    let response: Response
    try {
      response = await fetcher(`/api${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        ...(method === "GET" ? { signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(PATIENCE_MS)]) : AbortSignal.timeout(PATIENCE_MS) } : {}),
      })
    } catch {
      return { ok: false, status: 0, error: "The service cannot be reached." }
    }
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      if (response.ok) return { ok: false, status: response.status, error: "The service sent an answer that could not be read." }
    }
    if (!response.ok) {
      const code = data && typeof data === "object" && "code" in data && typeof data.code === "string" ? { code: data.code } : {}
      const ask = data && typeof data === "object" && "ask" in data && data.ask && typeof data.ask === "object" && "id" in data.ask && typeof data.ask.id === "string" ? { ask: data.ask.id } : {}
      return { ok: false, status: response.status, error: sentence(response.status, data), ...code, ...ask }
    }
    const read = checked(check, data)
    if (read.left) onLeft?.(read.left)
    return read.data === null ? { ok: false, status: response.status, error: "The service sent an answer that could not be read." } : { ok: true, data: read.data }
  }

  const get = <T>(check: Check<T>, path: string) => call(check, "GET", path)
  const post = <T>(check: Check<T>, path: string, body: unknown = {}) => call(check, "POST", path, body)
  const ws = (id: Id) => `/workstreams/${seg(id)}`

  return {
    health: () => call(reads.health, "GET", "/health", undefined, true),
    me: () => get(reads.me, "/me"),
    about: () => get(reads.about, "/v1/about"),

    /** Nothing new starts there. What is being done goes on to its end. */
    pause: (id: Id) => post(reads.workstream, `${ws(id)}/pause`),
    /** `lifts` names every reason that an owner can end and saw. */
    goOn: (id: Id, lifts: string[]) => post(reads.workstream, `${ws(id)}/continue`, { lifts }),

    workstreams: () => get(reads.workstreams, "/workstreams"),
    overview: (id: Id) => get(reads.overview, ws(id)),
    tasks: (id: Id) => get(reads.tasks, `${ws(id)}/tasks`),
    task: (id: Id, task: Id) => get(reads.task, `${ws(id)}/tasks/${seg(task)}`),
    patch: (id: Id, task: Id) => get(reads.patch, `${ws(id)}/tasks/${seg(task)}/patch`),
    agents: (id: Id) => get(reads.agents, `${ws(id)}/agents`),
    messages: (id: Id, q: MessageQuery = {}) => get(reads.messages, `${ws(id)}/messages${query(q)}`),
    attention: (id: Id, open = false) => get(reads.attention, `${ws(id)}/attention${query({ open: open ? 1 : undefined })}`),
    resolveAttention: (id: Id, body: Resolve) => post(reads.item, `/attention/${seg(id)}/resolve`, body),
    decisions: (id: Id, since?: Millis) => get(reads.decisions, `${ws(id)}/decisions${query({ since })}`),
    spend: (id: Id) => get(reads.spend, `${ws(id)}/spend`),

    chatSessions: (workstream: Id) => get(reads.sessions, `/chat/sessions${query({ workstream })}`),
    newChatSession: (workstream: Id) => post(reads.session, "/chat/sessions", { workstream }),
    chatMessages: (session: Id) => get(reads.chat, `/chat/sessions/${seg(session)}/messages`),
    sendChat: (session: Id, text: string) =>
      post(reads.said, `/chat/sessions/${seg(session)}/messages`, { text }),
    stopChat: (session: Id) => post(reads.done, `/chat/sessions/${seg(session)}/stop`),
    confirmProposal: (id: Id) => post(reads.proposal, `/proposals/${seg(id)}/confirm`),
    dismissProposal: (id: Id) => post(reads.proposal, `/proposals/${seg(id)}/dismiss`),

    tokens: () => get(reads.tokens, "/tokens"),
    newToken: (body: NewToken) => post(reads.newToken, "/tokens", body),
    // The service takes a write only as JSON, so a write with nothing to say still sends "{}".
    revokeToken: (id: Id) => call(reads.done, "DELETE", `/tokens/${seg(id)}`, {}),
    pairStart: () => post(reads.pair, "/pair/start"),
    pairClaim: (code: string, label: string) =>
      call(reads.newToken, "POST", "/pair/claim", { code, label }, true),
    /** What was said, decided and written, by its words. Of the newer calls of the service: search.all. */
    search: (find: string, stop: AbortSignal) => call(reads.hits, "GET", `/v1/search${query({ find: find.slice(0, 200), limit: 20 })}`, undefined, false, stop),
    audit: (q: { before?: number; limit?: number } = {}) => get(reads.audit, `/audit${query(q)}`),
  }
}
