// The line to one factory: a call by its name becomes a request, and what comes back becomes one of a few answers. It also
// knows whether the factory answers at all. Nothing is kept here and nothing is asked twice: read.ts and change.ts do that.

import type { Input as In, Output as Out } from "../../../api/operations"
import type { Fetcher } from "../api"
import { createStore } from "../store"
import { TABLE } from "./table"

type Table = typeof TABLE
/** Every operation that can be asked for. One that is not built yet is no name here, so a screen that uses it does not compile. */
export type Name = keyof Table
type Going<Way extends string> = { [N in Name]: Table[N] extends `${Way} ${string}` ? N : never }[Name]
export type ReadName = Going<"get" | "ask">
export type ChangeName = Going<"once" | "safe">
export type FileName = Going<"file">
export type Input<N extends Name> = In<N>
export type Output<N extends Name> = Out<N>
export type Ask = Output<"asks.get">
export type Job = Output<"jobs.get">

/** Why something was not done. The codes are those of api/operations/errors.ts and the few in `OURS`. For a person: words.ts. */
export type Problem = {
  code: string
  title: string
  detail: string
  next: string
  /** Seconds after which the same call can help. Null: it will not. */
  retry: number | null
  /** The field that is wrong. */
  at?: string
  /** The thing as it is now. */
  now?: unknown
  /** It is the answer to a change. What was not done is not tried again by itself, and the words say that. */
  change?: true
  /** The number to give when somebody has to look into it. */
  request: string
}

export type Answer<T = unknown> =
  | { got: "data"; data: T; version: string | null; mark: string | null }
  /** Nothing changed since the version that was sent along. */
  | { got: "same"; mark: string | null }
  | { got: "ask"; ask: Ask }
  | { got: "job"; job: Job }
  | { got: "problem"; problem: Problem }
  /** The factory gave no answer, or it did not arrive whole. Whether something was done is not known. */
  | { got: "silence" }

export type Status = {
  /** "unknown" until the first answer. */
  is: "unknown" | "here" | "away"
  /** When something was last heard of it. What is on screen is from then. */
  heard: number
}

export type Options = {
  key?: string
  /** The version that was seen, for operations that are refused when it is another one now. */
  if?: string | null
  /** The version that is here already: when it is still the same, the answer is "same". */
  not?: string | null
  stop?: AbortSignal
}

export type Line = ReturnType<typeof createLine>

const PREFIX = "/api/v1"
/** A read that has no answer by then has failed. Whoever stops waiting for a change does not know whether it was done, so that waits longer. */
const READ_MS = 20_000
const CHANGE_MS = 35_000

/** How an operation is asked for: see table.ts. */
export function wayOf(name: Name): { way: string; path: string; role: "viewer" | "member" | "owner" } {
  const [way = "", path = "", role] = TABLE[name].split(" ")
  const reads = way !== "once" && way !== "safe" && way !== "send"
  return { way, path: path.replace("~", "/projects/{project}"), role: (role as "owner" | undefined) ?? (reads ? "viewer" : "member") }
}
export const isName = (name: string): name is Name => Object.hasOwn(TABLE, name)

export const problem = (code: string, title: string, detail = "", over: Partial<Problem> = {}): Problem => ({ code, title, detail, next: "", retry: null, request: "", ...over })

/** The address and the body. Fields that the address names go there, the others into the query or the body. */
export function requestOf(name: Name, input: Record<string, unknown>): { path: string; body: string | undefined } | Problem {
  const { way, path } = wayOf(name)
  const rest = { ...input }
  let wrong: Problem | null = null
  const address = path.replace(/\{(\w+)\}/g, (_, field: string) => {
    const value = String(input[field] ?? "")
    delete rest[field]
    // "." and ".." would be taken out of the address on the way, and something else would be asked for.
    if (!value || value === "." || value === "..") wrong ??= problem("wrong", "Something in the call is wrong", `"${field}" is ${value ? "not possible" : "missing"}.`, { at: field })
    return encodeURIComponent(value)
  })
  if (wrong) return wrong
  if (way !== "get" && way !== "file" && way !== "live") return { path: PREFIX + address, body: JSON.stringify(rest) }
  const query = new URLSearchParams()
  // A list is the same name several times.
  for (const [field, value] of Object.entries(rest)) if (value !== undefined) for (const one of [value].flat()) query.append(field, String(one))
  const asked = query.toString()
  return { path: `${PREFIX}${address}${asked ? `?${asked}` : ""}`, body: undefined }
}

const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const words = (value: unknown, most = 4_000): string => (typeof value === "string" ? value.slice(0, most) : "")

/** What a refusal says. Null: this did not come from a factory, but from something in between that could not reach it. */
export function problemOf(status: number, body: unknown): Problem | null {
  if (isThing(body) && typeof body.code === "string" && typeof body.detail === "string") {
    return {
      code: body.code, title: words(body.title), detail: words(body.detail), next: words(body.next), request: words(body.request, 200),
      retry: typeof body.retry === "number" ? body.retry : null, ...(typeof body.at === "string" ? { at: body.at } : {}), ...(body.now === undefined ? {} : { now: body.now }),
    }
  }
  if (status >= 500) return null
  if (status === 401) return problem("signed-out", "Not signed in", "The factory does not know this sign-in.")
  if (status === 429) return problem("slow-down", "Too many calls", "", { retry: 2 })
  return problem("protocol", "It does not know this", `It answered with ${status} and no reason.`)
}

export const isAsk = (body: unknown): body is Ask => isThing(body) && typeof body.code === "string" && typeof body.id === "string" && Array.isArray(body.does)
/** Nobody has to say anything to it any more, and what was agreed to is done. */
export const isOver = ({ state, carried }: Ask): boolean => state !== "open" && carried !== "running"
export const isJob = (body: unknown): body is Job => isThing(body) && typeof body.id === "string" && typeof body.operation === "string"

export function createLine(door: Fetcher, token: () => string | null, now: () => number = Date.now) {
  let heard = 0
  const status = createStore<Status>({ is: "unknown", heard: 0 })
  const here = (): void => {
    heard = now()
    if (status.get().is !== "here") status.set({ is: "here", heard })
  }
  const away = (): void => {
    if (status.get().is !== "away") status.set({ is: "away", heard })
  }

  /** Nothing is known of it for whoever signs in next. */
  const forget = (): void => {
    heard = 0
    status.set({ is: "unknown", heard: 0 })
  }

  function headers(accept: string): Record<string, string> {
    const held = token()
    return { Accept: accept, ...(held ? { Authorization: `Bearer ${held}` } : {}) }
  }

  async function ask(name: Name, input: Record<string, unknown>, o: Options = {}): Promise<Answer> {
    const request = requestOf(name, input)
    if ("code" in request) return { got: "problem", problem: request }
    const { way } = wayOf(name)
    const reads = way === "get" || way === "ask"
    const late = AbortSignal.timeout(reads ? READ_MS : CHANGE_MS)
    let response: Response, body: unknown
    try {
      response = await door(request.path, {
        method: way === "get" ? "GET" : "POST",
        headers: {
          ...headers("application/json"),
          ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(o.key ? { "Idempotency-Key": o.key } : {}),
          ...(o.if ? { "If-Match": `"${o.if}"` } : {}),
          ...(o.not ? { "If-None-Match": `"${o.not}"` } : {}),
        },
        body: request.body,
        cache: "no-store",
        signal: o.stop ? AbortSignal.any([o.stop, late]) : late,
      })
      const mark = response.headers.get("Daychain-Mark")
      if (response.status === 304) {
        here()
        return { got: "same", mark }
      }
      const text = await response.text()
      try {
        body = JSON.parse(text)
      } catch {
        // Half an answer, or a page of something in between. A change may well have been done.
        if (response.ok) return { got: "silence" }
      }
      if (!response.ok) {
        const why = problemOf(response.status, body)
        if (!why) return { got: "silence" }
        here()
        return { got: "problem", problem: why }
      }
      here()
      if (response.status === 202 && isAsk(body)) return { got: "ask", ask: body }
      if (response.status === 202 && isJob(body)) return { got: "job", job: body }
      return { got: "data", data: body, version: response.headers.get("ETag")?.replace(/^(?:W\/)?"(.*)"$/, "$1") ?? null, mark }
    } catch {
      return { got: "silence" }
    }
  }

  /** The events of the factory, as they come. `after` is the place to go on from. */
  function events(after: string | null, stop: AbortSignal): Promise<Response> {
    return door(`${PREFIX}/events`, { headers: { ...headers("text/event-stream"), ...(after ? { "Last-Event-ID": after } : {}) }, cache: "no-store", signal: stop })
  }

  /** A file, for example a picture that shows something. */
  async function file(name: FileName, input: Record<string, unknown>, stop?: AbortSignal): Promise<{ got: "file"; file: Blob } | Extract<Answer, { got: "problem" | "silence" }>> {
    const request = requestOf(name, input)
    if ("code" in request) return { got: "problem", problem: request }
    try {
      const response = await door(request.path, { headers: headers("*/*"), signal: stop ?? null })
      if (response.ok) {
        const file = await response.blob()
        here()
        return { got: "file", file }
      }
      const why = problemOf(response.status, await response.json().catch(() => null))
      return why ? { got: "problem", problem: why } : { got: "silence" }
    } catch {
      return { got: "silence" }
    }
  }

  /** Brings a file there, to be named in a later call. A part of a file is no use to anybody, so a lost answer is a no. */
  async function bring(input: Input<"files.send">, file: Blob, stop?: AbortSignal): Promise<Answer<Output<"files.send">>> {
    const query = new URLSearchParams(Object.entries(input).map(([field, value]) => [field, String(value)]))
    const key = crypto.getRandomValues(new Uint32Array(4)).join("-")
    try {
      const response = await door(`${PREFIX}/files?${query}`, { method: "POST", headers: { ...headers("application/json"), "Content-Type": "application/octet-stream", "Idempotency-Key": key }, body: file, signal: stop ?? null })
      const body: unknown = await response.json().catch(() => null)
      if (response.ok && body) {
        here()
        return { got: "data", data: body as Output<"files.send">, version: null, mark: null }
      }
      const why = response.ok ? null : problemOf(response.status, body)
      return why ? { got: "problem", problem: why } : { got: "silence" }
    } catch {
      return { got: "silence" }
    }
  }

  return { signedIn: () => token() !== null, status, here, away, forget, ask, events, file, bring, lost: () => door.lost?.() }
}
