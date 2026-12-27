// Which skills there are, who has them, and who looked one up. A skill that
// nobody can open is a mistake in the factory's files that shows nowhere else.

import type { Crew, Millis, Role } from "../contract"
import type { Skills } from "../memory/skills"
import { part, type Book, type Place } from "./record"

export type Known = { name: string; description: string; /** Who can open it. */ roles: Role[]; loads: number; last: Millis | null; /** Why nobody can. */ problem: string | null }
export type Load = { id: number; skill: string; attempt: number; at: Millis }

/** `book` is the database with the search, which keeps who opened what. */
export function skills(o: { book: Book; crew: Crew | null; skills(): Pick<Skills, "list"> | null; roles: readonly Role[] }) {
  // Nothing was ever opened in one that is new, and then it has no such table yet.
  const kept = (): boolean => o.book.one("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'skill_load'") !== null
  return {
    list(): Known[] {
      const known = new Map<string, Known>(), seats = Object.entries(o.crew?.seats ?? {}) as [Role, Crew["seats"][Role]][]
      const add = (name: string, description: string): Known => { const found = known.get(name) ?? { name, description, roles: [], loads: 0, last: null, problem: null }; known.set(name, found); return found }
      for (const [, seat] of seats) for (const skill of seat.skills) add(skill.name, skill.description)
      for (const role of o.roles) for (const skill of o.skills()?.list(role) ?? []) add(skill.name, skill.description).roles.push(role)
      // One opened file of a skill counts for the skill.
      if (kept()) for (const { skill, loads, last } of o.book.all("SELECT CASE WHEN instr(skill, '/') THEN substr(skill, 1, instr(skill, '/') - 1) ELSE skill END skill, COUNT(*) loads, MAX(at) last FROM skill_load GROUP BY 1")) Object.assign(add(skill, ""), { loads, last })
      for (const skill of known.values()) if (!skill.roles.length) skill.problem = seats.some(([, seat]) => seat.skills.some(item => item.name === skill.name)) ? "It is given to agents that may not open it, because it does not name them. Name them in the skill." : "The factory does not have it any more. It was opened before."
      return [...known.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
    },
    loads(place: Place): Load[] {
      if (!kept()) return []
      const { where, order, value } = part("rowid", place)
      return o.book.all(`SELECT rowid id, skill, attempt, at FROM skill_load WHERE ${where} ORDER BY ${order} LIMIT ?`, value, place.limit) as Load[]
    },
  }
}
