// The one way in which the service says no: a code for programs, a sentence for the person, and the status that fits.
// The codes are those of api/operations/errors.ts, so that every way in says the same for the same reason. api/ passes them on as they are.

import { type ErrorCode, errors } from "../../api/operations/errors"
import type { ErrorCode as DoorCode } from "../../shell/connect/contract/client-contract"

export type { ErrorCode }
export type NoMore = { /** The field that is wrong. */ at?: string; /** The thing as it is now. */ now?: unknown; /** Seconds until it is worth asking again. */ retry?: number; /** What to do now, where the sentence of the code does not lead there. Empty: the answer is final. */ next?: string; /** The request that waits for the person's yes. The app opens its window for it, and after the yes the thing is done. */ ask?: { id: string; code: string } }

export class No extends Error {
  readonly status: number
  readonly at?: string
  readonly now?: unknown
  readonly retry?: number
  readonly next?: string
  readonly ask?: { id: string; code: string }
  constructor(readonly code: ErrorCode, message: string, more: NoMore = {}) {
    super(message)
    this.status = errors[code].status
    if (more.at !== undefined) this.at = more.at
    if (more.now !== undefined) this.now = more.now
    if (more.retry !== undefined) this.retry = more.retry
    if (more.next !== undefined) this.next = more.next
    if (more.ask !== undefined) this.ask = more.ask
  }
}

export const no = (code: ErrorCode, message: string, more?: NoMore): never => {
  throw new No(code, message, more)
}

/** The client contract knows fewer codes. What it does not know becomes the one that lets an app do the right thing: show the sentence and offer nothing. */
const AT_THE_DOOR: Partial<Record<ErrorCode, DoorCode>> = {
  "not-allowed": "role", "person-only": "role", "only-here": "role", limit: "slow-down", gone: "settled", running: "slow-down", "not-now": "wrong", "key-needed": "wrong", "key-used": "wrong",
  "if-needed": "wrong", "not-built": "not-found", refused: "wrong", "outside-silent": "broken",
}
const KNOWN = new Set<string>(["signed-out", "role", "not-found", "changed", "settled", "wrong", "too-large", "slow-down", "on-hold", "engine-silent", "protocol", "broken"])
export const doorCode = (code: ErrorCode): DoorCode => (KNOWN.has(code) ? (code as DoorCode) : (AT_THE_DOOR[code] ?? "broken"))

/** The code that an error of another part carries, as every operation of api/ throws it. Null: it is no refusal. */
export const codeIn = (error: unknown): ErrorCode | null => { const code = error instanceof Error ? (error as { code?: unknown }).code : null; return typeof code === "string" && Object.hasOwn(errors, code) ? (code as ErrorCode) : null }
export const statusOf = (code: ErrorCode): number => errors[code].status

/** The code that fits a status, for what refuses with a status only: the routes from before and the Orchestrator's chat. */
export const codeOf = (status: number): ErrorCode =>
  status === 401 ? "signed-out" : status === 403 ? "role" : status === 404 || status === 405 ? "not-found" : status === 409 ? "settled" : status === 413 ? "too-large" : status === 429 ? "slow-down" : status === 502 || status === 503 ? "engine-silent" : status >= 500 ? "broken" : "wrong"
