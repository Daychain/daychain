// A whole engine in which somebody runs a check by itself, lets a model be tried again, and settles what a judge found, while it works.

import { afterEach, expect, test } from "bun:test"
import type { ActionResult, EngineAction, HarnessProvider, Principal } from "../../src/contract"
import { programFor } from "../../src/core"
import { scriptedProvider } from "../../src/harness/scripted"
import type { Clock } from "../../src/tools/clock"
import { ANA, finish, GOOD, play, world, type World } from "./support"

let w: World
afterEach(async () => { await w.close() })
const DESK = programFor("desk", "ana")
const act = async (action: EngineAction, actor: Principal = ANA): Promise<ActionResult> => { const result = await w.engine.run(action, actor); if (!result.ok) throw new Error(result.note); return result }
const run = (id: string) => w.engine.read.checkRun(id)!
const over = async (id: string) => { await w.until(`${id} is over`, () => run(id).ended !== null); return run(id) }
/** A door that somebody opens. Whoever waits at it is at work meanwhile. */
const gate = () => { let open = (): void => {}; const wait = new Promise<void>(resolve => { open = resolve }); return { wait, open: () => open() } }

test("a check runs on the branch and on the change of a task while others work, and leaves nothing behind", async () => {
  const at = gate()
  w = await world({ profile: "limits: { slots: 3 }", cast: {
    async coder(seat) { if (seat.task === "T2" && seat.nth === 1) await at.wait; await GOOD.coder(seat) },
    async reviewer(seat) { if (seat.task === "T1") await at.wait; return GOOD.reviewer(seat) },
  } })
  const plain = await act({ kind: "check.run", name: "test" }, DESK), alone = await over(plain.id!)
  expect(alone).toMatchObject({ state: "passed", output: "all good", task: null, change: null, by: DESK, revision: w.bench.git("rev-parse", "agents").trim() })
  const goal = await w.goal()
  await w.until("the change of T1 waits for its judge", () => w.engine.read.task("T1")?.stage === "review" && w.engine.read.leaseOf("T1") !== null)
  // Its tests lie on top together with its code, so they pass here and are not on the branch.
  const done = await over((await act({ kind: "check.run", name: "all", task: "T1" })).id!)
  expect(done).toMatchObject({ state: "passed", change: w.engine.read.change("T1", "code")!.patch.digest })
  // Without a computer that starts it nothing is said about the work.
  expect(await w.engine.run({ kind: "check.run", name: "none" }, ANA)).toMatchObject({ ok: false, note: expect.stringContaining("no check called none") })
  at.open()
  expect(await w.ended(goal)).toBe("done")
  expect(w.driver.left()).toEqual([])
}, 40_000)

test("a check that fails says so, and one that was cut off by a restart runs again", async () => {
  const at = gate()
  let hold = false
  w = await world({ profile: "limits: { slots: 1 }", onExec: () => { if (hold) { hold = false; at.open() } } })
  w.bench.git("checkout", "-q", "agents"); w.bench.commit("broken", { "src/other.txt": "BROKEN\n" }); w.bench.git("checkout", "-q", "main")
  expect(await over((await act({ kind: "check.run", name: "all" })).id!)).toMatchObject({ state: "failed", output: expect.stringContaining("the gate found something broken") })
  hold = true
  const { id } = await act({ kind: "check.run", name: "test" })
  await at.wait
  await w.engine.stop()
  await w.again()
  expect(await over(id!)).toMatchObject({ state: "passed" })
  expect(w.driver.left()).toEqual([])
}, 40_000)

test("what a judge found counts no more once a person says that it is no fault, and the change goes in as it was made", async () => {
  let made = 0
  const at = gate()
  w = await world({ cast: {
    reviewer: seat => (seat.task === "T1" && seat.nth === 1 ? { verdict: "refuse", why: "The greeting is too short.", earlier: [], findings: [{ severity: "major", where: "src/greet.txt:1", what: "The greeting is too short.", example: "Hello, Ana says less than a real greeting would." }] }
      : { ...(GOOD.reviewer(seat) as object), earlier: [] }),
    async coder(seat) { if (seat.task !== "T1") return GOOD.coder(seat); made++; if (seat.nth > 1) { await at.wait; return void await finish(seat, "Nothing to do.") } return GOOD.coder(seat) },
  } })
  const goal = await w.goal()
  await w.until("the change was sent back and somebody is at it again", () => made === 2)
  const [finding] = w.engine.read.findings(goal, "open"), digest = w.engine.read.change("T1", "code")!.patch.digest
  expect((await act({ kind: "finding.settle", finding: finding!.id, state: "rejected", note: "Short is what we want." })).note).toContain("goes on as it was")
  at.open()
  expect(await w.ended(goal)).toBe("done")
  expect(made).toBe(2)
  expect(w.engine.read.change("T1", "code")!.patch.digest).toBe(digest)
  expect(w.engine.read.finding(finding!.id)!.state).toBe("rejected")
}, 40_000)

test("a model that is left alone, and the work that waits for it, go on as soon as somebody says so", async () => {
  let down = true, calls = 0, ahead = 0
  // The hands of this clock are moved by the test.
  const now = (): number => Date.now() + ahead, clock: Clock = { now, after(ms, then) { const due = now() + ms, timer = setInterval(() => { if (now() < due) return; clearInterval(timer); then() }, 5); return () => clearInterval(timer) } }
  const inner = scriptedProvider(play({}, () => w.engine, []), clock)
  const flaky: HarnessProvider = { ...inner, start: spec => {
    if (!down || spec.pick.model !== "judge") return inner.start(spec)
    calls++
    return { events: (async function* () { yield { type: "ended" as const, why: "unavailable" as const, detail: "judge is down" } })(), send: async () => {}, stop: async () => {} }
  } }
  w = await world({ options: { clock, harnesses: [flaky] } })
  const goal = await w.goal(), name = "scripted/judge"
  await w.until("it is left alone", () => { ahead += 200; return w.engine.look.breakers().some(row => row.name === name) })
  await w.until("the goal waits", () => w.engine.read.goal(goal)!.held !== null && !w.engine.read.leases().length)
  // From here on nobody moves the hands, so without this word nothing would go on for half a minute.
  const tried = calls
  expect(await w.engine.would({ kind: "breaker.reset", name }, DESK)).toMatchObject({ ok: true })
  expect(w.engine.look.breakers().some(row => row.name === name)).toBe(true)
  down = false
  expect((await act({ kind: "breaker.reset", name }, DESK)).note).toContain("tried again now")
  await w.until("the plan is made", () => w.engine.read.goal(goal)!.state === "running", 10_000)
  expect(await w.ended(goal)).toBe("done")
  expect(calls).toBe(tried)
  expect(w.engine.look.breakers()).toEqual([])
}, 90_000)
