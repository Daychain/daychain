// The two holds that come from outside the engine: "update" and "restored". Each is a file of that name in the data folder,
// so that it can be put on and lifted also when the service does not answer or does not run, and so that putting older
// databases back never changes it. linux/README.md says what the service does with them.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import type { HoldForWork, Places } from "../contract"
import { flush, remove } from "./files"
import { onComputer } from "./way-back"

export const HOLDS = "holds"
/**
 * What ends "restored": the button of the app, and what does the same without it. In a terminal of a server nobody is signed in yet, so
 * that comes first there. The app leaves out the sentences that name a command, so the first one stands by itself.
 */
export function goOn(where: Places): string {
  const short = basename(where.data)
  const typed = onComputer(where) ? "To do it in a terminal: daychain resume --lifts restored."
    : `To do it in a terminal of this server, sign in there first: get a code with sudo daychain server:invite --factory ${short}, give it to sudo daychain sign-in --at ${short}, and then type sudo daychain resume --at ${short} --lifts restored.`
  return `Nothing starts until an owner presses Go on in the app. ${typed}`
}

export function hold(live: string, reason: HoldForWork): void {
  const folder = join(live, HOLDS)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(join(folder, reason), "")
  flush(folder)
  flush(live)
}

export function release(live: string, reason: HoldForWork): void {
  const folder = join(live, HOLDS)
  remove(join(folder, reason))
  if (existsSync(folder)) flush(folder)
}
