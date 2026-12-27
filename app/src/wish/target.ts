// For which project a wish is. Every field of the app means the same one until somebody chooses another.

import { useMemo } from "react"
import { useFactory } from "../here"
import { placesOf, sayPlace, useSeen } from "../home/places"
import { readPref, writePref } from "../prefs"
import { createStore, useStore } from "../store"

const NAME = "wish-for"
const chosen = createStore<string | null>(readPref(NAME))

export type Target = ReturnType<typeof placesOf>[number] & { id: string; says: string }

/**
 * Where a wish can go, and where it goes now. `known` is false as long as the factory that is meant has not said what it has:
 * a wish never goes to another one because that one was faster.
 */
export function useTarget(): { now: Target | null; all: Target[]; known: boolean; choose: (id: string) => void } {
  const { seen } = useSeen()
  const front = useFactory()
  const id = useStore(chosen, (kept) => kept)
  return useMemo(() => {
    const places = placesOf(seen)
    const all = places.map((place) => ({ ...place, id: `${place.factory.id}/${place.project.id}`, says: sayPlace(place, places) }))
    const able = all.filter(({ project }) => project.can.includes("goals.create"))
    // One that takes wishes, in the factory that is in front. One that takes none is only shown when there is no other.
    const now = able.find((each) => each.id === id) ?? able.find(({ factory }) => factory === front) ?? able[0] ?? all[0] ?? null
    const meant = seen.find(({ factory }) => (id ? id.startsWith(`${factory.id}/`) : factory === front))
    const known = !!meant && meant.status.is !== "loading"
    const choose = (next: string): void => (chosen.set(next), writePref(NAME, next))
    return { now: known || !meant ? now : null, all: able, known: known || !meant, choose }
  }, [seen, front, id])
}
