// Which part of "For you" shows. It is small, so that whoever leads there does not load the page for it.

import type { Factory } from "../factory"
import { goPage } from "../rooms"

export const PARTS = ["waits", "answered", "said", "toyou", "alone"] as const
export type Part = (typeof PARTS)[number]
export const PART_KEY = "foryou/part"
export const isPart = (value: unknown): value is Part => PARTS.includes(value as Part)

/** Goes to one part of the page: what you answered, for who just answered on Home. */
export function goForYou(factory: Factory, part: Part = "waits"): void {
  factory.memory.setPick(PART_KEY, part)
  goPage(factory, "foryou")
}
