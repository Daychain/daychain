// Who has which name. The service gives the names out, once for the whole factory. Until it did, the ones in the factory's files count, in the
// order of the seats. A seat is the address and never changes; the name is only how it is called.

import type { Crew, Id, Principal, Role } from "../contract"
import type { Store } from "../core/store"
import { programOf, ROLES } from "../core/rules"
import { oneLine } from "../text"

const KEPT = "talk.names"
/** The one who leads. Nobody writes to this seat as to a colleague: people reach him through the service, and it knows him as "quin". */
export const LEAD_SEAT = "orchestrator-1", QUIN = "quin", LEAD_NAME = "Quin"

export type Names = ReturnType<typeof createNames>

export function createNames({ store, crew }: { store: Pick<Store, "setting" | "setSetting" | "seatWorked" | "personName" | "running">; crew: Pick<Crew, "names" | "talk"> | null }) {
  const given = (): Record<Id, string> | null => { const kept = store.setting(KEPT); return kept === null ? null : (JSON.parse(kept) as Record<Id, string>) }
  const of = (seat: Id): string => {
    if (crew?.talk?.names === "roles") return seat
    if (seat === LEAD_SEAT || seat === QUIN) return given()?.[LEAD_SEAT] ?? crew?.names?.orchestrator?.[0] ?? LEAD_NAME
    const role = roleOf(seat)
    return given()?.[seat] ?? (role && crew?.names?.[role]?.[Number(/\d+$/.exec(seat)?.[0]) - 1]) ?? seat
  }
  return {
    of,
    /** How somebody is called, for whoever reads what was said. */
    ofActor: (actor: Principal): string => (actor.startsWith("agent:") ? of(actor.slice("agent:".length)) : calledBy(store, actor)),
    set: (names: Record<Id, string>): void => store.setSetting(KEPT, JSON.stringify(Object.fromEntries(Object.entries(names).map(([seat, name]) => [seat, plainName(name)])))),
    /** Whether somebody still sits there. A role that the factory no longer fills, or a seat that lost its name, is gone. */
    inTeam(seat: Id): boolean {
      const role = roleOf(seat), names = given()
      if (!role || role === "orchestrator") return false
      if (names) return Object.hasOwn(names, seat) || store.running().some(attempt => attempt.seat === seat)
      return store.seatWorked(seat) || Number(/\d+$/.exec(seat)![0]) <= Math.max(1, crew?.names?.[role]?.length ?? 0)
    },
    /** The seat with this name, or this seat. Two people never have one name at the same time. */
    seatOf(name: string, among: Id[]): Id | null {
      const plain = (text: string): string => text.trim().toLowerCase(), wanted = plain(name).replace(/^agent:/, "")
      return among.find(seat => seat === wanted) ?? among.find(seat => plain(of(seat)) === wanted) ?? null
    },
  }
}

/** A person, or a program with the person it works for, by the name that the service used last. */
export function calledBy(store: Pick<Store, "personName">, actor: Principal): string {
  const outside = programOf(actor), name = (id: string): string => plainName(store.personName(id) ?? id)
  if (outside) return `${plainName(store.personName(`${outside.program}.for.${outside.person}`) ?? outside.program)} for ${name(outside.person)}`
  return actor.startsWith("person:") ? name(actor.slice("person:".length)) : actor
}

export const roleOf = (seat: Id): Role | null => { const role = /^([a-z_]+)-[1-9]\d{0,5}$/.exec(seat)?.[1]; return role && (ROLES as readonly string[]).includes(role) ? (role as Role) : null }

/** A name goes in front of every line of its owner, so nothing in it may look like a mark, a bracket or the end of a name. */
export const plainName = (name: string): string => oneLine(name.replace(/[[\]<>:`"\n\r]/g, " "), 60) || "Somebody"
