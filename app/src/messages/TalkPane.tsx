import { IconArrowDown } from "@tabler/icons-react"
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { dayKey, dayLabel, useNow } from "../format"
import { useFactory } from "../here"
import { atEnd, useStick, useTail, type Metrics } from "../stick"
import { Button, IconButton } from "../ui/Button"
import { Page } from "../ui/Page"
import { useNear } from "./near"
import "../styles/goal.css"

/** So much of a long talk is drawn at first, and so much more each time somebody comes to its beginning. */
const PART = 100
/** So close to the end of what is here, the part after it is asked for. */
const NEXT = 900

type Item = { key: string; at: number; /** It is a day by itself: no day stands above it. */ bare?: boolean }

type Props<T> = {
  /** Under which name the place in it is remembered, with the project and the kind in front. */
  place: string
  /** What the field at the bottom is found by. See `toTalk`. */
  talk?: string
  /** Stays at the top while the talk moves: whose room it is. */
  head?: ReactNode
  /** What was said, the oldest first. */
  said: readonly T[]
  row: (each: T) => ReactNode
  /** Reads what was said before the first of `said`. Left out when nothing was. */
  older?: () => void
  /** Reads what was said after the last of `said`. Left out when that is the latest. */
  newer?: () => void
  /** Lets go of an old part, and shows the latest. */
  latest?: () => void
  /** Whether it counts as new for somebody who reads further up. */
  counts?: (each: T) => boolean
  /** The last row that is in sight, by its key. */
  onSeen?: (key: string) => void
  /** Above the first word: whose talk it is, and what could not be read. */
  above?: ReactNode
  /** Below the last one: what waits for an answer. */
  below?: ReactNode
  /** The field. It gets the way to the latest, for the moment something was sent. */
  foot?: (jump: () => void) => ReactNode
}

/** Everything that is a talk: the days, what was said, the way to the latest, and the field below it. */
export function TalkPane<T extends Item>({ place, talk, head, said, row, older, newer, latest, counts, onSeen, above, below, foot }: Props<T>) {
  // Somebody who comes back to a place in the talk stays there. Everybody else comes to the latest.
  const { memory } = useFactory()
  const [fresh] = useState(() => !memory.place(place))
  const { shown, hidden, earlier } = useTail(place, said, PART)
  // What this device has comes first, and only then the factory is asked for more. What is drawn keeps its place.
  const before = hidden ? () => earlier(PART) : older
  const { ref, away, jump, leave } = useStick<HTMLDivElement>(place, { first: shown[0]?.key ?? null, last: shown.at(-1)?.key ?? null }, shown, before, !!newer)
  // Somebody who goes back through months has only what is near on the page.
  const { parts, far } = useNear(ref, shown, memory.parts, place)
  const content = useGrowth(ref, jump, leave, fresh, shown.at(-1)?.key ?? null)
  const today = useNow()
  useSight(ref, shown, { newer, onSeen })

  // What came while somebody read further up is counted, and nothing moves by itself.
  const [left, setLeft] = useState<string | null>(null)
  const end = shown.at(-1)?.key ?? null
  if (!away && left !== null) setLeft(null)
  // What comes in while there is more after it was said long ago. It only comes from further down.
  if (away && end !== null && (left === null || newer) && left !== end) setLeft(end)
  const came = away && counts && left !== null ? shown.slice(shown.findIndex(({ key }) => key === left) + 1).filter(counts).length : 0
  const toLatest = () => {
    if (newer && latest) flushSync(latest)
    jump(!newer)
  }
  return (
    <div className="goal-pane">
      {head}
      <div className="goal-body" ref={ref} tabIndex={-1}>
        <div className="talk-page" ref={content}>
          <Page>
            {above}
            {before ? (
              <div className="talk-earlier">
                <Button kind="bare" onPress={before}>
                  Show what was said before
                </Button>
              </div>
            ) : null}
            {shown.length ? (
              <ol className="talk">
                {parts.map(({ key, items }, part) => {
                  const height = far.get(key)
                  if (height !== undefined) return <li key={key} data-part={key} aria-hidden="true" style={{ height }} />
                  return items.map((each, i) => {
                    const last = items[i - 1] ?? parts[part - 1]?.items.at(-1)
                    const day = !each.bare && (!last || last.bare || dayKey(last.at) !== dayKey(each.at))
                    return (
                      <li key={each.key} data-at={each.at} data-key={each.key} data-part={i ? undefined : key}>
                        {day ? <p className="talk-day">{dayLabel(each.at, today)}</p> : null}
                        {row(each)}
                      </li>
                    )
                  })
                })}
              </ol>
            ) : null}
            {below}
          </Page>
        </div>
      </div>
      {away || newer ? (
        <span className="talk-down" data-foot={!!foot || undefined}>
          {came ? (
            <Button icon={IconArrowDown} onPress={toLatest}>
              {came} new
            </Button>
          ) : (
            <IconButton icon={IconArrowDown} label="To the latest" onPress={toLatest} />
          )}
        </span>
      ) : null}
      {foot ? (
        <div className="goal-foot" data-talk={talk}>
          {foot(toLatest)}
        </div>
      ) : null}
    </div>
  )
}

/** What the reader has in sight: the last row of it, and whether the end of what is here comes near. */
function useSight(list: RefObject<HTMLElement | null>, version: unknown, { newer, onSeen }: { newer?: (() => void) | undefined; onSeen?: ((key: string) => void) | undefined }) {
  const now = useRef({ newer, onSeen })
  now.current = { newer, onSeen }
  const frame = useRef(0)
  const look = useCallback(() => {
    frame.current = 0
    const element = list.current
    if (!element) return
    const { newer, onSeen } = now.current
    if (newer && element.scrollHeight - element.scrollTop - element.clientHeight < NEXT) newer()
    // Somebody who looks at another window has not read what came meanwhile.
    if (!onSeen || document.visibilityState === "hidden" || !document.hasFocus()) return
    const { bottom } = element.getBoundingClientRect()
    const rows = element.querySelectorAll<HTMLElement>("[data-key]")
    for (let i = rows.length - 1; i >= 0; i--) {
      const box = rows[i]!.getBoundingClientRect()
      // Half of a long one counts, or it would never be read.
      if (box.top + Math.min(box.height / 2, 40) < bottom) return onSeen(rows[i]!.dataset.key!)
    }
  }, [list])
  const soon = useCallback(() => void (frame.current ||= requestAnimationFrame(look)), [look])
  useEffect(() => {
    const element = list.current
    if (!element) return
    element.addEventListener("scroll", soon, { passive: true })
    window.addEventListener("focus", soon)
    document.addEventListener("visibilitychange", soon)
    return () => {
      element.removeEventListener("scroll", soon)
      window.removeEventListener("focus", soon)
      document.removeEventListener("visibilitychange", soon)
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [list, soon])
  useEffect(soon, [version, soon])
}

/**
 * Pictures, cards and questions come later than the words around them, without a new word. Whoever was at the latest before
 * that stays there, and a reader anywhere else is not moved. New words after the last one are the matter of `useStick`.
 */
function useGrowth(list: RefObject<HTMLElement | null>, jump: (smooth?: boolean) => void, leave: () => void, fresh: boolean, end: string | null) {
  const content = useRef<HTMLDivElement>(null)
  const last = useRef(end)
  const latest = useRef(end)
  latest.current = end
  useEffect(() => {
    if (!content.current || typeof ResizeObserver === "undefined") return
    const [box, inside] = [list.current, content.current]
    let was = 0
    // What somebody opens with a press stays where it is, also when what is in it comes later. It goes on from the next scroll.
    let opened = false
    const press = (event: Event) => {
      if (!(event.target as Element).closest("[aria-expanded]:not([aria-haspopup]), .msg-long ~ button")) return
      opened = true
      leave()
    }
    const moved = () => void (opened = false)
    inside.addEventListener("click", press, true)
    box?.addEventListener("scroll", moved, { passive: true })
    const watch = new ResizeObserver(([entry]) => {
      const { height } = entry!.contentRect
      const grew = height - was
      const first = was === 0
      was = height
      const longer = last.current !== latest.current
      last.current = latest.current
      if (!list.current) return
      if (opened) {
        // The end went out of sight, so the reader is not at it any more. Whoever keeps them there has to hear that.
        if (!atEnd(measured(list.current))) list.current.dispatchEvent(new Event("scroll"))
        return
      }
      if (longer && !first) return
      if (first ? fresh : atEnd({ ...measured(list.current), scrollHeight: list.current.scrollHeight - grew })) jump(false)
    })
    watch.observe(content.current)
    // The field takes more lines, or the keyboard of a phone comes up: whoever saw the last word before still sees it.
    let high = box?.clientHeight ?? 0
    const room = new ResizeObserver(() => {
      if (!box) return
      const before = high
      high = box.clientHeight
      if (before && high < before && atEnd({ ...measured(box), clientHeight: before })) jump(false)
    })
    if (box) room.observe(box)
    return () => {
      watch.disconnect()
      room.disconnect()
      inside.removeEventListener("click", press, true)
      box?.removeEventListener("scroll", moved)
    }
  }, [list, jump, leave, fresh])
  return content
}
const measured = ({ scrollTop, scrollHeight, clientHeight }: HTMLElement): Metrics => ({ scrollTop, scrollHeight, clientHeight })
