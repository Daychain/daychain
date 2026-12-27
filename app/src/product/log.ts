import { useList, type Got, type Listed, type ListName } from "../calls"
import { useCanSoon } from "../change/soon"
import { isThere, type Row } from "../connect/use"

const PART = 100

/** The lines of a place, one part at a time. Nothing reads on by itself: there is no end of them. */
export function useLine(project: string, place: string, find: string): [Got<Listed<Row<"places.logs">>>, () => void] {
  const can = isThere(useCanSoon("places.logs", project))
  return useList("places.logs" as unknown as ListName, (can ? { project, place, limit: PART, ...(find ? { find } : {}) } : null) as never) as unknown as [Got<Listed<Row<"places.logs">>>, () => void]
}
