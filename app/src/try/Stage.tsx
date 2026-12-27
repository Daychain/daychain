import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { Size } from "./place"
import { RIGHTS } from "./safe"

/** What each shows of a page, in its own pixels: a phone and a tablet without the bars of their browser. */
const WINDOW: Record<Size, { wide: number; high: number }> = { phone: { wide: 390, high: 664 }, tablet: { wide: 820, high: 1_050 }, computer: { wide: 1_280, high: 800 } }
/** A computer in a wide pane is as wide as the pane, up to here. */
const WIDEST = 1_600

/** What stands above the product in its pane, about. */
const ABOVE = 170
/** Lower than this nobody can use a page. */
const LOWEST = 480

/**
 * The window of the product in the room that there is. Wider than the room it is drawn smaller, never cut, and it is only
 * as high as its pane: the product scrolls, and then the pane does not have to. `pane` is its height, 0 when unknown.
 */
export function fits(size: Size, room: number, pane = 0, onPhone = false): { wide: number; high: number; scale: number } {
  const { wide, high } = WINDOW[size]
  const most = pane ? Math.max(LOWEST, pane - ABOVE) : Infinity
  // On a phone the product is as wide as the phone itself.
  if (onPhone) return { wide: Math.max(room, 1), high: Math.min(high, most), scale: 1 }
  const own = size === "computer" ? Math.min(Math.max(wide, room), WIDEST) : wide
  const scale = room ? Math.min(1, room / own) : 1
  return { wide: own, high: Math.round(Math.min((own / wide) * high, most / scale)), scale }
}

type Props = {
  url: string
  name: string
  size: Size
  onPhone: boolean
  /** Another number loads its first page again. */
  turn: number
  onSize: (at: { wide: number; high: number }) => void
  /** The rules of these pages do not let the browser show it here. */
  onShut: () => void
  /** What lies over it. It gets the frame. */
  over: (frame: ReactNode) => ReactNode
}

/** The running product in a window of the size that was chosen. It is a stranger: it has no way to these pages, and nothing of them is told to it. */
export function Stage({ url, name, size, onPhone, turn, onSize, onShut, over }: Props) {
  const room = useRef<HTMLDivElement | null>(null)
  const [{ width, pane }, setRoom] = useState({ width: 0, pane: 0 })
  const [loaded, setLoaded] = useState<string | null>(null)
  useLayoutEffect(() => {
    const element = room.current
    if (!element) return
    // The whole pane, and not the part that scrolls: that one shrinks when the note comes up on a phone, and the place that
    // was pointed at would be another one then.
    const around = element.closest<HTMLElement>(".goal-pane")
    const measure = (): void =>
      setRoom((was) => {
        const next = { width: element.clientWidth, pane: around?.clientHeight ?? 0 }
        return was.width === next.width && was.pane === next.pane ? was : next
      })
    measure()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    if (around) watch.observe(around)
    return () => watch.disconnect()
  }, [])
  const { wide, high, scale } = fits(size, width, pane, onPhone)
  const told = useRef(onSize)
  told.current = onSize
  useLayoutEffect(() => void told.current({ wide, high }), [wide, high])
  const shut = useRef(onShut)
  shut.current = onShut
  useLayoutEffect(() => {
    // Nobody can look into the frame, so an empty one would say nothing. The browser says it here when it is not allowed.
    const hear = (event: SecurityPolicyViolationEvent): void => {
      if (event.effectiveDirective === "frame-src" && URL.canParse(event.blockedURI) && new URL(event.blockedURI).origin === new URL(url).origin) shut.current()
    }
    document.addEventListener("securitypolicyviolation", hear)
    return () => document.removeEventListener("securitypolicyviolation", hear)
  }, [url])
  const mine = `${url} ${turn}`
  return (
    <div className="try-room" ref={room}>
      <div className="try-device" data-size={size} aria-busy={loaded !== mine || undefined} style={{ width: wide * scale, height: high * scale }}>
        {over(
          <iframe
            key={mine}
            className="try-frame"
            title={`${name}, the test copy`}
            src={url}
            sandbox={RIGHTS}
            referrerPolicy="no-referrer"
            allow=""
            onLoad={() => setLoaded(mine)}
            style={{ width: wide, height: high, transform: `scale(${scale})` }}
          />,
        )}
      </div>
    </div>
  )
}
