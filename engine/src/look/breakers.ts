// Models that are left alone for a while because they kept failing.

import type { Millis } from "../contract"
import type { BreakerRow } from "../core/store"
import { closed } from "../route/breaker"

/** `until` is when it is tried again. With `trial`, one attempt tries it out, and others wait for how that ends. */
export type Left = { name: string; says: string; until: Millis; failures: number; trial: boolean }

export const breakers = (rows: BreakerRow[], now: Millis): Left[] => rows.flatMap(row => {
  const found = closed(row, now)
  return found ? [{ name: row.key, says: found.why, until: found.until, failures: row.failures, trial: row.openUntil! <= now }] : []
}).sort((a, b) => a.until - b.until || (a.name < b.name ? -1 : 1))
