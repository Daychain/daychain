// Holding one goal, and letting it go on. The rest of the project goes on either way.

import type { Id } from "@protocol"
import { nameIn } from "../ask/name"
import { callsOf, wordsOf } from "../calls"
import type { Factory } from "../factory"
import { say } from "../ui"

export async function holdGoal(factory: Factory, project: Id, goal: Id, pause: boolean): Promise<void> {
  let sent = await callsOf(factory).change(pause ? "goals.pause" : "goals.resume", { project, goal }, { says: pause ? "pausing this goal" : "letting this goal go on" })
  if (sent.got === "unsure") sent = await sent.end
  if (sent.got === "data") return say(pause ? "This goal is paused" : "This goal goes on")
  if ("why" in sent) say(wordsOf(sent.why, nameIn(factory)).what)
}
