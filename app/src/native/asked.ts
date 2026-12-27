// The calls from before `calls/` that need a yes: a new sign-in, signing a device out, pairing a phone, confirming what the foreman proposes, going on,
// an answer in the Inbox. The factory refuses them and names the request that waits. This shows it like every other one, in the one window for a yes,
// and hands on what came of it. So whoever pressed the button finds the thing done and never sends it again.

import type { Result } from "../api"
import { callsOf, wordsOf } from "../calls"
import type { Factory } from "../factory"

/** `read` makes the answer of the old call out of what the request gave. Null: it cannot be told from that. */
export async function afterYes<T>(factory: Factory, first: Result<T>, read: (result: Record<string, unknown>) => T | null | Promise<T | null>): Promise<Result<T>> {
  if (first.ok || !first.ask) return first
  const end = await callsOf(factory).adopt(first.ask)
  if (!end) return first
  if (end.got === "data") {
    const data = await read(end.data && typeof end.data === "object" ? (end.data as Record<string, unknown>) : {})
    return data === null ? { ok: false, status: 0, error: "It is done. What is shown only once, such as a code, stands where you said yes." } : { ok: true, data }
  }
  if (end.got === "job") return { ok: false, status: 0, error: "It is being done now." }
  const said = wordsOf(end.why, factory.seat.get().name)
  return { ok: false, status: 409, error: `${said.what} ${said.now}`.trim() }
}
