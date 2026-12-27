// The same kind of list from several projects at several factories, read part after part, and put into one row of time.

import { useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import type { Name, Output } from "../../../api/operations"
import { callsOf, type Got, type Item, type Listed, type ListName, type Problem } from "../calls"
import { isName } from "../calls/line"
import type { Factory } from "../factory"
import type { Ask } from "../home/many"

export type Lists<N extends ListName> = { lists: readonly Got<Listed<Item<N>>>[]; more: () => void }

/** `useList` for several things at once. Each has a state of its own, so one that does not answer holds up none of the others. */
export function useLists<N extends ListName>(name: N, asks: readonly Ask<N>[]): Lists<N> {
  // The words say everything about the questions. A new list with the same ones is the same list.
  const key = JSON.stringify(asks.map(({ factory, input }) => [factory.id, input]))
  const asked = useMemo(() => asks, [key])
  const last = useRef<readonly Got<Listed<Item<N>>>[]>([])
  const subscribe = useCallback(
    (view: () => void) => {
      const stops = asked.map(({ factory, input }) => callsOf(factory).reads.watchList(name, input, view))
      return () => stops.forEach((stop) => stop())
    },
    [name, asked],
  )
  const lists = useSyncExternalStore(subscribe, () => {
    const now = asked.map(({ factory, input }) => callsOf(factory).reads.getList(name, input))
    if (now.length !== last.current.length || now.some((got, i) => got !== last.current[i])) last.current = now
    return last.current
  })
  return { lists, more: useCallback(() => asked.forEach(({ factory, input }) => callsOf(factory).reads.more(name, input)), [name, asked]) }
}

type Of<N extends Name> = Output<N> extends { items: (infer T)[] } ? T : never
/** The same for a list that the table of the calls does not have yet. Until then nobody is asked, and there are no lists. */
export const useListsSoon = <N extends Name>(name: N, asks: readonly { factory: Factory; input: object }[]) =>
  useLists(name as unknown as ListName, (isName(name) ? asks : []) as never) as unknown as { lists: readonly Got<Listed<Of<N>>>[]; more: () => void }

/**
 * How far back all of them are read. Above it nothing can be missing, and below it something of a list that is read only
 * in part could still belong in between. `when` says by which time the service puts them in order, the newest first.
 */
export function readBackTo<T>(lists: readonly Got<Listed<T>>[], when: (item: T) => number): number {
  return Math.max(-Infinity, ...lists.flatMap(({ data }) => (data?.more && data.items.length ? [when(data.items.at(-1)!)] : [])))
}

/** Where something of the page comes from, and how it is with it. */
export type Source = { factory: Factory; name: string; got: Got<unknown> }

/** A factory that has no such list, or not yet, or not for this person, is no trouble. Nothing is missing that it could give. */
const NOT_THERE = ["protocol", "not-built", "not-now", "role", "not-allowed", "person-only"]
export const lacks = (got: Got<unknown>): boolean => got.is === "failed" && NOT_THERE.includes(got.why.code)

export type Trouble = { factory: Factory; name: string; why: Problem; /** What is shown of it was heard then. Null: nothing of it is shown. */ heard: number | null }
/** What could not be read, one line for each factory, however many lists of it are touched. */
export function troubleIn(sources: readonly Source[]): Trouble[] {
  const all = new Map<Factory, Trouble>()
  for (const { factory, name, got } of sources) {
    if ((got.is !== "failed" && got.is !== "old") || lacks(got)) continue
    const before = all.get(factory)
    const heard = got.is === "old" ? got.at : null
    all.set(factory, before ? { ...before, heard: before.heard === null || heard === null ? null : Math.min(before.heard, heard) } : { factory, name, why: got.why, heard })
  }
  return [...all.values()]
}
