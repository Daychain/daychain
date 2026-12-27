// Agents are seats. A seat is a role plus a number ("worker-3") with a fixed name.
// Which attempt sits where is a pure function of the attempt table: taken in id order,
// an attempt gets the lowest seat of its role that is free when it starts and keeps it until it ends.

import type { Id, Millis } from "./protocol"

export type SeatInput = { id: number; role: string; started: Millis; ended: Millis | null }

export type Seat = {
  /** The agent id, "<role>-<n>". */
  agent: Id
  role: string
  /** Seat number within the role, from 1. */
  n: number
  name: string
}

// Short first names, no name used twice across roles. Workers get the longest list
// because they run side by side the most. Who really has which is given out in messages/names.ts:
// the names below are the list that it takes from when the file of a worker names nobody.
export const SHARED_NAMES: Record<string, string[]> = {
  worker: [
    "Mara", "Timo", "Iris", "Noor", "Finn", "Lena", "Otis", "Ruth", "Kian", "Vera", "Milo", "Jade",
    "Enzo", "Lila", "Omar", "Nina", "Hugo", "Zoe", "Ravi", "Elsa", "Theo", "Anya", "Cole", "Mina",
  ],
  senior: ["Ada", "Bram", "Cleo", "Dana", "Ezra", "Faye", "Gus", "Hana", "Ivo", "June", "Kai", "Lars", "Maya", "Nico", "Opal", "Pia"],
  lead: ["Quin", "Rosa", "Sven", "Tess", "Uma", "Vince", "Wren", "Xavi", "Yara", "Zane", "Alma", "Boris", "Cara", "Dirk", "Edie", "Felix"],
  reviewer: ["Greta", "Hal", "Ines", "Jonas", "Kira", "Leo", "Mabel", "Nils", "Olga", "Pavel", "Rhea", "Sami", "Tove", "Ugo", "Viola", "Wim"],
  architect: ["Yusuf", "Zelda", "Arlo", "Beth", "Cyrus", "Della", "Emil", "Freya"],
  director: ["Grace", "Henry", "Isla", "Jules"],
  designer: ["Luca", "Mona", "Ned", "Orla", "Paul", "Remy", "Suki", "Tara"],
}
const OTHER = SHARED_NAMES["other"] = ["Abel", "Bea", "Cai", "Dot", "Eli", "Fern", "Gil", "Hope"]

/** The roles that have their own list of names. */
export const NAMED_ROLES = Object.keys(SHARED_NAMES).filter(role => role !== "other")

/** The agent id of seat `n` (from 1) of a role. */
export const seatId = (role: string, n: number): Id => `${role}-${n}`

/** The fixed name of seat `n` of a role. Past the end of the list the names repeat with a number: "Mara 2". */
export function seatName(role: string, n: number): string {
  const list = SHARED_NAMES[role] ?? OTHER
  const name = list[(n - 1) % list.length]!
  const round = Math.floor((n - 1) / list.length)
  return round ? `${name} ${round + 1}` : name
}

/** The seat behind an agent id, or null when the id does not have the form "<role>-<n>". */
export function seatOf(agent: Id): Seat | null {
  const m = /^(.+)-([1-9]\d*)$/.exec(agent)
  if (!m) return null
  const role = m[1]!
  const n = Number(m[2])
  return { agent, role, n, name: seatName(role, n) }
}

/** Who holds which seat so far. Feed it attempts in id order with place(). */
export type SeatBook = {
  /** Per role, per seat (index 0 is seat 1): the attempt sitting there and when it ended, null while it runs. */
  roles: Map<string, { attempt: number; ended: Millis | null }[]>
  /** Attempt id to the seat it took. */
  taken: Map<number, { role: string; n: number }>
}

export const createSeatBook = (): SeatBook => ({ roles: new Map(), taken: new Map() })

/**
 * Seats one attempt. A new attempt takes the lowest seat of its role whose last attempt ended
 * before this one started. An attempt seen before keeps its seat and only has its end time updated.
 * Ending in the same millisecond as the next start does not free the seat: a row that was still
 * running when the next attempt was first seen must give the same answer as the finished row.
 */
export function place(book: SeatBook, a: SeatInput): Seat {
  const known = book.taken.get(a.id)
  const seats = book.roles.get(known?.role ?? a.role) ?? []
  if (known) {
    const held = seats[known.n - 1]!
    if (held.attempt === a.id) held.ended = a.ended
    return seat(known.role, known.n)
  }
  let n = seats.findIndex(s => s.ended !== null && s.ended < a.started)
  if (n < 0) n = seats.length
  seats[n] = { attempt: a.id, ended: a.ended }
  book.roles.set(a.role, seats)
  book.taken.set(a.id, { role: a.role, n: n + 1 })
  return seat(a.role, n + 1)
}

/** Seats for a whole attempt table: attempt id to seat. The order of the input does not matter. */
export function assignSeats(attempts: SeatInput[]): Map<number, Seat> {
  const book = createSeatBook()
  const out = new Map<number, Seat>()
  for (const a of [...attempts].sort((x, y) => x.id - y.id)) out.set(a.id, place(book, a))
  return out
}

const seat = (role: string, n: number): Seat => ({ agent: seatId(role, n), role, n, name: seatName(role, n) })
