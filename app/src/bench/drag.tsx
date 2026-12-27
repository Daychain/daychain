// Dragging a tab. It is done with the pointer and not with the browser's own drag and drop: that one shows a picture the
// app cannot change, does not say where something will land, and in the desktop app a file from outside looks the same.

import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react"
import { createPortal } from "react-dom"
import type { Factory } from "../factory"
import { settleFocus } from "../focus"
import { say } from "../ui"
import { createStore, useStore } from "../store"
import { moveTab, type Drop, type Side } from "./tree"

type Box = { left: number; top: number; width: number; height: number }
type Drag = {
  title: string
  x: number
  y: number
  /** Where it would land, and the mark that says so. Null where it would change nothing. */
  drop: Drop | null
  mark: Box | null
  /** The mark is a line between two tabs. */
  line: boolean
}

const drag = createStore<Drag | null>(null)

/** How far the pointer goes before a press becomes a drag. */
const START = 5
/** How long a finger rests on a tab before it takes it along. A finger that moves sooner scrolls the tabs. */
export const HOLD_MS = 350
/** The strip along the outside where a tab lands beside everything. */
const EDGE = 14

/** The side of a box that a point is nearest to, or null in the middle. */
export function sideAt(box: Box, x: number, y: number, part = 0.28): Side | null {
  const across = (x - box.left) / box.width
  const down = (y - box.top) / box.height
  const near: [Side, number][] = [
    ["left", across],
    ["right", 1 - across],
    ["up", down],
    ["down", 1 - down],
  ]
  const [side, far] = near.reduce((a, b) => (b[1] < a[1] ? b : a))
  return far < part ? side : null
}

const half = (box: Box, side: Side, share = 0.5): Box => ({
  left: side === "right" ? box.left + box.width * (1 - share) : box.left,
  top: side === "down" ? box.top + box.height * (1 - share) : box.top,
  width: side === "left" || side === "right" ? box.width * share : box.width,
  height: side === "up" || side === "down" ? box.height * share : box.height,
})

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

/** Where a tab dropped at this point would land. */
export function landing(x: number, y: number, bench = document.querySelector(".bench")): { drop: Drop; mark: Box; line: boolean } | null {
  if (!bench) return null
  const whole = boxOf(bench)
  // Outside of the workbench, and so outside of the window, nothing is meant: the tab stays where it was.
  if (x < whole.left || y < whole.top || x > whole.left + whole.width || y > whole.top + whole.height) return null
  const pane = document.elementsFromPoint(x, y).find((element) => element.matches("[data-pane]")) as HTMLElement | undefined
  const header = pane?.querySelector<HTMLElement>(".column-header")
  const head = header && boxOf(header)
  if (pane && head && y >= head.top && y < head.top + head.height) {
    const tabs = [...header.querySelectorAll(".tab")].map(boxOf)
    const found = tabs.findIndex((tab) => x < tab.left + tab.width / 2)
    const at = found < 0 ? tabs.length : found
    const beside = tabs[at] ?? tabs[at - 1]
    const left = !beside ? head.left + 8 : tabs[at] ? beside.left - 2 : beside.left + beside.width
    return { drop: { pane: pane.dataset.pane!, at }, mark: { left, top: head.top + 6, width: 2, height: head.height - 12 }, line: true }
  }
  const outer: Side | null = x - whole.left < EDGE ? "left" : whole.left + whole.width - x < EDGE ? "right" : whole.top + whole.height - y < EDGE ? "down" : null
  if (outer) return { drop: { edge: outer }, mark: half(whole, outer, 0.3), line: false }
  if (!pane) return null
  const box = boxOf(pane)
  const side = sideAt(box, x, y)
  return side ? { drop: { pane: pane.dataset.pane!, side }, mark: half(box, side), line: false } : { drop: { pane: pane.dataset.pane! }, mark: box, line: false }
}

/** Listens for a drag that begins on a tab. A press that does not move stays a click. */
export function dragTab(event: ReactPointerEvent<HTMLElement>, factory: Factory, uid: string, title: string): void {
  if (event.button !== 0) return
  const from = { x: event.clientX, y: event.clientY }
  const finger = event.pointerType === "touch"
  let held = !finger
  const hold = finger ? setTimeout(() => ((held = true), (document.documentElement.dataset.dragging = "")), HOLD_MS) : undefined
  const move = (now: PointerEvent) => {
    const far = Math.hypot(now.clientX - from.x, now.clientY - from.y) >= START
    if (!held) return void (far && end())
    if (!drag.get() && !far) return
    now.preventDefault()
    document.documentElement.dataset.dragging = ""
    const found = landing(now.clientX, now.clientY)
    const { root } = factory.bench.space()
    const lands = found && moveTab(root, uid, found.drop) !== root
    drag.set({ title, x: now.clientX, y: now.clientY, drop: lands ? found.drop : null, mark: lands ? found.mark : null, line: !!found?.line })
  }
  // While a finger holds a tab the page does not scroll with it, and the menu of a long press waits.
  const still = (touch: Event) => {
    if (held && (touch.type !== "contextmenu" || drag.get())) (touch.preventDefault(), touch.stopPropagation())
  }
  const end = () => {
    clearTimeout(hold)
    window.removeEventListener("touchmove", still)
    window.removeEventListener("contextmenu", still, true)
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    window.removeEventListener("pointercancel", end)
    window.removeEventListener("keydown", key, true)
    delete document.documentElement.dataset.dragging
    drag.set(null)
  }
  const up = () => {
    const was = drag.get()
    if (was) {
      // The click that ends a drag is not one on the tab.
      const swallow = (click: MouseEvent) => (click.stopPropagation(), click.preventDefault())
      window.addEventListener("click", swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener("click", swallow, true), 0)
    }
    end()
    if (was?.drop) {
      factory.bench.move(uid, was.drop)
      say(`${title} moved`, false)
      settleFocus()
    }
  }
  const key = (press: KeyboardEvent) => {
    if (press.key !== "Escape") return
    press.stopPropagation()
    end()
  }
  if (finger) {
    window.addEventListener("touchmove", still, { passive: false })
    window.addEventListener("contextmenu", still, true)
  }
  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", up)
  window.addEventListener("pointercancel", end)
  window.addEventListener("keydown", key, true)
}

/** The mark where the tab will land, and its name at the pointer. */
export function DragLayer() {
  const now = useStore(drag, (state) => state)
  const [on, setOn] = useState(false)
  useEffect(() => setOn(!!now), [now])
  if (!now) return null
  return createPortal(
    <div className="drag-layer" aria-hidden="true">
      {now.mark ? <div className={now.line ? "drag-line" : "drag-mark"} data-on={on || undefined} style={now.mark} /> : null}
      <span className="drag-name" data-no={now.drop ? undefined : ""} style={{ left: now.x, top: now.y }}>
        {now.title}
      </span>
    </div>,
    document.body,
  )
}
