// Reading and changing on these pages. Not every factory can do all of it yet: what it cannot do is not drawn, and it comes by
// itself once the table of the calls knows its name (change/soon.ts).

import { useCallback, useEffect } from "react"
import type { Input, Name, Output } from "../../../api/operations"
import { useCalls, useStatus, type Can, type ChangeName, type ChangeOptions, type Got, type Listed, type ListName } from "../calls"
import { useCanSoon, useDoingSoon } from "../change/soon"
import { useWhole } from "../people/whole"
import { useWhy } from "../start/Shape"

/** One line of a list. */
export type Row<N extends Name> = Output<N> extends { items: (infer T)[] } ? T : never

/** The same everywhere, so that several views ask once. */
const PART = 200

export const isThere = (can: Can): boolean => can === "yes" || can === "away"

/** A list to its end. Nothing is asked while it cannot be. */
export function useAll<N extends Name>(name: N, input: Omit<Input<N>, "limit" | "after"> | null, project?: string): { can: Can; list: Got<Listed<Row<N>>> } {
  const can = useCanSoon(name, project)
  const list = useWhole(name as unknown as ListName, (input && isThere(can) ? { ...input, limit: PART } : null) as never)
  return { can, list: list as unknown as Got<Listed<Row<N>>> }
}

/** One change, and the words for when it did not work. What the screen has about the same things is read again once it is done: also after a yes, of which no event tells. */
export function useDo<N extends Name>(name: N, project?: string) {
  const { reads } = useCalls()
  const doing = useDoingSoon(name, project)
  const why = useWhy(doing.now)
  const { send: sendIt } = doing
  const send = useCallback(
    async (input: Input<N>, options?: ChangeOptions) => {
      const end = await sendIt(input, options)
      if (end.is === "done") reads.changed(name as unknown as ChangeName, input as Record<string, unknown>)
      return end
    },
    [sendIt, reads, name],
  )
  return { ...doing, send, why }
}

const LOOK_MS = 3_000
/** Reads what is on the screen about these things again every three seconds, while somebody does something elsewhere of which no event tells: types a key for the command, or signs in at a service. */
export function useLooking(on: boolean, about: readonly Name[]): void {
  const { reads } = useCalls()
  const away = useStatus().is === "away"
  const names = about.join(" ")
  useEffect(() => {
    if (!on || away) return
    const timer = setInterval(() => void (document.hidden || names.split(" ").forEach((name) => reads.changed(name as ChangeName, {}))), LOOK_MS)
    return () => clearInterval(timer)
  }, [on, away, names, reads])
}
