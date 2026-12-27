import { useLayoutEffect, useState, type RefObject } from "react"

/**
 * How a colleague fits into the room there is. "wide": the story beside the computer. "tall": one below the other. "small":
 * one sentence and the computer, as beside others in Follow.
 */
export type Shape = "wide" | "tall" | "small"

/** In rem, so that larger letters count too. */
export const shapeOf = (wide: number, high: number): Shape => (high < 34 && wide < 60 ? "small" : wide >= 46 ? "wide" : "tall")

/** The shape of a box, and again when its size changes. Null until it was measured. */
export function useShape(box: RefObject<HTMLElement | null>): Shape | null {
  const [is, setIs] = useState<Shape | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      // A page without a screen, and a pane that is not in front, have no size.
      if (element.clientWidth) setIs(shapeOf(element.clientWidth / rem, element.clientHeight / rem))
      else setIs((was) => was ?? "wide")
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  return is
}
