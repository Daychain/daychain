// The people of a factory in words: what a role means, which devices are theirs, and who can be asked about what.

import type { Role } from "@protocol"
import type { Input, Item } from "../calls"

export type Person = Item<"people.list">
export type Device = Item<"devices.list">
export type Invite = Item<"invites.list">
export type About = Input<"people.assign">["about"]

export const ROLES: readonly { id: Role; name: string; does: string; says: string; you: string }[] = [
  { id: "viewer", name: "Viewer", does: "Looks", says: "Reads everything and changes nothing.", you: "You read everything and change nothing." },
  { id: "member", name: "Member", does: "Gives work, talks, answers what is about direction", says: "Gives work, talks, and answers what is about direction.", you: "You give work, talk, and answer what is about direction." },
  { id: "owner", name: "Owner", does: "Decides everything", says: "Decides everything: money, going live, keys, and who is in.", you: "You decide everything: money, going live, keys, and who is in." },
]
export const roleIs = (role: Role): (typeof ROLES)[number] => ROLES.find(({ id }) => id === role) ?? ROLES[0]!

/** Who may do what, as the design has it. A dash of a column is the word "No". */
export const MAY: readonly (readonly [string, owner: boolean, member: boolean, viewer: boolean])[] = [
  ["See the work and the talk", true, true, true],
  ["Wish, talk, point, report", true, true, false],
  ["Answer about direction", true, true, false],
  ["Going live, money, law, data", true, false, false],
  ["Keys, protection, people", true, false, false],
]

export const ABOUT: readonly { id: About; name: string; says: string }[] = [
  { id: "direction", name: "Direction", says: "What the product should be." },
  { id: "release", name: "Going live", says: "Whether a version goes to your customers." },
  { id: "spend_limit", name: "Money", says: "When a limit is reached." },
  { id: "promise", name: "Promises", says: "What your customers were told." },
  { id: "legal", name: "Law", says: "Terms, licences and rights." },
  { id: "data_policy", name: "Data of people", says: "What is kept about somebody, and where." },
  { id: "security_lowered", name: "Protection", says: "When something would become less safe." },
]

/** Both of a name: "Anna", for a sentence about Anna Berg. */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name

/** The list of names in a sentence: "Anna, Ben and 3 more". One more than fits is said by its name, and never as "1 more". */
export function sayNames(names: readonly string[], most = 2): string {
  if (names.length <= most + 1) return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
  return `${names.slice(0, most).join(", ")} and ${names.length - most} more`
}

/** Signed in, and not over. */
export const isIn = (device: Pick<Device, "signedOut" | "ends">, now: number): boolean => device.signedOut === null && device.ends > now

/** "Decides everything. This Mac, Phone of Anna and Codex". `short` leaves out what the role means: thirty times the same helps nobody. */
export function sayPerson(person: Person, devices: readonly Device[], programs: readonly { name: string }[], { own, here, short }: { own: string | null; here: string; short: boolean }): string {
  const names = [...devices].sort((a, b) => Number(b.id === own) - Number(a.id === own) || (b.used ?? 0) - (a.used ?? 0)).map((device) => (device.id === own ? here : device.name))
  const all = [...names, ...programs.map(({ name }) => name.replace(` for ${person.name}`, ""))]
  return [short && all.length ? "" : roleIs(person.role).does, sayNames(all)].filter(Boolean).join(". ")
}

/** Whom an invite is for, without the long part about the role: the page says that in its own words. */
export const forWhom = ({ for: whom }: Pick<Invite, "for">): string => whom.replace(/: can .*$/, "")
/** Whether it is a further device and no new person. */
export const isDevice = ({ for: whom }: Pick<Invite, "for">): boolean => /^A further device of /.test(whom)

/** The field of a person that says what they are in single projects. Older factories do not have it. */
export type InProject = { project: string; role: Role }
export function projectsOf(person: Person): InProject[] | null {
  const { projects } = person as { projects?: unknown }
  return Array.isArray(projects) ? projects.filter((each): each is InProject => typeof each?.project === "string" && ROLES.some(({ id }) => id === each.role)) : null
}
/** The same for what somebody was named for. */
export function decidesOf(person: Person): About[] | null {
  const { decides } = person as { decides?: unknown }
  return Array.isArray(decides) ? ABOUT.map(({ id }) => id).filter((id) => decides.includes(id)) : null
}
/** Whether an operation of this factory takes a field that the app was not built with. It is read from the factory itself. */
export const takes = (form: unknown, field: string): boolean => {
  const { properties } = (form ?? {}) as { properties?: Record<string, unknown> }
  return !!properties && Object.hasOwn(properties, field)
}
