// Which window of these pages is open. The menu, the box and other pages open them as well.

import { createStore } from "../store"

/** The connection whose sheet is open, by its id. */
export const connection = createStore<string | null>(null)

/** What somebody looks at before it is added. `plugin`: it is here already, and there is something newer. */
export type Looking = { what: "service" | "plugin"; at: string; title?: string; plugin?: string }
export const looking = createStore<Looking | null>(null)

/** The words to look for with. `at` says that it was asked again: then the page goes to that part. */
export const finding = createStore<{ words: string; at: number } | null>(null)
export const find = (words = ""): void => finding.set({ words, at: Date.now() })

/** The key whose sheet is open, by its name. */
export const secret = createStore<string | null>(null)

/** What is known about a key that somebody is going to put in. The value is never among it: this page has no place for it. */
export type Wanted = { name: string; about: string; hosts: readonly string[]; kind: "key" | "password" | "client" }
/** `fixed`: something needs exactly this one, so its name cannot be another. */
export type Putting = Wanted & { do: "add" | "replace"; fixed?: boolean }
export const putting = createStore<Putting | null>(null)
export const NEW_KEY: Putting = { do: "add", name: "", about: "", hosts: [], kind: "key" }

/** An automation that somebody writes. `id`: one that is there already. */
export type Draft = { id: string | null; version: string | null; name: string; what: string; starts: "time" | "event"; cron: string; event: string | null; usdPerRun: string; runsPerDay: string; /** What was said in one sentence, and is shown back. */ said?: string; /** Called once it is there. */ done?: () => void }
export const making = createStore<Draft | null>(null)
export const automation = createStore<string | null>(null)

/** A door for reports from outside, and an address that is told what happens here. */
export const door = createStore<"in" | "out" | null>(null)
