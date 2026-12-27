// The same call for several things at once: the goals of every project of every factory. `useEach` asks each factory the same
// question; here each has a question of its own.

import { useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import { callsOf, type Got, type Input, type Output, type ReadName } from "../calls"
import type { Factory } from "../factory"

export type Ask<N extends ReadName> = { factory: Factory; input: Input<N> }

/** Each answer has a state of its own, at the place of its question. One that does not come holds up none of the others. */
export function useMany<N extends ReadName>(name: N, asks: readonly Ask<N>[]): readonly Got<Output<N>>[] {
  // The words say everything about the questions. A new list with the same ones is the same list.
  const key = JSON.stringify(asks.map(({ factory, input }) => [factory.id, input]))
  const asked = useMemo(() => asks, [key])
  const last = useRef<readonly Got<Output<N>>[]>([])
  const subscribe = useCallback(
    (view: () => void) => {
      const stops = asked.map(({ factory, input }) => callsOf(factory).reads.watch(name, input, view))
      return () => stops.forEach((stop) => stop())
    },
    [name, asked],
  )
  return useSyncExternalStore(subscribe, () => {
    const now = asked.map(({ factory, input }) => callsOf(factory).reads.get(name, input))
    if (now.length !== last.current.length || now.some((got, i) => got !== last.current[i])) last.current = now
    return last.current
  })
}
