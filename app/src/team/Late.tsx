import { useStatus } from "../calls"
import { LastHeard } from "../ui/Trouble"

/** This part is older than the rest. Where the whole factory is silent, the page says it once above everything. */
export function Late({ at }: { at: number }) {
  return useStatus().is === "away" ? null : <LastHeard at={at} />
}
