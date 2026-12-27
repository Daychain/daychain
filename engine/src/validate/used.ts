// What a run used, as far as the program said it. What nobody said stays
// unknown, because a zero would look like free.

import type { Billing } from "../contract.ts"
import type { Usage } from "./tester.ts"

export type Used = {
  billing: Billing
  /** Sessions with the model, and how many of them never said what they cost. */
  sessions: number
  unpriced: number
  /** Tokens, as far as they were reported. */
  fresh: number
  cached: number
  output: number
  /** Dollars, as far as they were reported. On a subscription nobody is charged them: it is what the same work costs by the price list. */
  usd: number
}

export function createMeter(billing: Billing) {
  const used: Used = { billing, sessions: 0, unpriced: 0, fresh: 0, cached: 0, output: 0, usd: 0 }
  return {
    used,
    /** Counts one session. The returned function hears everything it uses. */
    session(): (usage: Usage) => void {
      let priced = false
      used.sessions++
      used.unpriced++
      return ({ fresh, cached, output, cost }) => {
        used.fresh += fresh
        used.cached += cached
        used.output += output
        used.usd += cost
        if (priced || cost === 0) return
        priced = true
        used.unpriced--
      }
    },
  }
}

/** Null when no session said what it cost. Without any session it is really nothing. */
export const knownCost = ({ usd, sessions, unpriced }: Used): number | null => (sessions > 0 && unpriced === sessions ? null : usd)

/** Cheap models cost less than a rounded number shows. */
const dollars = (usd: number) => `$${usd.toFixed(usd >= 0.01 ? 3 : 6)}`

/** For people. It never shows an unknown price as nothing. */
export function costLine(used: Used): string {
  const { billing, sessions, unpriced, fresh, cached, output } = used
  if (sessions === 0) return "no model was asked"
  const cost = knownCost(used)
  const tokens = fresh + cached + output
  const parts = [
    cost === null ? "cost not reported" : `${unpriced > 0 ? "at least " : ""}${dollars(cost)}${billing === "subscription" ? " by the price list" : ""}`,
    cost !== null && unpriced > 0 ? `${unpriced} of ${sessions} sessions did not say what they cost` : "",
    tokens === 0 ? "tokens not reported" : `${tokens.toLocaleString("en")} tokens`,
  ]
  return `${billing === "subscription" ? "on a subscription, " : ""}${parts.filter((part) => part !== "").join(", ")}`
}
