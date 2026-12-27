// Work that waits because a person said so. For the scheduler, so that nobody else begins it in the meantime.

import type { Id, Principal } from "../contract"
import type { Store } from "../core/store"
import { calledBy } from "./names"

/** Tasks, or goals with a step of their own, and why each waits. Also when the session that was held is gone. */
export function heldWork(store: Pick<Store, "holds" | "attempt" | "personName">): Map<Id, string> {
  const found = new Map<Id, string>()
  for (const hold of store.holds()) {
    const attempt = store.attempt(hold.attempt)!
    if (hold.state === "put-down" || attempt.outcome !== "running") found.set(hold.task ?? attempt.goal, `${calledBy(store, hold.by as Principal)} asked to wait. It begins again when somebody lets it go on.`)
  }
  return found
}
