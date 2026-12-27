// What somebody may do: the role in the factory, the role in one project, the most that one sign-in may do, and who answers which kind of decision.
// Pure functions. The engine has its own rule about what may reach a person at all, and it is used here as it is.

import { DECIDED_BY, type HumanClass } from "../../../shell/connect/contract/client-contract"
import { forPerson } from "../../../engine/src/core/rules"
import type { Attention, DecisionClass, Id, Role } from "../protocol"

export const ROLES: Role[] = ["viewer", "member", "owner"]
export const HUMAN: HumanClass[] = Object.keys(DECIDED_BY) as HumanClass[]

/** True when somebody with `role` may use something that needs `needed`. */
export const allows = (role: Role, needed: Role): boolean => ROLES.indexOf(role) >= ROLES.indexOf(needed)
export const lower = (a: Role, b: Role): Role => (ROLES.indexOf(a) <= ROLES.indexOf(b) ? a : b)
export const higher = (a: Role, b: Role): Role => (ROLES.indexOf(a) >= ROLES.indexOf(b) ? a : b)

/** The role in one project. An owner of the factory is an owner everywhere: otherwise nobody could put a mistake right. */
export const roleIn = (inFactory: Role, inProject: Role | null): Role => (inFactory === "owner" || inProject === null ? inFactory : inProject)

/** The words that policy.ts adds to a question that fitted no rule. It may be about money or law, so an owner answers it. */
export const UNPLACED = "This question did not fit a known kind"

export type Asked = Pick<Attention, "class" | "body"> & { needs?: Role | null }
/** Whether this is something a person decides at all. Everything else is settled by agents, or it is trouble that nobody can decide. */
export const isHuman = (kind: DecisionClass): kind is HumanClass => forPerson(kind) && kind in DECIDED_BY
/** The lowest role for this one item. Whoever made it can ask for more than its kind does, and never for less. */
export function needs(item: Asked): Role {
  const usual = isHuman(item.class) ? DECIDED_BY[item.class] : "owner"
  return higher(item.class === "direction" && item.body.includes(UNPLACED) ? "owner" : usual, item.needs ?? "viewer")
}

/**
 * What is known about whose turn it is. `kind`: who was named for this kind of decision. `item`: whom this one question was given to, and `right`:
 * whether an owner did that, because only an owner can give a right that somebody does not have. Only people who are here and may work.
 */
export type Named = { kind: Id[]; item: Id | null; right: boolean }

/**
 * Whether this person may answer. An owner always may, so that nothing waits for somebody who is away. Somebody who was named for a kind may answer it
 * in place of an owner. A viewer only looks, whatever else is set. A question of direction that was lifted to an owner, because no rule could place it
 * or because it changes what every agent is told, stays with an owner: whoever was named for direction was not named for that.
 */
export function mayAnswer(person: { id: Id; role: Role }, item: Asked, named: Named): boolean {
  if (!isHuman(item.class) || !allows(person.role, "member")) return false
  if (allows(person.role, "owner") || (named.right && named.item === person.id)) return true
  const least = needs(item)
  if (item.class === "direction" && least === "owner") return false
  return named.kind.length ? named.kind.includes(person.id) : allows(person.role, least)
}
