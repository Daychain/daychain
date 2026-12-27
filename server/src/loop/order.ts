// Which improvement comes before which, and the reason in words. Fixed arithmetic over what is stored and the time: the same list at the same moment is
// always in the same order, also after a restart. No model is asked.

import type { Millis } from "../protocol"
import { DAY, POINTS } from "./numbers"
import type { Sum } from "./store"
import type { Order } from "./types"
import { BAD, count, listed, times, upper } from "./words"

/** Stands in the parts, where it is worth what is assumed until somebody says it. */
const UNJUDGED = "nobody has said yet how bad it is"
const NOBODY = "Nobody has said yet how bad it is."
const SAME = "Nothing sets it apart from the others here, so the older ones go first."
const doublings = (n: number): number => (n > 0 ? POINTS.doubling * Math.log2(n) : 0)

export function pointsOf(s: Sum, now: Millis): Order["parts"] {
  const all = s.inside + s.outside, inside = doublings(s.inside - s.lent), fresh = s.kind === "fault" ? Math.max(0, 1 - (now - s.fresh) / POINTS.freshFor) : 0, waited = Math.max(0, now - s.first)
  // Strangers and programs can say anything as often as they like. So it moves something a little, and never more than that.
  const often = Math.min(POINTS.often, inside + Math.min(POINTS.oftenOutside, doublings(all) - inside)), waiting = s.kind === "wish" ? Math.min(1, waited / POINTS.waitingFor) : 0
  return [
    { points: POINTS.severity * s.severity, says: s.judged ? BAD[s.severity] : UNJUDGED },
    { points: Math.round(often), says: `seen ${times(all)}` },
    { points: s.kind === "fault" ? POINTS.broken : 0, says: "something is broken" },
    { points: s.member ? POINTS.member : s.outsider ? POINTS.outsider : 0, says: s.member ? "somebody here asked for it" : "somebody outside asked for it" },
    { points: s.cameBack ? POINTS.cameBack : 0, says: `it came back ${times(s.cameBack)}` },
    { points: s.own ? POINTS.own : 0, says: "the factory saw it itself" },
    { points: Math.round(POINTS.fresh * Math.min(1, fresh)), says: "it was seen in the last two weeks" },
    { points: Math.round(POINTS.waiting * waiting), says: `it has waited for ${waited < 2 * DAY ? "a day" : waited < 14 * DAY ? count(Math.floor(waited / DAY), "day") : count(Math.floor(waited / (7 * DAY)), "week")}` },
  ].filter(part => part.points > 0)
}

/** Without its place, which only the whole list knows. `common`: what is as true of every other one, and so is no reason for a place. */
export function orderOf(s: Sum, now: Millis, common: readonly string[] = []): Order {
  const parts = pointsOf(s, now), seen = `Seen ${times(Math.max(1, s.inside + s.outside))}`, rest = parts.map(part => part.says).filter(one => one !== UNJUDGED && !one.startsWith("seen ") && !one.startsWith("it came back") && !common.includes(one))
  return {
    place: 0, points: parts.reduce((sum, part) => sum + part.points, 0), pinned: s.pin !== null, parts,
    // How often always stands there, also when once is worth no points. That nobody has judged it stands there too, because somebody can change that.
    why: [...(s.pin === null ? [] : [`${s.pinBy} put it first.`]), s.cameBack ? `${seen}, and it came back ${times(s.cameBack)}.` : `${seen}.`, ...(rest.length ? [`${upper(listed(rest))}.`] : []), ...(s.judged ? [] : [NOBODY])].join(" "),
  }
}
/** One group in its order, each with what sets it apart from the others and without what they all have. */
export function plainer<T extends Placed>(group: T[], now: Millis): T[] {
  if (group.length < 2) return group
  const says = group.map(({ order }) => new Set(order.parts.map(part => part.says))), common = [...says[0]!].filter(one => says.every(all => all.has(one)))
  const alone = (at: number): boolean => group[at]!.sum.pin === null && !group[at]!.sum.cameBack && group[at]!.order.parts.every(part => common.includes(part.says))
  return group.map((one, at) => {
    const order = orderOf(one.sum, now, common)
    return { ...one, order: alone(at) ? { ...order, why: `${order.why} ${SAME}` } : order }
  })
}

export type Placed = { number: number; sum: Sum; order: Order }
/** What a person put first, the last one on top. Then points; between equal ones the one that waited longer. */
export const before = (a: Placed, b: Placed): number =>
  (b.sum.pin ?? -1) - (a.sum.pin ?? -1) || b.order.points - a.order.points || a.sum.first - b.sum.first || a.number - b.number
