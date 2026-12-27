import { expect, test } from "bun:test"
import { NAMED_ROLES, assignSeats, createSeatBook, place, seatId, seatName, seatOf, type SeatInput } from "../src/team"

const a = (id: number, role: string, started: number, ended: number | null): SeatInput => ({ id, role, started, ended })

test("an attempt takes the lowest free seat of its role and keeps it until it ends", () => {
  const seats = assignSeats([
    a(1, "worker", 0, 100), // seat 1
    a(2, "worker", 10, 50), // overlaps 1 → seat 2
    a(3, "worker", 20, null), // overlaps both → seat 3
    a(4, "worker", 60, 90), // seat 2 is free again (ended 50 < 60), seat 1 is not
    a(5, "worker", 120, 130), // seat 1 is free again
    a(6, "reviewer", 30, 40), // other role, own seats
    a(7, "worker", 125, 140), // 1 taken by 5, 2 free (ended 90)
  ])
  expect([...seats.values()].map(s => s.agent)).toEqual(["worker-1", "worker-2", "worker-3", "worker-2", "worker-1", "reviewer-1", "worker-2"])
  expect(seats.get(1)!.name).toBe(seatName("worker", 1))
  expect(seats.get(6)).toEqual({ agent: "reviewer-1", role: "reviewer", n: 1, name: seatName("reviewer", 1) })
})

test("ending in the same millisecond as the next start does not free the seat", () => {
  const seats = assignSeats([a(1, "lead", 0, 100), a(2, "lead", 100, 200), a(3, "lead", 201, 300)])
  expect([...seats.values()].map(s => s.n)).toEqual([1, 2, 1])
})

test("the order of the input does not matter", () => {
  const table = [a(1, "worker", 0, 100), a(2, "worker", 10, 50), a(3, "worker", 60, null), a(4, "senior", 5, 8)]
  expect(assignSeats([...table].reverse())).toEqual(assignSeats(table))
})

test("seating attempts as they arrive gives the same seats as recomputing from the finished table", () => {
  // A small random history: attempts start in id order and run for random lengths.
  let seed = 42
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const roles = ["worker", "worker", "worker", "senior", "reviewer"]
  const final: SeatInput[] = []
  let t = 0
  for (let id = 1; id <= 400; id++) {
    t += Math.floor(rand() * 40)
    final.push(a(id, roles[Math.floor(rand() * roles.length)]!, t, t + 1 + Math.floor(rand() * 200)))
  }

  // Live: each attempt is first seen running, and every attempt still running is read again each step.
  const book = createSeatBook()
  const live = new Map<number, string>()
  for (const attempt of final) {
    for (const earlier of final)
      if (earlier.id < attempt.id && earlier.ended! <= attempt.started && live.has(earlier.id)) place(book, earlier)
    live.set(attempt.id, place(book, { ...attempt, ended: null }).agent)
  }
  for (const attempt of final) expect(place(book, attempt).agent).toBe(live.get(attempt.id)!)

  const recomputed = assignSeats(final)
  for (const attempt of final) expect(recomputed.get(attempt.id)!.agent).toBe(live.get(attempt.id)!)
  // And sixteen workers side by side get sixteen different seats.
  const wide = assignSeats(Array.from({ length: 16 }, (_, i) => a(i + 1, "worker", i, null)))
  expect(new Set([...wide.values()].map(s => s.name)).size).toBe(16)
})

test("names are fixed, human and never shared between seats", () => {
  const all = new Set<string>()
  let count = 0
  for (const role of [...NAMED_ROLES, "something-else"])
    for (let n = 1; n <= (role === "worker" ? 24 : 4); n++) {
      const name = seatName(role, n)
      expect(name).toMatch(/^[A-Z][a-z]+$/)
      all.add(name)
      count++
    }
  expect(all.size).toBe(count)
  expect(seatName("worker", 25)).toBe(`${seatName("worker", 1)} 2`)
  expect(seatName("worker", 3)).toBe(seatName("worker", 3))
})

test("an agent id can be read back into its seat", () => {
  expect(seatOf(seatId("worker", 3))).toEqual({ agent: "worker-3", role: "worker", n: 3, name: seatName("worker", 3) })
  expect(seatOf("system")).toBeNull()
  expect(seatOf("worker-0")).toBeNull()
})
