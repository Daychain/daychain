// What a view remembers while it is not drawn, and over a restart: how far it was scrolled, what was typed and not
// sent, what was folded, filtered or picked. Each factory has its own, so two with the same ids never meet. Every draft,
// place and pick is kept by itself, so two windows never write over each other's.

import { saver, type Shelf } from "./prefs"
import { createStore, own } from "./store"

/** Where a reader is: how far down, and the time of the first row they see, which still says it when rows were added. */
export type Place = { top: number; at?: number; off?: number }

/** The parts of a long list: the first item of each, and the height of those that are far from the reader. */
export type Cuts = { starts: readonly string[]; far: ReadonlyMap<string, number> }

export type Memory = ReturnType<typeof createMemory>

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

const PLACES_MAX = 300
const PICKS_MAX = 600
const DRAFT_MAX = 200_000

/** Text of the same draft is in every window. How far a list is scrolled and what is folded belongs to one. */
const SHARED = true

export function createMemory(shelf: Shelf) {
  type Kept = Place & { used: number }
  const isPlace = (value: unknown): value is Kept => isObject(value) && typeof value.top === "number"
  const places = new Map([...shelf.entries("place")].filter((each): each is [string, Kept] => isPlace(each[1])))
  const readDrafts = () => Object.fromEntries([...shelf.entries("draft", SHARED)].filter((each): each is [string, string] => typeof each[1] === "string" && each[1] !== ""))
  const drafts = createStore<Record<string, string>>(readDrafts())
  const picks = createStore<Record<string, unknown>>(Object.fromEntries([...shelf.entries("pick")].map(([key, value]) => [key, isObject(value) ? value.is : null])))
  /** Per list: the time from which it is drawn. It only means something over the same rows, so a restart forgets it. */
  const tails = new Map<string, number>()
  /** How each long list was cut in parts, and how high the parts are that were not drawn. */
  const parts = new Map<string, Cuts>()

  /** Writes the entries that changed since the last time, and only those. */
  const keeper = (put: (key: string) => void, wait?: number) => {
    const changed = new Set<string>()
    const save = saver(() => {
      for (const key of changed) put(key)
      changed.clear()
    }, wait)
    return { soon: (key: string) => (changed.add(key), save.soon()), now: save.now, waits: (key: string) => changed.has(key), drop: () => (save.drop(), changed.clear()) }
  }
  const keepPlaces = keeper((key) => shelf.put("place", key, places.get(key) ?? null), 400)
  const keepDrafts = keeper((key) => shelf.put("draft", key, own(drafts.get(), key) ?? null, SHARED))
  const keepPicks = keeper((key) => shelf.put("pick", key, Object.hasOwn(picks.get(), key) ? { is: picks.get()[key], used: Date.now() } : null))

  /** The oldest go when there are too many. */
  const thin = (kind: string, most: number) => {
    const all = [...shelf.entries(kind)]
    if (all.length <= most) return
    const used = (value: unknown) => (isObject(value) && typeof value.used === "number" ? value.used : 0)
    for (const [key] of all.sort((a, b) => used(b[1]) - used(a[1])).slice(most)) shelf.put(kind, key, null)
  }
  thin("place", PLACES_MAX)
  thin("pick", PICKS_MAX)

  return {
    tails,
    parts,
    drafts,
    picks,
    place: (key: string): Place | undefined => places.get(key),
    setPlace(key: string, place: Place | null) {
      if (place) places.set(key, { ...place, used: Date.now() })
      else places.delete(key)
      keepPlaces.soon(key)
    },
    setDraft(key: string, text: string) {
      if ((own(drafts.get(), key) ?? "") === text) return
      drafts.set((all) => {
        const { [key]: _old, ...rest } = all
        return text ? { ...rest, [key]: text.slice(0, DRAFT_MAX) } : rest
      })
      keepDrafts.soon(key)
    },
    setPick(key: string, value: unknown) {
      if (Object.hasOwn(picks.get(), key) && Object.is(picks.get()[key], value)) return
      picks.set((all) => ({ ...all, [key]: value }))
      keepPicks.soon(key)
    },
    /** Another window wrote a draft, or can have. What was typed here and is not written yet stays. */
    heard(name: string | null) {
      const start = `${shelf.prefix}draft:`
      if (name !== null && !name.startsWith(start)) return
      drafts.set((all) => {
        const kept = readDrafts()
        const next: Record<string, string> = {}
        for (const key of new Set([...Object.keys(all), ...Object.keys(kept)])) {
          const text = keepDrafts.waits(key) ? own(all, key) : own(kept, key)
          if (text) next[key] = text
        }
        const names = Object.keys(next)
        return names.length === Object.keys(all).length && names.every((key) => own(all, key) === next[key]) ? all : next
      })
    },
    /** Writes what waits to be written. */
    flush() {
      keepPlaces.now()
      keepDrafts.now()
      keepPicks.now()
    },
    /** Everything away, also what still waits to be written. */
    clear() {
      for (const keep of [keepPlaces, keepDrafts, keepPicks]) keep.drop()
      tails.clear()
      places.clear()
      drafts.set({})
      picks.set({})
    },
  }
}
