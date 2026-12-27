// Where a view stands: in which pane, and for which workstream. What a view opens goes from there.

import { createContext, useCallback, useContext, useEffect, useRef, type RefObject } from "react"
import type { Id } from "@protocol"
import { offer } from "./actions"
import type { OpenOptions } from "./bench/bench"
import { useFactory } from "./here"
import { coveredByDialog, listen } from "./shell/shortcuts"

export type Place = {
  /** The pane, or null for a view that stands on its own. */
  pane: string | null
  /** The tab. A chat goes on to its next conversation in it. */
  tab: string | null
  ws: Id | null
  /** Whether this is the pane you are in. Keys of a view work only there. */
  active: boolean
}

export const PlaceContext = createContext<Place>({ pane: null, tab: null, ws: null, active: true })
export const usePlace = (): Place => useContext(PlaceContext)

/**
 * Opens something from this view: wherever its kind belongs, or with `beside` next to it. Next to it is a pane of its own only
 * where there is none for such things yet: a goal has one, and a third would leave no room for any. Who wants a pane of its
 * own in any case presses with the command key, or takes "Open beside" from the menu.
 */
export function useOpen(): (id: string, options?: OpenOptions) => void {
  const { bench } = useFactory()
  const { pane, ws } = usePlace()
  return useCallback((id, { beside, ...options } = {}) => bench.open(id, { ...(ws ? { ws } : {}), from: pane, ...options, ...(beside ? { near: true } : {}) }), [bench, pane, ws])
}

/**
 * Says what this tab is called, once the view knows it: the name of a colleague, the title of a change. The tab keeps it,
 * so it has its name again at the next start before anything was read.
 */
export function useTabName(name: string | null | undefined): void {
  const { bench } = useFactory()
  const { tab } = usePlace()
  useEffect(() => {
    if (tab && name) bench.titled(tab, name)
  }, [bench, tab, name])
}

/** Says that this view does an action itself, while it is in front. `inside` is any element of the view. */
export function useAction(id: string, run: () => void, inside?: RefObject<Element | null>): void {
  const { active } = usePlace()
  const latest = useRef(run)
  latest.current = run
  useEffect(() => {
    listen()
    return offer({ id, run: () => latest.current(), ready: () => active && !coveredByDialog(inside?.current ?? null) })
  }, [id, active, inside])
}
