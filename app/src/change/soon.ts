// Operations that are in the catalogue and that no factory can do yet. A screen here is written against their form, and shows
// nothing of them until the table of the calls knows their name. From then on it is there by itself, and this file can go:
// the plain hooks of `calls/` do the same.

import type { Input, Name, Output } from "../../../api/operations"
import { useCan, useRead, type Can, type ChangeName, type Got, type ReadName } from "../calls"
import type { ChangeOptions } from "../calls"
import type { Going } from "../calls/index"
import { isName } from "../calls/line"
import { useDoing } from "../goal/use"

/** Whether something can be done here now. "no" also for what the table does not know yet. */
export function useCanSoon(name: Name, project?: string): Can {
  const known = isName(name)
  // The number of hooks may not change, so something that is always there is asked for instead.
  const can = useCan(known ? name : "me.get", project)
  return known ? can : "no"
}

/** Null: this factory cannot say it, or not to this person. Then nothing of it is drawn. */
export function useReadSoon<N extends Name>(name: N, input: Input<N> | null, project?: string): Got<Output<N>> | null {
  const can = useCanSoon(name, project)
  const got = useRead(name as unknown as ReadName, (can === "yes" || can === "away" ? input : null) as never) as unknown as Got<Output<N>>
  return can === "no" || can === "role" || can === "unknown" ? null : got
}

export type Doing<N extends Name> = {
  now: Going<Output<N>>
  busy: boolean
  drawn: boolean
  off: string | undefined
  send: (input: Input<N>, options?: ChangeOptions) => Promise<Going<Output<N>>>
}
export function useDoingSoon<N extends Name>(name: N, project?: string): Doing<N> {
  const known = isName(name)
  const doing = useDoing((known ? name : "comments.add") as ChangeName, project)
  return { ...(doing as unknown as Doing<N>), drawn: known && doing.drawn }
}
