import type { Millis } from "@protocol"
import { clock, dayLabel, exactTime, isoTime, useNow } from "../format"

/** A moment as a person says it: 10:32 for today, then Yesterday, then the day. */
export function sayWhen(at: Millis, now: Millis): string {
  const day = dayLabel(at, now)
  return day === "Today" ? clock(at) : day
}

/** When something was, in words that stay true while the page is open. The exact time shows when the pointer rests on it. */
export function When({ at, withTime = false }: { at: Millis; withTime?: boolean }) {
  const now = useNow()
  const day = dayLabel(at, now)
  return (
    <time className="when" dateTime={isoTime(at)} title={exactTime(at)}>
      {withTime && day !== "Today" ? `${day}, ${clock(at)}` : sayWhen(at, now)}
    </time>
  )
}
