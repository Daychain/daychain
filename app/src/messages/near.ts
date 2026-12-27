// What of a long list is on the page. Somebody who scrolls back through days would otherwise end with every message drawn:
// the list is cut in parts, and a part that is far from what they see is only as much empty room as it took. Its height is
// the one it had, so nothing moves.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import type { Cuts } from "../memory"

/** How many messages stand in one part. */
const PART = 40

/** Screens away from the view: a part goes beyond the first, and is back before the second. */
const GOES = 3
const COMES = 1.5

export type Part<T> = { key: string; items: readonly T[] }

/**
 * Cuts a list in parts that stay the same while it grows at both ends: the places where one began before are kept, and new
 * parts are made above the first and below the last.
 */
export function cut<T extends { key: string }>(items: readonly T[], before: readonly string[], size = PART): Part<T>[] {
  const known = new Set(before)
  const starts: number[] = []
  items.forEach((item, i) => known.has(item.key) && starts.push(i))
  const first = starts[0] ?? 0
  for (let at = first; at > 0; at -= size) starts.unshift(Math.max(0, at - size))
  if (!starts.length && items.length) starts.push(0)
  for (let at = (starts.at(-1) ?? 0) + size; at < items.length; at += size) starts.push(at)
  return starts.map((at, i) => ({ key: items[at]!.key, items: items.slice(at, starts[i + 1]) }))
}

/**
 * The parts of a list, and the height of each that is not drawn now. The first row of each part carries its key in `data-part`.
 * `kept` outlives the view, so that somebody who comes back to a long list does not first get all of it.
 */
export function useNear<T extends { key: string }>(scroller: RefObject<HTMLElement | null>, items: readonly T[], kept: Map<string, Cuts>, name: string): { parts: Part<T>[]; far: ReadonlyMap<string, number> } {
  const [far, setFar] = useState<ReadonlyMap<string, number>>(() => kept.get(name)?.far ?? new Map())
  const parts = useMemo(() => cut(items, kept.get(name)?.starts ?? []), [items, kept, name])
  useEffect(() => {
    if (items.length) kept.set(name, { starts: parts.map((part) => part.key), far })
  }, [items, parts, far, kept, name])
  const now = useRef(far)
  const frame = useRef(0)

  const look = useCallback(() => {
    frame.current = 0
    const element = scroller.current
    const box = element?.getBoundingClientRect()
    // Nothing is laid out: the pane is hidden, or this is no real page.
    if (!element || !box?.height) return
    const marks = [...element.querySelectorAll<HTMLElement>("[data-part]")]
    const held = document.activeElement
    const chosen = getSelection()
    const next = new Map<string, number>()
    marks.forEach((mark, i) => {
      const last = (i + 1 < marks.length ? marks[i + 1]!.previousElementSibling : mark.parentElement?.lastElementChild) as HTMLElement | null
      const key = mark.dataset.part!
      const was = now.current.get(key)
      const { top } = mark.getBoundingClientRect()
      const bottom = last?.getBoundingClientRect().bottom ?? top
      const away = Math.max(box.top - bottom, top - box.bottom)
      if (away <= box.height * (was === undefined ? GOES : COMES)) return
      if (was !== undefined) return void next.set(key, was)
      // The last part still grows. One with the focus or with chosen text in it stays as well.
      if (i === marks.length - 1 || bottom <= top) return
      for (let row: Element | null = mark; row; row = row === last ? null : row.nextElementSibling) if (row.contains(held) || (chosen && !chosen.isCollapsed && chosen.containsNode(row, true))) return
      next.set(key, bottom - top)
    })
    if (next.size === now.current.size && [...next.keys()].every((key) => now.current.has(key))) return
    now.current = next
    setFar(next)
  }, [scroller])
  const soon = useCallback(() => void (frame.current ||= requestAnimationFrame(look)), [look])

  // A part that came back can be higher or lower than it was, in a pane that got another width. What the reader sees stays.
  const before = useRef(far)
  useLayoutEffect(() => {
    const element = scroller.current
    const back = [...before.current].filter(([key]) => !far.has(key))
    before.current = far
    if (!element || !back.length) return
    const { top: view } = element.getBoundingClientRect()
    let by = 0
    for (const [key, height] of back) {
      const mark = element.querySelector<HTMLElement>(`[data-part="${CSS.escape(key)}"]`)
      if (!mark) continue
      let end: Element = mark
      while (end.nextElementSibling && !(end.nextElementSibling as HTMLElement).dataset.part) end = end.nextElementSibling
      const { top } = mark.getBoundingClientRect()
      if (top + by < view) by += end.getBoundingClientRect().bottom - top - height
    }
    if (Math.abs(by) >= 1) element.scrollTop += by
  }, [far, scroller])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    element.addEventListener("scroll", soon, { passive: true })
    window.addEventListener("resize", soon)
    return () => {
      element.removeEventListener("scroll", soon)
      window.removeEventListener("resize", soon)
    }
  }, [scroller, soon])
  useEffect(soon, [parts, soon])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return { parts, far }
}
