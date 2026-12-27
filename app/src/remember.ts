// How a view remembers: its scroll position, its unsent text, its choices. They are kept with its factory, in memory.ts.

import { useCallback, useLayoutEffect, useRef } from "react"
import { useFactory } from "./here"
import { useStore } from "./store"

const OWN = ["wheel", "pointerdown", "keydown", "touchstart"] as const

/**
 * Remembers how far a scroll area was scrolled. Give the returned ref to that element.
 * The position is put back before anything measures the area or paints it, so a list that
 * looks at its own scroll position on arrival sees the reader's place and not the top. A list
 * whose rows still have to be loaded gets its place once they are there, unless the reader scrolled first.
 */
export function useTabScroll<T extends HTMLElement>(key: string) {
  const { memory } = useFactory()
  const ref = useRef<T | null>(null)
  const wanted = useRef<number | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    wanted.current = memory.place(key)?.top ?? null
    const save = () => {
      if (wanted.current === null) memory.setPlace(key, { top: element.scrollTop })
    }
    const mine = () => void (wanted.current = null)
    const again = () => {
      const top = memory.place(key)?.top
      if (top !== undefined && Math.abs(element.scrollTop - top) > 1) element.scrollTop = top
    }
    window.addEventListener("daychain:moved", again)
    element.addEventListener("scroll", save, { passive: true })
    for (const own of OWN) element.addEventListener(own, mine, { passive: true })
    return () => {
      element.removeEventListener("scroll", save)
      window.removeEventListener("daychain:moved", again)
      for (const own of OWN) element.removeEventListener(own, mine)
    }
  }, [key, memory])
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || wanted.current === null) return
    element.scrollTop = wanted.current
    if (Math.abs(element.scrollTop - wanted.current) < 2) wanted.current = null
  })
  return ref
}

/** Unsent text of a tab, kept while the tab is away, across a reload, and when the app falls over. */
export function useTabDraft(key: string): [string, (text: string) => void] {
  const { memory } = useFactory()
  const draft = useStore(memory.drafts, (all) => all[key] ?? "")
  return [draft, useCallback((text: string) => memory.setDraft(key, text), [key, memory])]
}

/** A choice of a view that is there again when the view is: a filter, what is folded, the part that shows. */
export function usePick<T>(key: string, first: T, valid: (value: unknown) => value is T = (value): value is T => typeof value === typeof first): [T, (next: T | ((current: T) => T)) => void] {
  const { memory } = useFactory()
  const kept = useStore(memory.picks, (all) => all[key])
  const read = useRef({ first, valid })
  read.current = { first, valid }
  const value = kept !== undefined && valid(kept) ? kept : first
  const set = useCallback(
    (next: T | ((current: T) => T)) => {
      const { [key]: now } = memory.picks.get()
      const current = now !== undefined && read.current.valid(now) ? now : read.current.first
      memory.setPick(key, typeof next === "function" ? (next as (current: T) => T)(current) : next)
    },
    [key, memory],
  )
  return [value, set]
}
