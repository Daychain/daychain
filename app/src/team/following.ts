// "Follow": who works now, side by side. The panes of an arrangement belong to one project, so it is the one you are in
// when somebody works there, and else the one where most happens. The names come from `agents.list`, as everywhere; only a
// service from before that call names them by its own record.

import { READY } from "../bench/layouts"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { dataOf } from "../state"

const FOLLOW = READY.find(({ id }) => id === "follow")!

/** Arranges the panes around those who work now. False: it is not known who works, or nobody does. */
export async function followWork(factory: Factory): Promise<boolean> {
  const calls = callsOf(factory)
  const here = factory.bench.store.get().ws
  const status = await calls.ask("factory.status", {})
  const [busiest] = status.got === "data" ? status.data.projects.filter((each) => each.working > 0).sort((a, b) => Number(b.id === here) - Number(a.id === here) || b.working - a.working) : []
  let project = here
  let working: string[] = []
  if (busiest?.can.includes("agents.list")) {
    const agents = await calls.ask("agents.list", { project: busiest.id, limit: 200 })
    project = busiest.id
    working = agents.got === "data" ? agents.data.items.filter(({ state }) => state === "working").map(({ id }) => id) : []
  } else working = (dataOf(factory.app.get(), here)?.agents ?? []).filter(({ state }) => state !== "idle").sort((a, b) => b.since - a.since).map(({ id }) => id)
  if (!working.length) return false
  factory.bench.enter(project)
  factory.bench.apply({ ...FOLLOW, make: (around) => FOLLOW.make({ ...around, working }) })
  return true
}
