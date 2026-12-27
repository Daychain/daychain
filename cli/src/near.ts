// What somebody meant who typed a word that is no command: a slip of the finger, a group instead of one of its commands, a space instead of the
// colon, something that is planned, or a word for what they want to do.

import { all, commandName, isBuilt, needs, waitsFor } from "../../api/operations"
import { called } from "./all"
import type { Command } from "./commands"
import { groupOf, search } from "./help"
import { closest } from "./slip"
import { Trouble, usage } from "./trouble"

const operations = new Map(all.flatMap(([name, it]) => (it.except.command === undefined ? [commandName(name), ...(it.command.short ? [it.command.short] : [])].map(word => [word, it] as const) : [])))
/** Why a command that is planned is not there. Null for every other word. */
export function notYet(typed: string): string | null {
  const it = operations.get(typed)
  return it && !isBuilt(it) ? waitsFor(it).map(id => needs[id].says).join(" ") : null
}
/** A slip of the finger never leads to a command that takes something away. */
const takesAway = ({ name }: Command): boolean => Boolean(operations.get(name)?.final) || /(?:^|:)(?:cancel|remove|delete|stop|end|revoke|forget|withdraw|decline|dismiss|refuse|reject|drop|retire|down|uninstall|finish|undo)/.test(name)

export function unknown(list: Command[], typed: string, after: string[]): Trouble {
  const later = notYet(typed), say = (next: string): Trouble => usage(`There is no command ${JSON.stringify(typed)}.`, `${next}daychain list shows every command.`)
  // Whoever types something that is planned hears what is missing, as over the API.
  if (later) return new Trouble(`daychain ${typed} is not built yet. ${later}`, "Nothing else does the same yet.")
  const [about, rest] = typed.toLowerCase().split(":"), group = list.filter(command => groupOf(command) === about), whole = after[0] === undefined ? undefined : called(list, `${typed}:${after[0]}`.toLowerCase())
  if (whole) return say(`Did you mean daychain ${whole.name}? `)
  if (group.length && rest === undefined) return say(`There ${group.length === 1 ? "is" : "are"} ${group.slice(0, 12).map(({ name }) => name).join(", ")}${group.length > 12 ? ` and ${group.length - 12} more` : ""}. daychain list ${about} says what each does. `)
  // When that is the nearest one, no other is named in its place: it would not be what they meant.
  const safe = list.filter(command => !takesAway(command)), words = safe.flatMap(({ name, short }) => (short ? [short, name] : [name])), nearest = closest(typed, list.flatMap(({ name, short }) => (short ? [short, name] : [name]))), near = nearest !== null && words.includes(nearest) ? nearest : null
  if (near) return say(`Did you mean ${near}? `)
  if (group.length) return say(`daychain list ${about} shows what there is about ${about}. `)
  const found = search(safe, [typed, ...after]).slice(0, 3)
  return say(found.length ? `${found.length === 1 ? "This is" : "These are"} about it: ${found.map(({ name, short }) => short ?? name).join(", ")}. ` : "")
}
