// Which window of the two pages is open. The menu, the search and other pages open them as well.

import { createStore } from "../store"

/** `person`: somebody new. `phone` and `computer`: one more device of your own. */
export type Asking = "person" | "phone" | "computer"
export const inviting = createStore<Asking | null>(null)

/** The program that somebody wants to connect. The page goes to that part when it changes, and `at` says that it was asked again. */
export const connecting = createStore<{ id: string; at: number } | null>(null)
export const connect = (id: string): void => connecting.set({ id, at: Date.now() })

/** The person and the outside agent whose view is open. */
export const person = createStore<string | null>(null)
export const guest = createStore<string | null>(null)
