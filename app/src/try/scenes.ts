// The last check as a film: what was tried, how, what was seen and what came of it, one scene for each point. All of it is
// the record of who tried it. Nothing is added, and a point without a picture has a scene without one.

import type { PointNow } from "../goal/points"
import type { Agreed, Seen } from "../goal/words"

export type Scene = {
  /** The point, and which of its pictures: a point with three pictures is three steps. */
  key: string
  point: PointNow
  surface: Agreed["assertions"][number]["surface"]
  /** What the machine prepared before it was tried, when the list says so. */
  given: string | null
  seen: Seen | null
  /** "2 of 3" among the pictures of its point. Null: there is one, or none. */
  part: { at: number; of: number } | null
}

/** What can be looked at as it is. The rest of what was kept is text, and stands with the point. */
const PLAYS: readonly Seen["kind"][] = ["video", "screenshot"]

export function scenesOf(points: readonly PointNow[], list: readonly (Agreed["assertions"][number] & { given?: string | null })[]): Scene[] {
  return points
    .filter(({ verdict }) => verdict)
    .flatMap((point): Scene[] => {
      const line = list.find(({ id }) => id === point.id)!
      const all = point.proof.filter(({ kind }) => PLAYS.includes(kind)).sort((a, b) => a.at - b.at)
      const common = { point, surface: line.surface, given: line.given ?? null }
      return all.length ? all.map((seen, i) => ({ ...common, key: `${point.id}/${seen.id}`, seen, part: all.length > 1 ? { at: i + 1, of: all.length } : null })) : [{ ...common, key: point.id, seen: null, part: null }]
    })
}

/** So long a scene stays: as long as it takes to read it, and to look at the picture. */
export function lengthOf({ point, seen }: Scene): number {
  const words = `${point.title} ${point.verdict?.observed ?? ""}`.trim().split(/\s+/).length
  return Math.min(14_000, 1_500 + words * 260 + (seen ? 1_500 : 0))
}
