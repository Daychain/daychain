// The rooms of a project, as the factory lists them. Apart from what a room itself needs, because the column has them from the start.

import type { Id } from "@protocol"
import type { Input, Name, Output } from "../../../api/operations"
import { useList, type Can, type Got, type Listed, type ListName } from "../calls"
import { useCanSoon } from "../change/soon"

export type Channel = Output<"channels.list">["items"][number]

/**
 * Whether there are rooms to write in. A factory that only lists them is not that far yet: there the talks stay as they were,
 * because a room without a field would take away what people can do today.
 */
export function useHasRooms(project?: Id): Can {
  const lists = useCanSoon("channels.list", project)
  return useCanSoon("messages.post", project) === "no" ? "no" : lists
}

/** The same as `useList` for something that a factory may not have yet. Null: it has not. */
export function useListSoon<T>(name: Name, input: object | null, project?: Id): [Got<Listed<T>> | null, () => void] {
  const can = useCanSoon(name, project)
  const there = can === "yes" || can === "away"
  const [got, more] = useList(name as ListName, (there ? input : null) as Input<"goals.list"> | null)
  return [can === "no" || can === "role" || can === "unknown" ? null : (got as unknown as Got<Listed<T>>), more]
}

/** Every room of a project, and one of them. */
export function useRooms(project: Id, closed = false): { rooms: readonly Channel[]; got: Got<Listed<Channel>> | null; more: () => void } {
  const [got, more] = useListSoon<Channel>("channels.list", { project, limit: 200, ...(closed ? { archived: true } : {}) }, project)
  return { rooms: got?.data?.items ?? NO_ROOMS, got, more }
}
const NO_ROOMS: readonly Channel[] = []
