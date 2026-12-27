// Models that keep failing, as the tries of a project show it. An engine leaves such a model alone for a while and says so at /breakers. One that has no
// such address yet is read by its tries.

import type { Left } from "../../../engine/src/look/breakers"
import type { Attempt, Millis } from "../protocol"

export type Try = Pick<Attempt, "model" | "harness" | "outcome" | "reason" | "detail" | "ended">

/** An engine waits half an hour at most before it tries such a model again. After this time nobody asks it any more. */
const OVER_MS = 60 * 60_000, IN_A_ROW = 2

/** A fault of the computer or of the engine itself says nothing about a model. */
const ofModel = (one: Try): boolean => why(one).startsWith(`${one.model}: `)
/** What came of a try is its reason, and what kept it from its work is its detail. */
const why = ({ reason, detail }: Try): string => detail || reason
/** `tries`: the newest first. */
export function failing(tries: readonly Try[], now: Millis): Left[] {
  const all = new Map<string, Try[]>()
  for (const one of tries) if (one.outcome !== "running" && (one.outcome !== "infra" || ofModel(one))) { const name = `${one.harness.replace(", ", "@")}/${one.model}`; all.set(name, [...(all.get(name) ?? []), one]) }
  return [...all].flatMap(([name, own]) => {
    const good = own.findIndex(({ outcome }) => outcome !== "infra"), failures = good < 0 ? own.length : good, last = own[0]!
    return failures < IN_A_ROW || last.ended === null || now - last.ended > OVER_MS ? [] : [{ name, says: why(last).slice(last.model.length + 2), until: last.ended, failures, trial: false }]
  })
}
