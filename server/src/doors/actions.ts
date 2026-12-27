// One press of a button does something once. The app gives each press a number of its own and sends the same one again when it does not know whether the
// first came through. The answer is kept for a day in control.db, so that this also holds when the service was started again in between.

import { createHash } from "node:crypto"
import type { ActionOutcome } from "../../../shell/connect/contract/client-contract"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import type { Store } from "../store"

export const ACTION = /^[A-Za-z0-9_-]{22}$/
const KEPT_MS = 24 * 3_600_000
/** Fields that let somebody in. They are shown once and are never kept, so a repeat does not have them. */
const ONCE = ["code", "link", "token"]
/** Nothing was done then, and trying again is right. */
const AGAIN = new Set([429, 503])
export type Answered = { status: number; body: unknown }
const LOST = { status: 500, body: { error: "The service stopped while it did this. Look whether it was done before you do it again.", code: "broken" } }

export function openActions(store: Store, now: () => Millis) {
  const { one, run } = store.sql, running = new Map<string, Promise<Answered>>()
  let cleaned = 0
  const get = (device: Id, id: string) => one<{ call: string; status: number | null; answer: string | null }>("SELECT call, status, answer FROM action WHERE device=? AND id=? AND at>?", device, id, now() - KEPT_MS)
  const without = (body: unknown): unknown => (typeof body === "object" && body !== null && !Array.isArray(body) ? Object.fromEntries(Object.entries(body).filter(([field]) => !ONCE.includes(field))) : body)

  return {
    /** `what`: everything that makes it this call and no other. */
    async once(device: Id, id: string, what: string[], work: () => Promise<Answered>): Promise<Answered> {
      const key = `${device} ${id}`, call = createHash("sha256").update(JSON.stringify(what)).digest("base64url"), known = get(device, id)
      if (known) {
        if (known.call !== call) no("wrong", "This action number belongs to something else that was asked for. Use a new one.")
        const now = running.get(key)
        if (now) return now.then(({ status, body }) => ({ status, body: without(body) }))
        return known.status === null ? LOST : { status: known.status, body: JSON.parse(known.answer!) }
      }
      if (now() - cleaned > 3_600_000) {
        cleaned = now()
        run("DELETE FROM action WHERE at<=?", now() - KEPT_MS)
      }
      run("INSERT INTO action VALUES(?,?,?,?,NULL,NULL) ON CONFLICT DO UPDATE SET call=excluded.call, at=excluded.at, status=NULL, answer=NULL", device, id, call, now())
      const mine = work()
      running.set(key, mine)
      try {
        const answer = await mine
        if (AGAIN.has(answer.status)) run("DELETE FROM action WHERE device=? AND id=?", device, id)
        else run("UPDATE action SET status=?, answer=? WHERE device=? AND id=?", answer.status, JSON.stringify(without(answer.body) ?? null), device, id)
        return answer
      } finally {
        running.delete(key)
      }
    },
    outcome(device: Id, id: string): ActionOutcome {
      const known = get(device, id)
      if (!known) return { known: false }
      if (known.status !== null) return { known: true, done: true, status: known.status, answer: JSON.parse(known.answer!) }
      return running.has(`${device} ${id}`) ? { known: true, done: false } : { known: true, done: true, status: LOST.status, answer: LOST.body }
    },
  }
}
export type Actions = ReturnType<typeof openActions>
