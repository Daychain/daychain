// What a person keeps about the box at one factory: what they marked, and what they did there lately with what they filled in.
// The answers of the factory are not kept on the device. They are in memory as long as the window is open.

import type { Factory } from "../factory"
import { onElsewhere, shelf } from "../prefs"
import { createStore, type Store } from "../store"
import { isKnown, type Name } from "./book"
import type { Values } from "./things"

/** "waits": a person has to say yes. "works": it goes on by itself. */
export type Ended = "done" | "waits" | "works" | "no" | "lost"
export type Done = {
  id: string
  name: Name
  at: number
  ended: Ended
  /** What was filled in, to do it once more. */
  input: Values
}
export type Kept = { marked: readonly Name[]; done: readonly Done[] }

const MARKED = "every.marked"
const DONE = "every.done"
/** How many of the last ones are kept. */
export const LAST = 30
const ENDS: readonly string[] = ["done", "waits", "works", "no", "lost"]

const isDone = (value: unknown): value is Omit<Done, "id"> => {
  if (typeof value !== "object" || value === null) return false
  const it = value as Partial<Done>
  return typeof it.name === "string" && isKnown(it.name) && typeof it.at === "number" && typeof it.ended === "string" && ENDS.includes(it.ended) && typeof it.input === "object" && it.input !== null && !Array.isArray(it.input)
}

const stores = new WeakMap<Factory, Store<Kept>>()
function look(factory: Factory): Kept {
  const place = shelf(factory.id)
  const marked = [...place.entries(MARKED, true)].flatMap(([name, value]) => (value === true && isKnown(name) ? [name] : []))
  const done = [...place.entries(DONE, true)].flatMap(([id, value]) => (isDone(value) ? [{ ...value, id }] : [])).sort((a, b) => b.at - a.at)
  return { marked, done: done.slice(0, LAST) }
}
/** What is kept for this factory, the same in every window. */
export function keptOf(factory: Factory): Store<Kept> {
  let store = stores.get(factory)
  if (!store) {
    const made = createStore(look(factory))
    const { prefix } = shelf(factory.id)
    onElsewhere((name) => (name === null || name.startsWith(`${prefix}every.`)) && made.set(look(factory)))
    stores.set(factory, (store = made))
  }
  return store
}

export function mark(factory: Factory, name: Name, on: boolean): void {
  shelf(factory.id).put(MARKED, name, on ? true : null, true)
  keptOf(factory).set(look(factory))
}

let count = 0
/** Keeps that something was done. What was filled in goes along, and a file or a field nobody types does not. */
export function remember(factory: Factory, done: Omit<Done, "id" | "at">, now = Date.now()): string {
  const place = shelf(factory.id)
  const id = `${now.toString(36)}-${(count += 1).toString(36)}`
  place.put(DONE, id, { ...done, at: now }, true)
  const last = new Set(look(factory).done.map((each) => each.id))
  for (const old of place.entries(DONE, true).keys()) if (!last.has(old)) place.put(DONE, old, null, true)
  keptOf(factory).set(look(factory))
  return id
}
/** How something ended that was still on its way. */
export function ended(factory: Factory, id: string, how: Ended): void {
  const place = shelf(factory.id)
  const now = place.entry(DONE, id, true)
  if (!isDone(now)) return
  place.put(DONE, id, { ...now, ended: how }, true)
  keptOf(factory).set(look(factory))
}
export function forget(factory: Factory, id?: string): void {
  const place = shelf(factory.id)
  for (const each of id ? [id] : place.entries(DONE, true).keys()) place.put(DONE, each, null, true)
  for (const each of id ? [id] : answers.keys()) answers.delete(each)
  keptOf(factory).set(look(factory))
}

// ── The answers, for as long as the window is open ───────────────────────────

const answers = new Map<string, unknown>()
export const keepAnswer = (id: string, data: unknown): void => {
  answers.set(id, data)
  for (const old of [...answers.keys()].slice(0, Math.max(0, answers.size - LAST))) answers.delete(old)
}
export const answerOf = (id: string): unknown => answers.get(id)
export const hasAnswer = (id: string): boolean => answers.has(id)

// ── What is half filled in ───────────────────────────────────────────────────

const drafts = new Map<string, Values>()
const draftKey = (factory: Factory, name: Name): string => `${factory.id}/${name}`
/** A form that was left keeps what stood in it until it is done or the window closes. */
export const draftOf = (factory: Factory, name: Name): Values | undefined => drafts.get(draftKey(factory, name))
export const setDraft = (factory: Factory, name: Name, values: Values | null): void => void (values && Object.keys(values).length ? drafts.set(draftKey(factory, name), values) : drafts.delete(draftKey(factory, name)))
