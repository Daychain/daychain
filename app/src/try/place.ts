// A place that somebody pointed at: in the running product, or in a picture of it. The product is a stranger, so nobody can
// ask it what stands there. What is known is the place in its window, and that is what is said.

import type { PointNow } from "../goal/points"
import type { Seen } from "../goal/words"

export type Size = "phone" | "tablet" | "computer"
/** From 0 to 1, from the left and from the top. */
export type Spot = { x: number; y: number }
export type Place = Spot & ({ on: "product"; size: Size; wide: number; high: number } | { on: "picture"; picture: string; run: string; sha256: string; at: number; title: string; n: number | null })

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
export function isPlace(value: unknown): value is Place {
  const place = value as Place | null
  if (!place || !isNumber(place.x) || !isNumber(place.y)) return false
  return place.on === "product" ? ["phone", "tablet", "computer"].includes(place.size) : place.on === "picture" && typeof place.picture === "string" && typeof place.sha256 === "string" && typeof place.run === "string" && typeof place.title === "string"
}

const percent = (part: number): string => `${Math.round(part * 100)}%`
/** "40% from the left and 62% from the top" */
export const spotSaid = ({ x, y }: Spot): string => `${percent(x)} from the left and ${percent(y)} from the top`
export const SIZE_NAMES: Record<Size, string> = { phone: "Phone", tablet: "Tablet", computer: "Computer" }

/** Where it is, for who gets the note. */
export function placeSaid(place: Place, when: (at: number) => string): string {
  if (place.on === "product") return `In the running product, in the size of a ${place.size} (${Math.round(place.wide)} by ${Math.round(place.high)}), ${spotSaid(place)} of the window.`
  return `In the picture of ${place.n === null ? "" : `point ${place.n}, `}“${place.title}” from ${when(place.at)}, ${spotSaid(place)}.`
}

export type Shown = { seen: Seen; point: PointNow | null; title: string }

/** The pictures of the last check, each once. What does not hold comes first: that is what somebody wants to look at. */
export function picturesOf(points: readonly PointNow[]): Shown[] {
  const all = points.flatMap((point) => point.proof.filter(({ kind }) => kind === "screenshot").map((seen) => ({ seen, point, title: point.title })))
  const once = all.filter(({ seen }, i) => all.findIndex((each) => each.seen.sha256 === seen.sha256) === i)
  return [...once.filter(({ point }) => point.state !== "done"), ...once.filter(({ point }) => point.state === "done")]
}
