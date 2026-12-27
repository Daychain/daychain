// A list of this part that could not be read. It never looks like an empty one: it says what holds all the same.

import { useName } from "../ask/name"
import { useCalls, type Problem } from "../calls"
import { troubleOf } from "../start/trouble"
import { TroubleCard } from "../ui/Trouble"

export function Unread({ title, why, holds }: { title: string; why: Problem; holds: string }) {
  const { tryNow } = useCalls()
  return <TroubleCard inside title={title} {...troubleOf(why, useName(), holds)} onRetry={tryNow} />
}
