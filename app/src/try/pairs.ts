// How a point looked in an earlier check, and how it looks in the last one.

import { pairsFor } from "../change/Look"
import type { PointNow } from "../goal/points"
import type { Check, Seen } from "../goal/words"

export type Pair = { point: PointNow; before: Seen; after: Seen; /** What was seen then, by the record of that check. */ then: string | null }

/** Only points that have both pictures: one alone stands with the other pictures. */
export function oldAndNew(points: readonly PointNow[], seen: readonly Seen[], last: Pick<Check, "started"> | null, checks: readonly Pick<Check, "id" | "verdicts">[]): Pair[] {
  if (!last) return []
  return pairsFor(points, seen, last.started, last.started).flatMap(({ point: id, before, after }): Pair[] => {
    if (!before) return []
    return [{ point: points.find((each) => each.id === id)!, before, after, then: checks.find((each) => each.id === before.run)?.verdicts.find((each) => each.assertion === id)?.observed ?? null }]
  })
}

/** Whether something can be seen that is different. */
export const differs = ({ before, after }: Pair): boolean => before.sha256 !== after.sha256
