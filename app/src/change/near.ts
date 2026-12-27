// Which pieces of a long page are near the reader. Only those are drawn. The others keep the room they need, so the page
// is as long as it says and nothing jumps.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"

type Tell = (near: boolean, high: number) => void
type Watch = {
  /** Tells when the element comes near and when it goes away, with its height. */
  add: (element: Element, tell: Tell) => () => void
  scroller: RefObject<HTMLElement | null>
}
const NearContext = createContext<Watch | null>(null)
export const NearProvider = NearContext.Provider

/** So much above and below the window is drawn already, so nobody sees it come. */
const MARGIN = "125% 0px"

/** One observer for all pieces inside a scroller. */
export function useWatch(scroller: RefObject<HTMLElement | null>): Watch {
  const all = useRef(new Map<Element, Tell>())
  const observer = useRef<IntersectionObserver | null>(null)
  const add = useCallback(
    (element: Element, tell: Tell) => {
      observer.current ??= new IntersectionObserver((entries) => {
        // What is drawn together is drawn once, before anybody sees it.
        for (const { target, isIntersecting, boundingClientRect } of entries) all.current.get(target)?.(isIntersecting, boundingClientRect.height)
      }, { root: scroller.current, rootMargin: MARGIN })
      all.current.set(element, tell)
      observer.current.observe(element)
      return () => {
        all.current.delete(element)
        observer.current?.unobserve(element)
      }
    },
    [scroller],
  )
  useEffect(
    () => () => {
      observer.current?.disconnect()
      observer.current = null
    },
    [],
  )
  return useMemo(() => ({ add, scroller }), [add, scroller])
}

/** The browser holds the reader's place by itself when something above it gets its true height. Not every one does. */
const holds = (): boolean => typeof CSS !== "undefined" && CSS.supports("overflow-anchor", "auto")

/**
 * Whether this piece is drawn, and how high it is while it is not. `guess` is what it will need. `show` draws it now, for
 * somebody who jumps into the middle of it.
 */
export function useNear(guess: number): { box: RefObject<HTMLDivElement | null>; near: boolean; high: number; show: () => void } {
  const watch = useContext(NearContext)
  const box = useRef<HTMLDivElement | null>(null)
  /** How high it was when it was drawn last, in a pane as wide as now. */
  const known = useRef<{ high: number; guess: number } | null>(null)
  // Without an observer, or outside a scroller, everything is drawn.
  const can = watch !== null && typeof IntersectionObserver !== "undefined"
  const [near, setNear] = useState(!can)
  const was = useRef(near)
  const latest = useRef(guess)
  latest.current = guess
  useEffect(() => {
    if (!can || !box.current) return
    const element = box.current
    return watch.add(element, (is, high) => {
      // A field that somebody writes in stays, however far away it is.
      if (!is && element.contains(document.activeElement)) return
      // Before it was drawn for the first time it is only as high as it was guessed.
      if (!is && high && was.current) known.current = { high, guess: latest.current }
      setNear(is)
    })
  }, [can, watch])
  const high = known.current?.guess === guess ? known.current.high : guess
  useLayoutEffect(() => {
    const came = near && !was.current
    was.current = near
    const scroller = watch?.scroller.current
    if (!came || !scroller || !box.current || holds()) return
    const { top, height } = box.current.getBoundingClientRect()
    if (top < scroller.getBoundingClientRect().top) scroller.scrollTop += height - high
  })
  return { box, near, high, show: useCallback(() => flushSync(() => setNear(true)), []) }
}
