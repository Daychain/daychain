// What became of something that was pressed: it waits for a yes, or it did not work.

import { NeedsYes } from "../ask/NeedsYes"
import type { Ask, Said } from "../calls"
import { Wrong } from "../start/Shape"

type Props = {
  of: { now: { is: string; ask?: Ask }; why: Said | null }
  /** What holds all the same: "It may do what it could before." */
  still?: string
}
export function After({ of: { now, why }, still = "" }: Props) {
  if (now.is === "asks" && now.ask) return <NeedsYes ask={now.ask} />
  return why ? <Wrong what={[still, why.what].filter(Boolean).join(" ")} now={why.now} /> : null
}
