// Every earlier version of the factory's files. Going back is a new version itself, so nothing is ever lost by it.

import { isThere, useAll, type Row } from "../connect/use"
import type { Got, Listed } from "../calls"
import { useAround } from "../settings/around"

export type Version = Row<"history.list">

export function useVersions(): { can: boolean; list: Got<Listed<Version>> } {
  const { project } = useAround()
  const { can, list } = useAll("history.list", project ? { project: project.id } : null, project?.id)
  return { can: isThere(can), list }
}

/** Sentences that every change of a kind has. They say when it counts, and not what it was. */
const EVERY = /^(Agents that start from then on|It counts |It is one version of|Key: |Value: )/
/** What a version did: its first sentence, and how many more there are. */
export function headOf({ says }: Pick<Version, "says">): { title: string; more: number } {
  const own = says.filter((line) => !EVERY.test(line) && !/^\s/.test(line))
  const all = own.length ? own : says
  return { title: all[0] ?? "Something was changed", more: Math.max(0, all.length - 1) }
}
