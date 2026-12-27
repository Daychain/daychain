// Somebody wants to say a wish and is somewhere else: a key, the box, an example to press. The field on Home hears it.

import { goPage } from "../rooms"
import { createStore } from "../store"
import { current } from "../ui"

/** `words` stand in the field then, unless somebody wrote something there already. */
export const begun = createStore<{ words: string; at: number } | null>(null)

export function beginWish(words = ""): void {
  goPage(current(), "home")
  begun.set({ words, at: Date.now() })
}
