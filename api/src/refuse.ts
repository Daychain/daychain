// How something ends that is not done. Handlers throw `Refused`; the dispatcher makes the Problem of it. Everything else that is thrown is a
// fault of ours: the caller hears "broken" and a number, and only the log has the reason.

import type { Problem, Refusal } from "../contract"
import { problem } from "../ends"
import { errors, type ErrorCode } from "../operations"

type More = { at?: string; now?: unknown; retry?: number; next?: string }
export class Refused extends Error implements Refusal {
  readonly at?: string
  readonly now?: unknown
  readonly retry?: number
  readonly next?: string
  constructor(readonly code: ErrorCode, detail: string, more: More = {}) { super(detail); Object.assign(this, more) }
}
/** Somebody has to look before it is done again: nobody knows whether it was carried out. */
export class Unsure extends Refused {}

export const refuse = (code: ErrorCode, detail: string, more: More = {}): never => { throw new Refused(code, detail, more) }
/** Also those of the service's own parts, which have a class of their own. A mistake of the system has a code as well, but none of ours. */
export const isRefusal = (error: unknown): error is Refusal => error instanceof Error && typeof (error as { code?: unknown }).code === "string" && Object.hasOwn(errors, (error as unknown as { code: string }).code)
/** The one fault that is not ours and that the person can do something about. */
const isFull = (error: unknown): boolean => /^(SQLITE_FULL|ENOSPC|EDQUOT)$/.test(String((error as { code?: unknown } | null)?.code))
/** What is said of something that broke. The reason itself stands only in the log. */
export const brokenBy = (error: unknown, request: string): Problem => isFull(error)
  ? problem("broken", "The disk of the factory's computer is full, so nothing can be written down.", { request, next: "Make room on that disk. Then look whether this was done, and do it again if it was not." })
  : problem("broken", `A fault in Daychain. Its number is ${request}, and the log of the factory has the reason.`, { request })
export const problemOf = (error: Refusal, request: string): Problem => problem(error.code, error.message, { at: error.at, now: error.now, retry: error.retry, next: error.next, request })
