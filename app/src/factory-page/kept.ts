// The focus of the keyboard. A press can take away what had it: a field makes room for an answer, a list for one of its
// lines. Then it goes to what came instead, and never back to the top of the page.

import { useEffect, useRef, type RefObject } from "react"
import { viewport } from "../ui"

const lost = (): boolean => !document.activeElement || document.activeElement === document.body
/** On a phone a field stays alone: it would bring up the keyboard. */
const first = (inside: Element | null): void => inside?.querySelector<HTMLElement>(viewport() === "phone" ? "[role='radio'], button" : "input, textarea, [role='radio'], button")?.focus()

/** `of`: what shows in this part. When it becomes something else, the first thing in it that can be used gets the focus. */
export function useKept<T extends HTMLElement>(of: unknown): RefObject<T | null> {
  const box = useRef<T>(null)
  const was = useRef(of)
  useEffect(() => {
    if (was.current === of) return
    was.current = of
    if (lost()) first(box.current)
  }, [of])
  return box
}

/** For an answer that comes and goes: it gets the focus while it is there, and what stands around it when it is gone. */
export function useAnswer<T extends HTMLElement>(there: boolean): RefObject<T | null> {
  const box = useRef<T>(null)
  useEffect(() => {
    const it = box.current
    if (!there || !it) return
    const around = it.parentElement
    if (lost()) it.focus()
    return () => void setTimeout(() => lost() && first(around))
  }, [there])
  return box
}
