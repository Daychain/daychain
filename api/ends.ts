// The two ways in which a call ends without an answer, for everybody who uses a Client.

import type { Problem } from "./contract"
import { errors, type ErrorCode, type Output } from "./operations"

export class CallError extends Error { constructor(readonly problem: Problem) { super(problem.detail) } }
export class NeedsPerson extends Error { constructor(readonly ask: Output<"asks.get">) { super(`A person has to say yes: ${ask.code}`) } }

/** `detail` is a sentence for a person. The rest comes from the table. */
export const problem = (code: ErrorCode, detail: string, o: { at?: string; now?: unknown; retry?: number; request?: string; next?: string } = {}): Problem => ({ type: `urn:daychain:problem:${code}`, title: errors[code].title, status: errors[code].status, detail, code, next: o.next ?? errors[code].next, retry: errors[code].retry ? o.retry ?? 2 : null, ...(o.at ? { at: o.at } : {}), ...(o.now === undefined ? {} : { now: o.now }), request: o.request ?? "" })
