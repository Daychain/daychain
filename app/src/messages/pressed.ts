// What to say when something was pressed: nothing while all is well, because then the thing itself has changed.

import { useName } from "../ask/name"
import { wordsOf } from "../calls"
import type { Going } from "../calls/index"
import { say } from "../ui"

export function useSay(): (sent: Going<unknown>, done: string) => boolean {
  const factory = useName()
  return (sent, done) => {
    if (sent.is === "done") {
      if (done) say(done)
      return true
    }
    if (sent.is === "no" || sent.is === "lost") {
      const { what, now } = wordsOf(sent.why, factory)
      say([what, now].filter(Boolean).join(" "))
    }
    return false
  }
}
