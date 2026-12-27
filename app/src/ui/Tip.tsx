import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react"
import { Popover } from "./Popover"

/** Long enough that a pointer on its way to something else brings up nothing. */
const WAIT = 450

type Props = {
  /** One short sentence, or the name of a button that is only a sign. Without it nothing shows. */
  says?: string
  /** The key that does the same. */
  hint?: ReactNode
  /** The words are the name already, so a screen reader does not hear them a second time. */
  named?: boolean
  children: ReactNode
}

/**
 * A short word beside something when the pointer or the keyboard rests on it. Put it around the thing itself.
 * It never holds what a person has to know: a finger cannot rest, and then it does not show.
 */
export function Tip({ says, hint, named = false, children }: Props) {
  const id = useId()
  const host = useRef<HTMLSpanElement | null>(null)
  const anchor = useRef<HTMLElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)

  const drop = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
  }, [])
  const rest = (wait: number) => {
    if (!says) return
    anchor.current = host.current?.firstElementChild as HTMLElement | null
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), wait)
  }

  useEffect(() => () => clearTimeout(timer.current), [])
  // What it stands beside moves away under it when something scrolls. Any key takes it away, also when the pointer brought it.
  useEffect(() => {
    if (!open) return
    window.addEventListener("scroll", drop, true)
    window.addEventListener("keydown", drop, true)
    return () => {
      window.removeEventListener("scroll", drop, true)
      window.removeEventListener("keydown", drop, true)
    }
  }, [open, drop])
  // Said together with the thing, also before it shows.
  useEffect(() => {
    const element = host.current?.firstElementChild
    if (!element || !says || named) return
    element.setAttribute("aria-describedby", `${id}-said`)
    return () => element.removeAttribute("aria-describedby")
  }, [id, says, named])

  return (
    <span
      ref={host}
      className="tip-host"
      onPointerEnter={(event: PointerEvent) => event.pointerType !== "touch" && rest(WAIT)}
      onPointerLeave={drop}
      onPointerDown={drop}
      onFocus={(event: FocusEvent<HTMLElement>) => event.target.matches(":focus-visible") && rest(0)}
      onBlur={drop}
    >
      {children}
      {says && !named ? (
        <span id={`${id}-said`} hidden>
          {says}
        </span>
      ) : null}
      <Popover anchor={anchor} open={open && !!says} onClose={drop} className="tip" quiet>
        {says}
        {hint}
      </Popover>
    </span>
  )
}
