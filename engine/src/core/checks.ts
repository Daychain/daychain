// A check of the project that somebody wants to see run by itself: on the
// branch as it is, or on the change of one task. It uses no model and changes
// nothing, and what comes out says nothing about whether a change may go in.
// Here it is only asked for. run/asked.ts runs it.

import type { ActionResult, EngineAction, Principal, Profile } from "../contract"
import { oneLine } from "../text"
import { done, refuse } from "./flow"
import type { Hands } from "./hands"
import type { Outside } from "./holds"
import { isText } from "./rules"
import { heldFor } from "./state"

/** So many may wait. More than that is somebody who asks without looking. */
const MOST = 20

export function createChecks({ store, flow }: Pick<Hands, "store" | "flow">, { profile, outside }: { profile: Profile; outside?: Outside | undefined }) {
  function run({ name, task: id = null }: Extract<EngineAction, { kind: "check.run" }>, actor: Principal): ActionResult {
    const { checks } = profile.recipe, names = Object.keys(checks)
    if (!isText(name, 200) || !Object.hasOwn(checks, name)) return refuse(names.length ? `The project has no check called ${oneLine(String(name), 80)}. There are: ${names.join(", ")}.` : "The project has no checks.")
    const task = id === null ? null : store.task(String(id))
    if (id !== null && !task) return refuse(`There is no task ${String(id)}.`)
    if (task?.status === "done") return refuse(`${task.id} is merged, so the branch holds its work. Run the check without naming a task.`)
    if (task && !store.change(task.id, "code") && !store.change(task.id, "tests")) return refuse(`${task.id} has no change yet that a check could look at.`)
    const open = store.openChecks(), same = open.find(run => run.state === "waiting" && run.name === name && run.task === (task?.id ?? null))
    if (same) return done(`That check waits already and runs as soon as there is room.`, same.id)
    const held = heldFor(store, flow, outside)
    if (held) return refuse(`Nothing starts now: ${held.why}`)
    if (open.length >= MOST) return refuse(`${open.length} checks wait already. Wait until some of them are done.`)
    return done(`The check "${name}" runs on ${task ? `the change of ${task.id}` : `the branch ${profile.branch}`} as soon as there is room.`, store.askCheck(name, task?.id ?? null, actor))
  }
  return { run }
}
