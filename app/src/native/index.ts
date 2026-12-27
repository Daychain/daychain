// What lies around the pages: the desktop app or the browser. Neither has to be there for a page to be drawn, so it is loaded after it.

import { inApp } from "../../../shell/ui/calls"
import { keepTitle } from "./number"

export async function begin(): Promise<void> {
  keepTitle()
  if (inApp()) return void (await (await import("../native-link")).link())
  ;(await import("./browser")).callFromBrowser()
}
