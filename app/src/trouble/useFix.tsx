import { callsOf, useCan, useChange, wordsOf } from "../calls"
import { useName } from "../ask/name"
import { useFactory } from "../here"
import { SAY } from "../words"
import type { Fix, Page } from "./words"

/** How the pages are opened that take a trouble away. One that is not given has no button. */
export type Ways = Partial<Record<Page, () => void>>

type Button = { name: string; run: () => void; busy: boolean }

/**
 * The one button of a trouble. When the page that puts it right is not there, or this person may not start a part again,
 * it asks the factory how it is now: that can always be done, and a button never promises more than it does.
 */
export function useFix(fix: Fix, ways: Ways = {}): { button: Button; went: string } {
  const factory = useFactory()
  const name = useName()
  const can = useCan("factory.restart")
  const again = useChange("factory.restart")
  const ask: Button = { name: SAY.tryAgain, run: () => (factory.tryAgain(), callsOf(factory).tryNow()), busy: false }
  const went = again.now.is === "works" ? "It is being started." : again.now.is === "done" ? "It runs again." : again.now.is === "no" || again.now.is === "lost" ? Object.values(wordsOf(again.now.why, name)).filter(Boolean).join(" ") : again.now.is === "asks" ? "It waits for your yes." : ""
  if (fix.is === "page") {
    const open = ways[fix.page]
    return { button: open ? { name: fix.name, run: open, busy: false } : ask, went }
  }
  if (fix.is === "restart" && can === "yes") return { button: { name: fix.name, run: () => void again.send({ part: fix.part }, { says: "that it starts again" }), busy: again.busy }, went }
  return { button: ask, went }
}
