import { expect, test } from "bun:test"
import { join } from "node:path"
import { refusals, refusedFor } from "../../src/loop/refusals"
import { serve } from "../../src/serve"
import { systemClock } from "../../src/tools/clock"
import { world } from "../engine/support"
import { attempt, START } from "../context/helpers"
import type { Attempt, Finding } from "../../src/contract"

/** The record with these attempts, as the store would give them. */
const record = (attempts: Attempt[], findings: Finding[] = []) => ({
  judgedIn: (from: number, to: number) => attempts.filter(one => one.task !== null && ["accepted", "refused"].includes(one.outcome) && one.ended! >= from && one.ended! < to),
  findings: (goal: string) => findings.filter(one => attempts.some(other => other.id === one.by && other.goal === goal)),
})
const swallowed = [
  attempt({ id: 1, task: "T1", ended: START + 1, detail: "- src/api/a.ts:10: the write error is swallowed in `save()` Example: full disk" }),
  attempt({ id: 2, task: "T1", ended: START + 2, detail: "- src/api/a.ts:12: swallows the write error Example: full disk", role: "senior" }),
  attempt({ id: 3, task: "T2", ended: START + 3, detail: "- src/api/b.ts:99: write errors swallowed Example: quota" }),
]

test("what came back three times on two tasks is named once, with whose work it was and the latest time", () => {
  const [one, ...more] = refusals(record(swallowed), 0, START + 10)
  expect(more).toEqual([])
  expect(one).toEqual({ signature: "review:error swallow write", reason: "review", times: 3, tasks: ["T1", "T2"], example: "write errors swallowed", role: "coder", last: "attempt:3" })
  // Twice is no habit, and what is older does not count.
  expect(refusals(record(swallowed), START + 2, START + 10)).toEqual([])
})

test("how often one reason came is a share of the tasks of that time, and it says when the factory was changed in between", () => {
  const well = [4, 5].map(id => attempt({ id, task: `T${id}`, outcome: "accepted", reason: null, detail: "", ended: START + id, factory: "sha256:new" }))
  expect(refusedFor(record([...swallowed, ...well]), "review:error swallow write", 0, START + 10)).toEqual({ tasks: 4, hit: 2, factories: 1 })
  expect(refusedFor(record(well), "review:error swallow write", 0, START + 10)).toEqual({ tasks: 2, hit: 0, factories: 0 })
  expect(refusedFor(record([]), "x", 0, 1)).toEqual({ tasks: 0, hit: 0, factories: 0 })
})

test("a real engine answers it over its socket", async () => {
  const w = await world({ cast: { reviewer: seat => (seat.nth <= 2 ? "I have no opinion." : { verdict: "accept", why: "Fine.", earlier: [], findings: [] }) } }), socket = join(w.state, "e.sock")
  const served = await serve(w.engine, { socket, clock: systemClock() }), get = async (path: string): Promise<any> => (await fetch(`http://engine${path}`, { unix: socket })).json()
  try {
    await w.ended(await w.goal())
    const [one] = await get("/refusals")
    expect(one).toMatchObject({ reason: "no_handoff", role: "reviewer", tasks: ["T1", "T2"], times: 4 })
    expect(await get(`/refusals?signature=${encodeURIComponent(one.signature)}`)).toEqual({ tasks: 2, hit: 2, factories: 0 })
    expect(await get("/refusals?from=1&to=2")).toEqual([])
    expect((await fetch("http://engine/refusals?from=soon", { unix: socket })).status).toBe(400)
  } finally { await served.stop(); await w.close() }
}, 30_000)
