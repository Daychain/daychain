// Which computers this person has at the moment. The factory gives one with an end, and does not say it a second time, so it
// is kept on this device: whoever loads the page again, or opens another window, still finds the way back.

import { useEffect, useMemo } from "react"
import type { Id } from "@protocol"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { shelf } from "../prefs"
import { createStore, useStore, type Store } from "../store"

export type Taken = { /** Where the person works. */ url: string; /** When it goes back by itself. */ ends: number }

const isTaken = (value: unknown): value is Taken => typeof value === "object" && value !== null && typeof (value as Taken).url === "string" && Number.isFinite((value as Taken).ends)

/** An address that a browser can open, or null. Nothing else in it is of use here. */
export function doorOf({ url }: Taken): string | null {
  const it = URL.canParse(url) ? new URL(url) : null
  return it && /^https?:$/.test(it.protocol) && !it.username && !it.password ? it.href : null
}

const all = new WeakMap<Factory, Store<Record<string, Taken>>>()
const KIND = "taken"
/** It stays a day after its end, so that somebody who comes back reads that it went back. */
const STAY_MS = 86_400_000
/** What is left of it then. The way in can hold a pass, and that is not kept longer than it is good for. */
const ended = ({ ends }: Taken): Taken => ({ url: "", ends })
function storeOf(factory: Factory): Store<Record<string, Taken>> {
  let store = all.get(factory)
  if (!store) {
    const kept: Record<string, Taken> = {}
    const place = shelf(factory.id)
    for (const [key, value] of place.entries(KIND, true)) {
      const now = isTaken(value) && value.ends > Date.now() - STAY_MS ? (value.ends > Date.now() ? value : ended(value)) : null
      if (now) kept[key] = now
      if (now !== value) place.put(KIND, key, now, true)
    }
    all.set(factory, (store = createStore(kept)))
  }
  return store
}

function keep(factory: Factory, key: string, taken: Taken | null): void {
  const store = storeOf(factory)
  const { [key]: _, ...others } = store.get()
  shelf(factory.id).put(KIND, key, taken, true)
  store.set(taken ? { ...others, [key]: taken } : others)
}

/** The computer of one try, if this person has it. `over`: the time was up, and it went back by itself. */
export function useTaken(project: Id, attempt: number): { taken: Taken | null; over: boolean; set: (taken: Taken | null) => void } {
  const factory = useFactory()
  const key = `${project}/${attempt}`
  const taken = useStore(storeOf(factory), (each) => each[key] ?? null)
  // At its end the page says so by itself.
  useEffect(() => {
    const left = taken ? taken.ends - Date.now() : 0
    if (left <= 0) return
    const timer = setTimeout(() => keep(factory, key, ended(taken!)), Math.min(left + 50, 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [factory, key, taken])
  const set = useMemo(() => (next: Taken | null) => keep(factory, key, next), [factory, key])
  return { taken, over: taken !== null && taken.ends <= Date.now(), set }
}
