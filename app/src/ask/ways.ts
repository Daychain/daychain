import type { Factory } from "../factory"

type At = { factory: Factory; project: string; goal: string }

/** Where a question leads. Whoever shows it knows how: a way that is not given is not drawn. */
export type Ways = {
  /** Opens the goal. */
  goal?: (at: At) => void
  /** Opens what was made for a task. For a question that asks whether it may become a part of the product. */
  change?: (at: { factory: Factory; project: string; task: string }) => void
  /** Opens the talk of the goal, with these words in the field. Nothing is sent by it. */
  talk?: (at: At, words: string) => void
}
