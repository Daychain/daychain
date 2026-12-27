// Where a change is, below what was pressed: on its way, waiting for a yes, or not done and why. What came of it says the
// place itself, because only it knows what that means there.

import type { Going } from "../calls"
import { NeedsYes } from "../ask/NeedsYes"
import { useWhy, Wrong } from "../start/Shape"

export function Way({ of: now, again }: { of: Going<unknown>; again?: React.ReactNode }) {
  const why = useWhy(now as { is: string; why?: never })
  if (now.is === "asks") return <NeedsYes ask={now.ask} />
  if (now.is === "unsure") return <p className="set-news" role="status">The line broke. We look whether it arrived.</p>
  if (now.is === "works") return <p className="set-news" role="status">{now.job.says || "It has begun, and goes on by itself."}</p>
  return why ? <Wrong {...why} act={again} /> : null
}
