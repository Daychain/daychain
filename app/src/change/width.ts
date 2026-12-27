import { useLayoutEffect, useState, type RefObject } from "react"

/** How wide something is, in the steps that matter to whoever asks. `step` gets the width in rem, so larger letters count too. */
export function useWidth<T extends string>(box: RefObject<HTMLElement | null>, first: T, step: (rem: number) => T): T {
  const [is, setIs] = useState(first)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const wide = element.clientWidth / Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
      // Nothing is that narrow. It is only not on the screen now.
      if (wide) setIs(step(wide))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [box, step])
  return is
}
