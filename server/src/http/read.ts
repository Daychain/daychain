// Reads what came in: the name in the Host header, the body, fields and numbers. Everything here may be anything that somebody made up.

import { LIMITS as OURS } from "../../../api/contract"
import { LIMITS } from "../../../shell/connect/contract/client-contract"
import type { Id, Millis } from "../protocol"
import { nameHasUnseen } from "../text"
import { refuse } from "./answers"

/** The largest request body the service reads. */
export const BODY_LIMIT = 256 * 1024
/** The most that can come in one request: a whole project. Each route that takes something else has a limit of its own and reads no further. */
export const MOST_BYTES = Math.max(LIMITS.transferBytes, OURS.fileBytes)
export const NAME_MAX = 60

/** The name in a Host header, lower case and without the port. Null when the header is missing or malformed, or names a port that cannot exist. */
export function hostName(header: string | null): string | null {
  const found = /^(\[[0-9a-f:.]+\]|[0-9a-z._-]+)(?::(\d{1,5}))?$/.exec((header ?? "").trim().toLowerCase())
  return found && (found[2] === undefined || Number(found[2]) <= 65535) ? found[1]! : null
}

/** True when the Origin header names the same host and port as the Host header. */
export function sameHost(origin: string, host: string | null): boolean {
  try {
    return new URL(origin).host === (host ?? "").trim().toLowerCase()
  } catch {
    return false
  }
}

export const isLoopback = (address: string) => address === "::1" || /^(::ffff:)?127\./.test(address)
const HERE = new Set(["localhost", "127.0.0.1", "[::1]"])
/**
 * Whether a request over the port comes from this computer itself. A program that passes requests on from elsewhere, as a proxy or a private network
 * does, also calls from this computer. It uses another name or says for whom it asks, so neither may be there.
 */
export const fromHere = (req: Request, address: string): boolean =>
  isLoopback(address) && HERE.has(hostName(req.headers.get("host")) ?? "") && !["forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip", "via"].some(name => req.headers.has(name))

/** Reads a text field of the body. Refuses when it is missing, empty or too long. */
export function text(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key]
  if (typeof value !== "string" || !value.trim()) return refuse(400, `"${key}" must be a text that is not empty.`)
  if (value.trim().length > max) return refuse(400, `"${key}" is longer than ${max} characters.`)
  return value.trim()
}

/** Reads a name a person or a device chose: a label or a user name. One line of text that can be shown as it is. */
export function name(body: Record<string, unknown>, key: string): string {
  const value = text(body, key, NAME_MAX)
  if (nameHasUnseen(value)) return refuse(400, `"${key}" must be plain text on one line, without control characters.`)
  return value
}

/** Lets one token do something at most `max` times in `window`. Kept in memory: a restart forgets it, which a brake can afford. */
export function brake(max: number, what: string, window: Millis) {
  const calls = new Map<Id, Millis[]>()
  return (token: Id, now: Millis) => {
    const recent = (calls.get(token) ?? []).filter(at => now - at < window)
    calls.set(token, recent)
    if (recent.length >= max) refuse(429, `That is a lot of ${what} in a short time. Wait a few minutes and try again.`, { "retry-after": String(Math.max(1, Math.ceil((recent[0]! + window - now) / 1000))) })
    recent.push(now)
  }
}

/** Reads a whole number from the query. Values above `max` count as `max`. */
export function whole(query: URLSearchParams, key: string, fallback: number, max: number): number {
  const value = query.get(key)
  if (value === null) return fallback
  if (!/^\d{1,15}$/.test(value)) return refuse(400, `"${key}" must be a whole number.`)
  return Math.min(max, Number(value))
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const tooLarge = () => refuse(413, `The request is larger than ${BODY_LIMIT / 1024} KB.`)
  if (Number(req.headers.get("content-length") ?? 0) > BODY_LIMIT) tooLarge()
  // Read piece by piece, because a request need not say how long it is, and files of another size come over the same line.
  const pieces: Uint8Array[] = []
  let bytes = 0
  if (req.body) for await (const piece of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((bytes += piece.length) > BODY_LIMIT) tooLarge()
    pieces.push(piece)
  }
  const raw = Buffer.concat(pieces).toString("utf8")
  if (!raw.trim()) return {}
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return refuse(400, "The request body is not valid JSON.")
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return refuse(400, "The request body must be a JSON object.")
  return body as Record<string, unknown>
}
