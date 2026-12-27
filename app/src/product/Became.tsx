// What became of something that was pressed. As everywhere in the app, but without what the service says for a terminal.

import type { Going } from "../calls"
import { Way } from "../settings/Way"
import { useWhy, Wrong } from "../start/Shape"
import { withoutCommands } from "./said"

export function Became({ of: now }: { of: Going<unknown> }) {
  const why = useWhy(now as { is: string; why?: never })
  return why ? <Wrong what={withoutCommands(why.what) || "It was not done."} now={why.now} /> : <Way of={now} />
}
