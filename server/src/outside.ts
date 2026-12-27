// What left the factory: which address, why, who allowed it, how often, how much, and what was refused. Counted by the hour, never what was sent.
// Whoever lets something out says so here: the doorman of the closed computers, the vault, webhooks, add-ons, the models.

import type { Handlers } from "../../api/contract"
import type { Outside } from "./parts"
import { pageOf } from "./page"
import { needRole } from "./people/operations"
import type { Millis } from "./protocol"
import type { Store } from "./store"

const HOUR = 3_600_000
/** Lines are kept so long. The record of who allowed what stays. */
const KEPT_MS = 400 * 24 * HOUR
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
const count = (value: number | undefined, usual: number) => (Number.isFinite(value) && value! >= 0 ? Math.trunc(value!) : usual)

export function openOutside(store: Store, now: () => Millis = Date.now): Outside & { handlers: Handlers } {
  let cleaned = 0
  return {
    add({ at = now(), project, host, why, allowedBy, calls, bytes, refused }) {
      const hour = Math.floor(at / HOUR) * HOUR, no = count(refused, 0)
      store.sql.run(
        `INSERT INTO outside VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET calls=calls+excluded.calls, bytes=bytes+excluded.bytes, refused=refused+excluded.refused`,
        hour, project ?? "", cut(host.trim().toLowerCase(), 300), cut(why, 500), cut(allowedBy, 200), count(calls, no ? 0 : 1), count(bytes, 0), no,
      )
      if (now() - cleaned > 24 * HOUR) {
        cleaned = now()
        store.sql.run("DELETE FROM outside WHERE hour<?", now() - KEPT_MS)
      }
    },
    handlers: {
      "records.outside": {
        async run(input, at) {
          needRole(at, "owner")
          const from = input.from === undefined ? 0 : Math.floor(input.from / HOUR) * HOUR
          return pageOf(store.sql.all<{ host: string; why: string; allowedBy: string; calls: number; bytes: number; refused: number }>(
            `SELECT host, why, allowed_by allowedBy, sum(calls) calls, sum(bytes) bytes, sum(refused) refused FROM outside WHERE hour>=? AND hour<?
             GROUP BY host, why, allowed_by ORDER BY sum(bytes) DESC, host, why`, from, input.to ?? Number.MAX_SAFE_INTEGER), input)
        },
      },
    },
  }
}
