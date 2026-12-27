// The keys of the question that stands in full: 1 to 4 choose, Enter answers.

import { useEffect, useRef, type RefObject } from "react"
import { actionFor, keyOf } from "../keys"
import { coveredByDialog, isTyping } from "../shell/shortcuts"

type Keys = {
  /** How many answers have a number. */
  count: number
  choose: (at: number) => void
  send: () => void
}

/** An Enter that comes so soon after the question was meant for what stood there before. */
const READ_MS = 600

/** The number of an answer, or 0. In France and some other countries a digit is written with Shift, and is the same digit. */
const digitOf = (key: string | null, written: string): number => (/^(Shift\+)?[1-9]$/.test(key ?? "") && /^[1-9]$/.test(written) ? Number(written) : 0)

/** What a question in full carries, so that keys pressed beside all of them belong to one of them only. */
export const TAKES_KEYS = "data-takes-keys"

/**
 * The keys belong to the question that has the focus. Without a focus anywhere they belong to the first one on screen, but
 * there Enter only counts after a number was pressed: an Enter that was meant for something else never answers anything.
 */
export function useQuestionKeys(card: RefObject<HTMLElement | null>, on: boolean, keys: Keys): void {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    if (!on) return
    let chosen = false
    const began = Date.now()
    const press = (event: KeyboardEvent): void => {
      const element = card.current
      const target = event.target as HTMLElement
      if (!element || event.defaultPrevented || event.repeat || isTyping(target) || coveredByDialog(element)) return
      const within = element.contains(target)
      if (!within && !(target.contains(element) && document.querySelector(`[${TAKES_KEYS}]`) === element)) return
      const key = keyOf(event)
      const digit = digitOf(key, event.key)
      // Whoever gave this key to something else in the settings means that.
      if ((!digit && key !== "Enter") || actionFor(event)) return
      if (digit) {
        if (digit > latest.current.count) return
        event.preventDefault()
        chosen = true
        latest.current.choose(digit - 1)
      } else {
        // A button and a link do their own thing. On the answer that is chosen, Enter sends it.
        if (within ? target !== element && !target.matches('[role="radio"][aria-checked="true"]') : !chosen) return
        event.preventDefault()
        if (chosen || Date.now() - began > READ_MS) latest.current.send()
      }
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [card, on])
}
