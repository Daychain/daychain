import type { Millis } from "@protocol"
import { age, exactTime, isoTime, useNow } from "../format"

/** A short age that keeps itself current. The exact time shows on hover. */
export function Age({ at, className = "age" }: { at: Millis; className?: string }) {
  const now = useNow()
  return (
    <time className={className} dateTime={isoTime(at)} title={exactTime(at)}>
      {age(at, now)}
    </time>
  )
}
