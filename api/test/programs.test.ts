// Programs from outside: their sign-ins, what they used, and what they began.

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ACCESS_MS, type Grant, type Who } from "../contract"
import { createPrograms, type Cost, type Programs } from "../src/programs"
import { openApiStore, type ApiStore } from "../src/store"

const DAY = 86_400_000, anna: Who = { id: "anna", name: "Anna", role: "owner" }, NOON = new Date(2026, 11, 20, 12).getTime()
let folder = "", store: ApiStore, programs: Programs, time = 0, costs: { goals: Cost[]; tasks: Cost[] }, people: Who[], looks = 0
const grant = (over: Partial<Grant> = {}): Grant => ({ role: "member", may: ["work"], projects: null, limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 3, callsPerMinute: 3, hours: null }, ends: time + 90 * DAY, ...over })
const open = (): Programs => createPrograms({ store, now: () => time, person: id => people.find(person => person.id === id) ?? null, costs: async () => { looks++; return costs } })
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "dcp-")); store = openApiStore(join(folder, "api.db")); time = NOON; costs = { goals: [], tasks: [] }; people = [anna]; looks = 0; programs = open() })
afterEach(() => { store.close(); rmSync(folder, { recursive: true, force: true }) })
const make = (over: Partial<Grant> = {}): string => programs.make({ kind: "claude-code", person: anna, grant: grant(over) }).id
const goal = (id: string, usd: number, isOpen = true): Cost => ({ id, usd, open: isOpen, goal: null })

test("each has a name of its own, and only the digest of a sign-in is kept", () => {
  expect([make(), make(), programs.make({ kind: "script", name: "Nächtlicher Bericht", person: anna, grant: grant() }).id]).toEqual(["claude-code-anna", "claude-code-anna-2", "nachtlicher-bericht"])
  const token = programs.key("claude-code-anna")
  expect(programs.byToken(token)).toMatchObject({ id: "claude-code-anna" })
  expect(JSON.stringify(store.all("SELECT * FROM sign"))).not.toContain(token.slice(4))
  for (const wrong of ["", "dcp_", `${token}x`, token.replace(/.$/, "_"), token.toUpperCase()]) expect(programs.byToken(wrong)).toBeNull()
})
test("a new sign-in lets the old one go on for a moment, and no longer than the rights", () => {
  const id = make({ ends: time + 5 * 60_000 }), first = programs.key(id), second = programs.key(id, 10 * 60_000)
  expect([programs.byToken(first)?.id, programs.byToken(second)?.id]).toEqual([id, id])
  time += 5 * 60_000
  expect([programs.byToken(first), programs.byToken(second)]).toEqual([null, null])
  expect(programs.get(id)!.state).toBe("ended")
})
test("shut out for now, for good, and when the person is gone", () => {
  const id = make(), token = programs.key(id)
  expect(programs.stop(id, false).state).toBe("off")
  expect(programs.start(id).state).toBe("on")
  expect(programs.byToken(token)?.id).toBe(id)
  people = []
  expect(programs.get(id)!.state).toBe("ended")
  people = [anna]
  programs.stop(id, true)
  expect(programs.byToken(token)).toBeNull()
  expect(() => programs.start(id)).toThrow("for good")
})
test("a short sign-in is renewed once, and a used one that comes back ends them all", () => {
  const id = make(), first = programs.give(id, { client: "claude", resource: "https://f/mcp", renew: true })
  expect(first.ends).toBe(time + ACCESS_MS)
  expect(programs.byToken(first.renew!)).toBeNull()
  expect(programs.renew(first.renew!, "somebody-else")).toBeNull()
  const second = programs.renew(first.renew!, "claude")!
  expect([programs.byToken(first.access), programs.byToken(second.access)?.id]).toEqual([null, id])
  expect(programs.renew(first.renew!, "claude")).toBeNull()
  expect([programs.byToken(second.access), programs.renew(second.renew!, "claude")]).toEqual([null, null])
  const work = programs.give(id, { client: "github", resource: "https://f/mcp", renew: false })
  expect(work.renew).toBeNull()
  time += ACCESS_MS
  expect(programs.byToken(work.access)).toBeNull()
  const last = programs.give(id, { client: "claude", resource: "https://f/mcp", renew: true })
  programs.end(last.renew!)
  expect([programs.byToken(last.access), programs.renew(last.renew!, "claude")]).toEqual([null, null])
})
test("what it may be given has to fit", () => {
  const fault = (over: Partial<Grant>): string | undefined => programs.fault(grant(over), { ...anna, role: "member" })?.at
  expect(fault({})).toBeUndefined()
  expect([fault({ role: "owner" }), fault({ ends: time }), fault({ ends: time + 400 * DAY }), fault({ may: ["work", "no.such"] }), fault({ may: ["asks.settle"] })]).toEqual(["grant.role", "grant.ends", "grant.ends", "grant.may[1]", "grant.may[0]"])
})
test("calls in a minute, and the number of a day", () => {
  const id = make()
  expect([programs.count(id, "a 1"), programs.count(id, "a 1"), programs.count(id, null)]).toEqual([null, null, null])
  expect(programs.count(id, null)).toBe(60)
  time += 60_000
  expect(programs.count(id, null)).toBeNull()
  expect(programs.get(id)).toMatchObject({ says: "a 1", usedToday: { calls: 4 } })
  time += DAY
  expect(programs.get(id)!.usedToday.calls).toBe(0)
})
test("the money of a day: what was spent, what open goals can still use, and what is just being asked", async () => {
  const id = make()
  programs.began(id, { project: "p", kind: "goal", id: "G1", budget: 5, cost: 0 })
  costs.goals = [goal("G1", 3)]
  await programs.look(id)
  expect(programs.get(id)!.usedToday).toMatchObject({ usd: 3, goals: 1 })
  // 10 less 3 spent less 2 that G1 may still use.
  expect(programs.budget(id)).toBe(5)
  expect(() => programs.book(id, { goals: 1, usd: 5.5 })).toThrow("one goal")
  const held = programs.book(id, { goals: 1, usd: 4 })
  expect(() => programs.book(id, { goals: 1, usd: 2 })).toThrow("a day")
  held.free()
  held.free()
  programs.book(id, { goals: 1, usd: 5 }).free()
  // Done for less than it was given: the rest is free again.
  costs.goals = [goal("G1", 3.5, false)]
  time += 61_000
  await programs.look(id)
  expect(programs.budget(id)).toBe(5)
  programs.book(id, { goals: 1, usd: 5 }).free()
})
test("a new day begins at nothing, also for a goal that goes on", async () => {
  const id = make()
  programs.began(id, { project: "p", kind: "goal", id: "G1", budget: null, cost: 0 })
  costs.goals = [goal("G1", 9.99)]
  await programs.look(id)
  expect(programs.budget(id)).toBe(0.01)
  time += DAY
  expect(programs.get(id)!.usedToday.usd).toBe(0)
  costs.goals = [goal("G1", 12)]
  await programs.look(id)
  expect(programs.get(id)!.usedToday.usd).toBeCloseTo(2.01)
  costs.goals = [goal("G1", 21)]
  time += 61_000
  await programs.look(id)
  expect(() => programs.book(id, { goals: 0, usd: null })).toThrow("has cost")
})
test("what it began is known after a restart, and many calls look only once", async () => {
  const id = make()
  programs.began(id, { project: "p", kind: "goal", id: "G1", budget: 5, cost: 0 })
  programs = open()
  await Promise.all(Array.from({ length: 10 }, () => programs.look(id)))
  expect(looks).toBe(1)
  expect([programs.mine(id, "p", "goal", "G1"), programs.mine(id, "p", "goal", "G2"), programs.mine(id, "q", "goal", "G1")]).toEqual([true, false, false])
})
test("a workflow is found by its repository, its file and its branch", () => {
  programs.make({ kind: "action", person: anna, grant: grant(), trusts: { repository: "Garden/Shop", workflow: "factory.yml", branch: "main" } })
  const is = (repository: string, workflow: string, branch: string | null): boolean => programs.trusted({ repository, workflow, branch }) !== null
  expect([is("garden/shop", "factory.yml", "main"), is("garden/shop", "factory.yml", "other"), is("garden/shop", "factory.yml", null), is("garden/shop", "evil.yml", "main"), is("other/shop", "factory.yml", "main")]).toEqual([true, false, false, false, false])
})
