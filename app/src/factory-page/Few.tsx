// A small list below others. When it cannot be read it says so in a line, so that three of them do not cry at once.

import type { ReactNode } from "react"
import { useName } from "../ask/name"
import { wordsOf, type Got } from "../calls"
import { isGone, Reading } from "../goal/Reading"
import { Wrong } from "../start/Shape"

type Props<T> = { got: Got<T>; /** "The requests you keep". */ what: string; /** What holds all the same. */ works: string; children: (data: T) => ReactNode }

export function Few<T>({ got, what, works, children }: Props<T>) {
  const name = useName()
  if (got.is !== "failed" || isGone(got.why))
    return (
      <Reading got={got} shape="list" what={what} works={works} inside>
        {children}
      </Reading>
    )
  return <Wrong what={`${what} could not be loaded.`} now={[works, wordsOf(got.why, name).what, "We try again by ourselves."].join(" ")} />
}
