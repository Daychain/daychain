// Whether an operation works in this factory now. The catalogue knows what is built, the factory says what it offers, and
// either of them can be older than the app. The list, the form and what stands beside it all say the same about it.

import { useMemo } from "react"
import { useCan, useRead, useStatus, type Can } from "../calls"
import { canOf } from "../calls/can"
import { isName } from "../calls/line"
import { operation, type Name } from "./book"
import { wayOf } from "./places"

/**
 *   here     it works, or it would for somebody with more rights      later  it is not built yet
 *   not      this factory does not offer it                           newer  this app does not know it yet
 *   unknown  the factory has not said yet
 */
export type Stands = "here" | "later" | "not" | "newer" | "unknown"

function standsOf(name: Name, can: Can): Stands {
  const way = wayOf(name)
  if (way.is === "later") return "later"
  if (way.is !== "form") return "here"
  if (!isName(name)) return "newer"
  return can === "no" ? "not" : can === "unknown" ? "unknown" : "here"
}

/** For one, in the project that is chosen. */
export function useStands(name: Name, project?: string): Stands {
  const known = isName(name)
  return standsOf(name, useCan(known ? name : "me.get", known && operation(name).in.properties?.project ? project : undefined))
}

/** For all of them, as far as the factory itself says it. What an engine cannot do shows when the project is chosen. */
export function useAllStands(): (name: Name) => Stands {
  const me = useRead("me.get", {})
  const status = useStatus()
  return useMemo(() => {
    const kept = new Map<Name, Stands>()
    return (name) => {
      const before = kept.get(name)
      if (before) return before
      const now = standsOf(name, isName(name) && me.data ? canOf(name, status, me, null) : "unknown")
      kept.set(name, now)
      return now
    }
  }, [me, status])
}
