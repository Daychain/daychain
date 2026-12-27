// What this person can do in this factory now. The service says it: `me.get` for the person, and `can` of `projects.get` for
// what the project's engine is able to. A screen asks before it draws a button.

import type { Role } from "@protocol"
import { RANK } from "../factory"
import { wayOf, type Name, type Output, type Status } from "./line"
import type { Got } from "./read"

/**
 *   yes      draw it                                         no    the factory cannot do this: draw nothing
 *   role     somebody with more rights can: say who          away  off, with the reason, until the factory answers again
 *   unknown  the factory has not said yet: draw nothing yet
 */
export type Can = "yes" | "no" | "role" | "away" | "unknown"

export function canOf(name: Name, line: Status, me: Got<Output<"me.get">>, project: Got<Output<"projects.get">> | null): Can {
  if (project?.is === "failed" || me.is === "failed") return line.is === "away" ? "away" : "no"
  if (project?.data && !project.data.can.includes(name)) return "no"
  if (!me.data || (project && !project.data)) return "unknown"
  const { role } = wayOf(name)
  if (RANK[me.data.person.role as Role] < RANK[role]) return "role"
  // It is in none of the two lists when this factory is older than the app.
  if (!me.data.may.includes(name) && !me.data.asks.includes(name)) return "no"
  return line.is === "away" ? "away" : "yes"
}

/** Whether a person has to say yes to it in a window of its own. */
export const needsYes = (name: Name, me: Got<Output<"me.get">>): boolean => !!me.data?.asks.includes(name)
