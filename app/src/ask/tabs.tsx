// The window for a yes that has to be proven. It is there once for the whole app, whichever screen or factory asked for it. The first start brings the
// same one along, and what lies over the window is drawn once however often it is named.

import { registerOver } from "../slots"
import { OneAsk } from "../start/OneAsk"

registerOver(OneAsk)
