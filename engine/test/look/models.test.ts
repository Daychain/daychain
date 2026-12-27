import { afterAll, expect, test } from "bun:test"
import { containers, type Machine } from "../../src/look/computers"
import { createBreaker } from "../../src/route/breaker"
import { crewOf } from "../context/helpers"
import { routeOf } from "../core/helpers"
import { cleanUp, looking } from "./support"

afterAll(cleanUp)

test("a model that is left alone is told with why and until when, exactly as long as it is", () => {
  const w = looking(), pick = routeOf().pick, breaker = createBreaker({ store: w.store, now: w.now } as never)
  expect(w.look.breakers()).toEqual([])
  let failures = 0
  while (!breaker.blocked(pick)) { breaker.failed(pick, "It did not answer."); if (++failures > 20) throw new Error("It never closes.") }
  const { until } = breaker.blocked(pick)!
  expect(w.look.breakers()).toEqual([{ name: expect.stringContaining("small"), says: "It did not answer.", until, failures, trial: false }])
  w.clock.now = until
  expect(w.look.breakers()).toEqual([])
  breaker.started(pick)
  expect(w.look.breakers()).toEqual([expect.objectContaining({ trial: true, until: breaker.blocked(pick)!.until, says: breaker.blocked(pick)!.why })])
  breaker.worked(pick)
  expect(w.look.breakers()).toEqual([])
  // One that ends later than any can was written while the clock was wrong, and holds nothing.
  for (let n = 0; n < failures; n++) breaker.failed(pick, "Again.")
  w.clock.now -= 86_400_000
  expect([w.look.breakers(), breaker.blocked(pick)]).toEqual([[], null])
  w.close()
})

test("each skill says who has it and how often it was opened, and one that nobody can open says why", () => {
  const crew = crewOf({ skills: [{ skill: { name: "tidy" }, to: ["coder", "senior"] }, { skill: { name: "strict" }, to: ["reviewer"] }] }), w = looking({ crew })
  // What an earlier factory had, and what was opened then.
  w.search.run("INSERT INTO skill_load(skill, attempt, at) VALUES('old', 1, 5), ('tidy/more.md', 2, 6), ('tidy', 2, 7)")
  const found = w.look.skills()
  expect(found.map(item => ({ ...item, roles: item.roles.toSorted() }))).toEqual([
    { name: "old", description: "", roles: [], loads: 1, last: 5, problem: "The factory does not have it any more. It was opened before." },
    { name: "strict", description: "When to use strict.", roles: ["reviewer"], loads: 0, last: null, problem: null },
    { name: "tidy", description: "When to use tidy.", roles: ["coder", "senior"], loads: 2, last: 7, problem: null },
  ])
  w.close()
  const none = looking()
  // Without a factory of its own the engine works with the skills it ships.
  expect(none.look.skills().every(item => item.roles.length > 0 && item.problem === null)).toBe(true)
  expect(none.look.loads({ limit: 10 })).toEqual([])
  none.close()
})

test("who opened which skill comes in parts, newest first", () => {
  const w = looking({ crew: crewOf({ skills: [{ skill: { name: "tidy", files: [{ path: "more.md", text: "More." }] as never }, to: ["coder"] }] }) })
  for (const attempt of [1, 2, 3]) { w.skills.load("coder", "tidy", attempt); w.clock.now += 1000 }
  const all = w.look.loads({ limit: 10 })
  expect(all.map(item => [item.skill, item.attempt])).toEqual([["tidy", 3], ["tidy", 2], ["tidy", 1]])
  expect(w.look.loads({ limit: 1, before: all[0]!.id })).toEqual([all[1]!])
  expect(w.look.loads({ limit: 5, after: all[2]!.id })).toEqual([all[1]!, all[0]!])
  expect(w.look.skills()).toEqual([expect.objectContaining({ name: "tidy", loads: 3, last: all[0]!.at, problem: null })])
  w.close()
})

test("only this engine's own computers are told, with the work they were made for", async () => {
  let machines: Machine[] = []
  const w = looking({ over: { machines: async () => machines } }), { goal, tasks: [task = ""] } = await w.running(), lease = w.journal.begin(w.start(task))
  const one = { id: "box-1", since: 5, cpu: 12, memoryMb: 300 }
  machines = [{ ...one, lease: `engine-1.lease-${lease.id}` }, { ...one, id: "theirs", lease: "engine-2.lease-1" }, { ...one, id: "else", lease: "engine-1.probe" }, { ...one, id: "daychain-0", since: 1, cpu: null, memoryMb: null, lease: "engine-1.lease-999" }]
  expect(await w.look.computers()).toEqual([{ id: "daychain-0", since: 1, cpu: null, memoryMb: null, goal: null, task: null, stage: null, attempt: null }, { ...one, goal, task, stage: "code", attempt: lease.attempt }])
  w.close()
  const none = looking()
  expect(none.look.computers()).rejects.toThrow("cannot be listed")
  none.close()
})

test("what the container engine answers is read, also when one is gone while it is measured", async () => {
  const asked: string[][] = [], ps = "daychain-aa\tengine-1.lease-7\t2026-06-01 10:00:00 +0000 UTC\ndaychain-aa-disk\tengine-1.lease-7\t2026-06-01 10:00:01 +0000 UTC\ndaychain-bb\tengine-1.lease-8\t2026-06-01 12:00:00 +0200 CEST\n"
  const docker = (stats: string | null) => async (args: string[]) => { asked.push(args); if (args[0] === "ps") return ps; if (stats === null) throw new Error("No such container"); return stats }
  const at = Date.UTC(2026, 5, 1, 10)
  expect(await containers(docker("daychain-aa\t12.40%\t512MiB / 1GiB\ndaychain-aa-disk\t0.60%\t1.5MiB / 32MiB\n"))).toEqual([{ id: "daychain-aa", lease: "engine-1.lease-7", since: at, cpu: 13, memoryMb: 514 }, { id: "daychain-bb", lease: "engine-1.lease-8", since: at, cpu: null, memoryMb: null }])
  expect((await containers(docker(null))).map(item => [item.id, item.cpu])).toEqual([["daychain-aa", null], ["daychain-bb", null]])
  expect(await containers(async () => "")).toEqual([])
  // It only ever asks.
  expect(new Set(asked.map(([word]) => word))).toEqual(new Set(["ps", "stats"]))
})

test("how well it goes is counted as the engine itself counts it, over the time that was asked for", async () => {
  const w = looking(), { goal, tasks: [a = "", b = ""] } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"] }]), from = w.now(), of = (task: string, ms: number, usd: number, outcome: "accepted" | "refused") => {
    const id = w.store.addAttempt({ goal, task, stage: "code", role: "coder", seat: "coder-1", route: routeOf() }); w.store.spend(id, { billing: "metered", fresh: 1, cached: 0, output: 1, usd }); w.clock.now += ms; w.store.endAttempt(id, outcome, outcome === "refused" ? "review" : null, "")
  }
  of(a, 1000, 1, "refused"); of(a, 1000, 2, "accepted")
  w.store.setTask(a, { status: "done", stage: "merged" }, "")
  const middle = w.now() + 1; w.clock.now += 1
  of(b, 1000, 4, "refused")
  w.store.addQuestion({ class: "engineering", task: b, goal, question: "Which?", advice: "", options: [] }, "which", {})
  expect(w.look.outcomes(from, middle)).toMatchObject({ merges: 1, triesPerMerge: 2, costPerMerge: 3, goalToMerge: { n: 1, median: 2000 }, refusals: [{ reason: "review", count: 1 }], questions: { asked: 0 } })
  expect(w.look.outcomes(middle, w.now() + 1)).toMatchObject({ merges: 0, spent: 4, triesPerMerge: null, questions: { asked: 1 } })
  expect(w.look.outcomes(0, Number.MAX_SAFE_INTEGER)).toMatchObject({ merges: 1, spent: 7 })
  w.close()
})
