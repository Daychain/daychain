// The list as it was before this one, and what the person had asked for then.

import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList } from "../calls"
import { usePick } from "../remember"
import type { Written } from "./read"
import { isWanted, notIn, sinceThen, type Since, type Wanted } from "./since"

type Before = {
  /** Null: this is the first list, or it is not known what stood in the one before. */
  since: Since | null
  /** What the person sent back and does not find in it word for word. Null: nothing was sent back. */
  missing: readonly string[] | null
  /** Keeps what goes back now, to be looked for in the next list. Null forgets it. */
  keep: (words: string[] | null) => void
}

export function useBefore(project: Id, goal: Id, list: Written, others: readonly string[]): Before {
  const [versions] = useList("contracts.list", { project, goal, limit: 20 })
  const [wanted, setWanted] = usePick<Wanted | null>(`agree-wanted/${project}/${goal}`, null, isWanted)
  const { digest, assertions } = list
  const since = useMemo(() => {
    const all = [...(versions.data?.items ?? [])].sort((a, b) => b.version - a.version)
    const at = all.findIndex((each) => each.digest === digest)
    const before = at === -1 ? undefined : all[at + 1]
    return before ? sinceThen(before.assertions, assertions) : null
  }, [versions.data, digest, assertions])
  return {
    since,
    missing: wanted && wanted.of !== digest ? notIn(wanted.words, [...assertions.map(({ title }) => title), ...others]) : null,
    keep: (words) => setWanted(words && { of: digest, words }),
  }
}
