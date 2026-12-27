// A list that grows at both ends: new items arrive at the bottom, older pages at the
// top. A reader at the bottom stays there; a reader anywhere else is never moved.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useFactory } from "./here"
import { calm } from "./look"

export type Metrics = { scrollTop: number; scrollHeight: number; clientHeight: number }

/** The first and last item of a list, enough to tell at which end it grew. */
export type Ends = { first: string | null; last: string | null }

/** How close to the end still counts as being at the end. */
export const NEAR = 48

export function atEnd(metrics: Metrics, near = NEAR): boolean {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight < near
}

/** True when the reader is close enough to the top that an older page should be fetched. */
export function nearStart(metrics: Metrics, near = 240): boolean {
  return metrics.scrollTop < near
}

/**
 * Where the list should be scrolled to after its content changed.
 * `before` is what was measured before the change, `after` is what is there now.
 */
export function settleScroll(input: { stuck: boolean; before: Metrics; after: Metrics; was: Ends; now: Ends }): number {
  const { stuck, before, after, was, now } = input
  if (stuck) return Math.max(0, after.scrollHeight - after.clientHeight)
  // An older page went in above what the reader sees: move by what was added.
  const grewAbove = was.first !== null && now.first !== was.first && now.last === was.last
  if (grewAbove) return before.scrollTop + (after.scrollHeight - before.scrollHeight)
  return before.scrollTop
}

// ── The drawn part of a long list ────────────────────────────────────────────
// A view that was open for days holds thousands of messages. Only the latest are drawn, and
// earlier ones when the reader goes looking for them.

/**
 * The index a long list is drawn from: the first item at or after the remembered time, or the
 * latest `size` items when nothing is remembered. A time and not a count from the end, so
 * items that arrive later join below and nothing that is drawn leaves at the top.
 */
export function tailStart(items: readonly { at: number }[], since: number | undefined, size: number): number {
  const latest = Math.max(0, items.length - size)
  if (since === undefined) return latest
  if (since === -Infinity) return 0
  const at = items.findIndex((item) => item.at >= since)
  return at < 0 ? latest : at
}

/**
 * The part of a list that is drawn. `key` names the tab, as for `useStick`. `earlier(count)`
 * draws that many earlier items as well; once none is hidden, everything that arrives is drawn.
 */
export function useTail<T extends { at: number }>(key: string, items: readonly T[], size: number) {
  const [, redraw] = useState(0)
  const { memory } = useFactory()
  const { tails } = memory
  // After a restart the list is drawn from its latest part, or from the message the reader was at when that is earlier.
  const at = tails.has(key) ? undefined : memory.place(key)?.at
  const start = at === undefined ? tailStart(items, tails.get(key), size) : Math.min(tailStart(items, undefined, size), tailStart(items, at, size))
  if (items.length && !tails.has(key)) tails.set(key, start ? items[start]!.at : -Infinity)
  const now = useRef({ items, start })
  now.current = { items, start }
  const earlier = useCallback(
    (count: number) => {
      const from = now.current.start - count
      tails.set(key, from > 0 ? now.current.items[from]!.at : -Infinity)
      redraw((n) => n + 1)
    },
    [key, tails],
  )
  const shown = useMemo(() => (start ? items.slice(start) : items), [items, start])
  return { shown, hidden: start, earlier }
}

/** The first row the reader sees, by its time, and how far its top is from the top of the list. */
function anchor(element: HTMLElement): { at?: number; off?: number } {
  const { top } = element.getBoundingClientRect()
  const rows = element.querySelectorAll<HTMLElement>("[data-at]")
  let low = 0
  let high = rows.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (rows[middle]!.getBoundingClientRect().bottom > top) high = middle
    else low = middle + 1
  }
  const row = rows[low]
  return row ? { at: Number(row.dataset.at), off: Math.round(row.getBoundingClientRect().top - top) } : {}
}

/** How far down a place is now, whatever was added above it since. */
function topOf(element: HTMLElement, place: { top: number; at?: number; off?: number }): number {
  const row = place.at === undefined ? null : element.querySelector<HTMLElement>(`[data-at="${place.at}"]`)
  const box = row?.getBoundingClientRect()
  // A row that takes no room says nothing about a place.
  if (!box?.height) return place.top
  return element.scrollTop + box.top - element.getBoundingClientRect().top - (place.off ?? 0)
}

const measure = (element: HTMLElement): Metrics => ({ scrollTop: element.scrollTop, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight })

/**
 * Keeps a scrolling list at the latest item unless the reader scrolled away.
 * `key` names the tab so the position survives a visit elsewhere; `version` is anything
 * that changes when the content does. Give `ref` to the scrolling element. `goesOn` says that more
 * comes after the last item: then its end is not the latest, and nobody is kept there.
 */
export function useStick<T extends HTMLElement>(key: string, ends: Ends, version: unknown, onNearStart?: () => void, goesOn = false) {
  const { memory } = useFactory()
  const ref = useRef<T | null>(null)
  const stuck = useRef(!memory.place(key))
  /** The place to go back to, until it is reached or the reader goes somewhere else. */
  const wanted = useRef(memory.place(key) ?? null)
  const before = useRef<{ metrics: Metrics; ends: Ends } | null>(null)
  const [away, setAway] = useState(false)
  const wantOlder = useRef(onNearStart)
  wantOlder.current = onNearStart
  const open = useRef(goesOn)
  open.current = goesOn

  // The scrolling element can appear after the first render (an empty view has none), so
  // the listener follows the element instead of being set once.
  const heard = useRef<{ element: T; stop: () => void } | null>(null)
  useEffect(() => {
    const element = ref.current
    if (heard.current?.element === element) return
    heard.current?.stop()
    heard.current = null
    if (!element) return
    const read = () => {
      const metrics = measure(element)
      stuck.current = !open.current && atEnd(metrics)
      setAway(!stuck.current)
      // A reader at the latest item has no place: they come back to whatever is the latest then.
      memory.setPlace(key, stuck.current ? null : { top: metrics.scrollTop, ...anchor(element) })
      if (before.current) before.current.metrics = metrics
      if (nearStart(metrics)) wantOlder.current?.()
    }
    const mine = () => void (wanted.current = null)
    element.addEventListener("scroll", read, { passive: true })
    element.addEventListener("wheel", mine, { passive: true })
    element.addEventListener("pointerdown", mine, { passive: true })
    // The pane got another place among its neighbours, and a browser forgets the position of what it moves.
    const again = () => {
      const place = memory.place(key)
      element.scrollTop = stuck.current || !place ? element.scrollHeight : topOf(element, place)
    }
    window.addEventListener("daychain:moved", again)
    heard.current = {
      element,
      stop: () => {
        window.removeEventListener("daychain:moved", again)
        element.removeEventListener("scroll", read)
        element.removeEventListener("wheel", mine)
        element.removeEventListener("pointerdown", mine)
      },
    }
  })
  useEffect(
    () => () => {
      heard.current?.stop()
      heard.current = null
    },
    [],
  )
  // A reader who leaves at the latest item comes back to the latest item. No place is kept for
  // them, so a long list is drawn from its latest part again and not from where it once began.
  useEffect(
    () => () => {
      if (!stuck.current) return
      memory.setPlace(key, null)
      memory.tails.delete(key)
    },
    [key, memory],
  )

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    if (wanted.current && ends.last !== null) {
      element.scrollTop = topOf(element, wanted.current)
      before.current = null
      wanted.current = null
      setAway(!atEnd(measure(element)))
    }
    const after = measure(element)
    const was = before.current
    const top = was ? settleScroll({ stuck: stuck.current, before: was.metrics, after, was: was.ends, now: ends }) : stuck.current ? after.scrollHeight : after.scrollTop
    if (Math.abs(top - element.scrollTop) >= 1) element.scrollTop = top
    before.current = { metrics: measure(element), ends }
    // A list shorter than its window never scrolls, so it asks for older items here.
    if (nearStart(before.current.metrics)) wantOlder.current?.()
  }, [ref, ends.first, ends.last, version])

  /** Go to the latest item and stay there. */
  const jump = useCallback(
    (smooth = true) => {
      stuck.current = true
      const element = ref.current
      if (!element) return
      wanted.current = null
      element.scrollTo({ top: element.scrollHeight, behavior: smooth && !calm() ? "smooth" : "auto" })
    },
    [ref],
  )

  /** They opened something and read that now. It stays where it is, and the end is only followed again when they come back to it. */
  const leave = useCallback(() => void (stuck.current = false), [])

  return { ref, away, jump, leave }
}
