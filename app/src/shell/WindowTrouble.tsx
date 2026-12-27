import { slotOf } from "../slots"

/** The one line under the top bar. The screens for trouble bring it, and it draws nothing when all is well. */
export function WindowTrouble() {
  const Line = slotOf("line")
  return Line ? <Line /> : null
}
