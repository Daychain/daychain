// "Stop", "wait": the result of a colleague's next tool call does not come back until a person says how to go on. Nothing is lost by that, and
// a model that waits costs nothing. After ten minutes the work is put down: the attempt ends as stopped, and the task begins again from its text
// when somebody lets it go on. That stays so when the engine stops in between.

import type { ActionResult, Id, Millis, Principal } from "../contract"
import type { CoreKernel, Store } from "../core"
import { done, onlyPerson, refuse } from "../core/flow"
import type { Later } from "../core/hands"
import { sameActor, whoIs } from "../core/rules"
import type { Clock } from "../tools/clock"
import { redact } from "../secrets"
import type { Names } from "./names"
import { TALK_LIMITS, type Hold } from "./types"

const LOOK_MS = 250

export type Holds = ReturnType<typeof createHolds>

export function createHolds({ store, clock, names, kernel }: { store: Store; clock: Clock; names: Names; kernel(): Pick<CoreKernel, "putDown"> }) {
  /** What a person says to whoever is let go, until she has it. */
  const words = new Map<number, { by: Principal; words: string; ms: Millis }>()
  /** Time that sessions waited. Nobody may count it as theirs. */
  const waited = new Map<number, Millis>(), since = new Map<number, Millis>()
  const of = (attempt: number): Hold | null => store.holds().find(hold => hold.attempt === attempt) ?? null
  const nameOf = (by: string): string => names.ofActor(by as Principal)

  /** Ends the ones that took too long, and those whose session is gone. The wish to wait is still there then, and holds the task. */
  function look(): void {
    for (const hold of store.holds()) {
      const task = hold.task ? store.task(hold.task) : null, attempt = store.attempt(hold.attempt)!, over = task ? task.status === "done" || task.status === "canceled" : ["canceled", "done"].includes(store.goal(attempt.goal)!.state)
      if (over) store.endHold(hold.attempt)
      else if (hold.state === "held" && attempt.outcome !== "running") store.putDown(hold.attempt)
      else if (hold.state === "held" && clock.now() >= hold.until) {
        store.putDown(hold.attempt)
        kernel().putDown(hold.attempt, `${nameOf(hold.by)} asked to wait. ${names.of(hold.seat)} waited ten minutes and put the work down. It begins again when somebody lets it go on`)
      }
    }
  }

  return {
    of, look,
    /** In the transaction of whoever calls. Work that is held already stays as it is. */
    put(attempt: number, by: Principal, turn: Id | null): ActionResult {
      const found = Number.isSafeInteger(attempt) ? store.attempt(attempt) : null
      if (found?.outcome !== "running") return refuse(`Attempt ${String(attempt)} is not running, so there is nothing to hold.`)
      if (of(attempt)) return done(`${names.of(found.seat)} waits already.`, String(attempt))
      store.putHold({ attempt, seat: found.seat, task: found.task, state: "held", by, turn, until: clock.now() + TALK_LIMITS.holdMs }, found.goal)
      store.event("attempt", attempt, `${names.of(found.seat)} waits, because ${nameOf(by)} asked for it`)
      return done(`${names.of(found.seat)} waits at the next step.`, String(attempt))
    },
    release(attempt: number, by: Principal, said: string, later: Later): ActionResult {
      const hold = Number.isSafeInteger(attempt) ? of(attempt) : null, name = hold && names.of(hold.seat)
      if (!hold) return done("Nothing waits there any more.", String(attempt))
      // A program lets go what it held itself. What a person stopped, a person starts again.
      if (whoIs(by) === "program" && !sameActor(hold.by as Principal, by)) return onlyPerson(`${nameOf(hold.by)} asked ${name} to wait, so a person says when it goes on.`)
      store.endHold(attempt)
      // Whoever works on it next reads it as well.
      if (said) store.addMessage({ from: by, to: [`agent:${hold.seat}`], task: hold.task, kind: "notice", body: said })
      if (hold.state === "held") later.push(async () => void words.set(attempt, { by, words: redact(said), ms: clock.now() - hold.since }))
      store.event("attempt", attempt, `${name} goes on, because ${nameOf(by)} said so`)
      return done(hold.state === "held" ? `${name} goes on.` : `The work begins again.`, String(attempt))
    },
    /** Comes back when the session may go on, with what was said to it. */
    async wait(attempt: number, alive: () => boolean): Promise<{ by: Principal; words: string; ms: Millis } | null> {
      if (of(attempt)?.state === "held") {
        const from = since.get(attempt) ?? clock.now()
        since.set(attempt, from)
        while (alive() && of(attempt)?.state === "held") await new Promise<void>(resolve => clock.after(LOOK_MS, resolve))
        // Two calls at once wait together, and that counts once.
        if (since.delete(attempt)) waited.set(attempt, (waited.get(attempt) ?? 0) + clock.now() - from)
      }
      const said = words.get(attempt) ?? null
      words.delete(attempt)
      return said
    },
    waited: (attempt: number): Millis => (waited.get(attempt) ?? 0) + (since.has(attempt) ? clock.now() - since.get(attempt)! : 0),
    forget(attempt: number): void { words.delete(attempt); waited.delete(attempt); since.delete(attempt) },
  }
}
