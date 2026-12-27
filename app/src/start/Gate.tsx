// Whoever opens a factory that has never seen anything gets the first start instead of an empty window. It lies over
// everything until there is a project, or until somebody says "Later".

import { lazy, Suspense, useEffect, useRef } from "react"
import { useRead } from "../calls"
import { useFactory } from "../here"
import { useStore } from "../store"
import { useUi } from "../ui"
import { useBegun } from "./begun"

const Start = lazy(() => import("./Start").then((all) => ({ default: all.Start })))

/** Whether this factory waits for its first project. Nothing is said as long as it is not known. */
export function useIsFirst(): boolean {
  const { login } = useFactory()
  const signedIn = useStore(login, ({ token }) => !!token)
  const [begun] = useBegun()
  const projects = useRead("projects.list", signedIn && !begun.over ? { limit: 2 } : null)
  if (!signedIn || begun.over || !projects.data) return false
  const { items } = projects.data
  // One that is only half set up belongs to it: the window may have closed in the middle.
  return items.length === 0 || (begun.step !== "welcome" && items.length === 1 && items[0]!.id === begun.project)
}

export function Gate() {
  const first = useIsFirst()
  return first ? <Over /> : null
}

export function Over() {
  const shell = useUi((state) => state.shell)
  const box = useRef<HTMLDivElement | null>(null)
  // What lies below is not there for anybody as long as this is.
  useEffect(() => {
    const below = [...(box.current?.parentElement?.children ?? [])].filter((each) => each !== box.current && !each.hasAttribute("inert"))
    below.forEach((each) => each.setAttribute("inert", ""))
    return () => below.forEach((each) => each.removeAttribute("inert"))
  }, [])
  return (
    <div className="start-over" ref={box} data-shell={shell || undefined}>
      {shell ? <div className="window-edge window-edge-tall" data-tauri-drag-region /> : null}
      <Suspense>
        <Start />
      </Suspense>
    </div>
  )
}
