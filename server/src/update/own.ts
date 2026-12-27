// What the service writes into a request for itself: whose job it is, so that it still has an end after the program or the data was exchanged, and how
// everything was when it left its place. No secret is in it.

import type { Output } from "../../../api/operations"
import type { Ask } from "../../../linux/src/asked/ask"
import type { AdminState } from "../../../linux/src/contract"

export type OwnPart = {
  /** Null: the service asked for it by itself, and nobody waits. */
  job: Output<"jobs.get"> | null
  /** Who may see the job, as api/ writes it down. */
  who: string
  /** The folder with the copies, when it is another one than the usual. */
  copies: string | null
  before: AdminState | null
}
export const ownOf = (ask: Ask): OwnPart => ({ job: null, who: "service", copies: null, before: null, ...(ask.own as Partial<OwnPart> | undefined) })
/** What the process beside the service ends with when the disk is so full that not even its end could be written down. */
export const FULL = 28
