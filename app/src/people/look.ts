// Looking again while somebody waits for something that no event tells: a code that is used, a program that calls. The
// factory tells when a program is let in or shut out, but not that it called, and nothing yet about people and invitations.

import { useEffect } from "react"
import { useCalls, useStatus } from "../calls"

const LOOK_MS = 3_000

/**
 * `reads.look` asks one answer again and knows no lists. A change of the same kind makes every answer on the screen that is
 * about it old, and that is what is wanted here: programs bring their requests along.
 */
const ABOUT = { invites: "invites.withdraw", programs: "programs.give" } as const

/** Reads what is on the screen about these again every three seconds, as long as `on`, the window is seen, and the factory answers. */
export function useLooking(on: boolean, about: keyof typeof ABOUT): void {
  const { reads } = useCalls()
  const away = useStatus().is === "away"
  useEffect(() => {
    if (!on || away) return
    const timer = setInterval(() => void (document.hidden || reads.changed(ABOUT[about], {})), LOOK_MS)
    return () => clearInterval(timer)
  }, [on, away, about, reads])
}
