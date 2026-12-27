// A list as a whole. A team of thirty with their devices is more than one part of a list, and somebody who is only in the next
// part must not look as if they were not there.

import { useEffect } from "react"
import { useList, type Got, type Input, type Item, type Listed, type ListName } from "../calls"

/** The same everywhere, so that several views ask once. */
export const PAGE = { limit: 200 } as const
/** Longer ones are searched, and `more` stays true. */
const PARTS = 10

/** Reads on until everything is there. `data` is what has come so far. */
export function useWhole<N extends ListName>(name: N, input: Input<N> | null): Got<Listed<Item<N>>> {
  const [list, readMore] = useList(name, input)
  const count = list.data?.items.length ?? 0
  const more = list.is === "there" && list.data.more && count < PARTS * PAGE.limit
  useEffect(() => {
    if (more) readMore()
  }, [more, count, readMore])
  return list
}
