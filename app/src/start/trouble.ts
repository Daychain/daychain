// What a card about something that could not be read says: what still holds, what we do, and what a person can do.

import { detailsOf, wordsOf, type Problem } from "../calls"

const AGAIN = "We try again by ourselves."

/** `holds` is what is true all the same. */
export function troubleOf(why: Problem, factory: string, holds: string): { works: string; we: string; you: string; details: string } {
  const { what, now } = wordsOf(why, factory)
  const again = now.endsWith(AGAIN)
  return {
    works: holds,
    we: `${what} ${again ? AGAIN : "What went wrong is kept in the details."}`,
    you: again ? "Nothing. Or try it now." : now || "Try it again, or copy the details for who looks after the factory.",
    details: detailsOf(why),
  }
}
