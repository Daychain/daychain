// The window for a yes that a person gives, once in the whole window: whoever draws it first has it. The frame draws it
// over everything, and the first start may stand where there is no frame yet.

import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from "react"
import { callsOf } from "../calls"
import { factories } from "../here"
import { createStore, useStore } from "../store"

const SystemAsk = lazy(() => import("../ask/SystemAsk").then((all) => ({ default: all.SystemAsk })))
const drawn = createStore<readonly symbol[]>([])

export function OneAsk() {
  const me = useRef<symbol | null>(null)
  me.current ??= Symbol("the window for a yes")
  const mine = useStore(drawn, (all) => all[0] === me.current)
  const all = useStore(factories, (list) => list)
  useEffect(() => {
    const it = me.current!
    drawn.set((before) => [...before, it])
    return () => drawn.set((before) => before.filter((each) => each !== it))
  }, [])
  // Nothing of it is loaded before somebody is asked.
  const waits = useSyncExternalStore(
    (tell) => {
      const stops = all.map((factory) => callsOf(factory).asks.subscribe(tell))
      return () => stops.forEach((stop) => stop())
    },
    () => all.some((factory) => callsOf(factory).asks.get().length > 0),
  )
  if (!mine || !waits) return null
  return (
    <Suspense>
      <SystemAsk factories={all} />
    </Suspense>
  )
}
