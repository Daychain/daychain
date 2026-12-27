// Safeguards of the joined loop that nothing else would notice missing.

import { afterEach, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { finish, GOOD, rightCode, type Seat, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const attempts = (task: string, role: string) => w.engine.read.attempts(0).filter(attempt => attempt.task === task && attempt.role === role)

test("when what was agreed no longer matches its record, nobody judges the product by it", async () => {
  let used = 0
  w = await world({ watchUser: () => { used++ }, cast: { async coder(seat) {
    await GOOD.coder(seat)
    if (seat.task !== "T2") return
    const db = new Database(join(w.state, "engine.db"))
    db.run("DROP TRIGGER contract_is_frozen")
    db.run("UPDATE contract SET assertions = replace(assertions, 'Hello, stranger', 'Hello, anybody')")
    db.close()
  } } })
  await w.goal()
  await w.until("the engine stops", () => w.engine.snapshot().state === "stopped")
  expect(w.engine.snapshot().reason).toContain("What was agreed for G1 does not match its record any more")
  await w.until("nothing runs", () => !w.engine.read.leases().length)
  expect(used).toBe(0)
}, 25_000)

test("another model is only asked while there is money for its answer", async () => {
  w = await world({ cast: { contract: seat => { seat.usage({ output: 10, cost: 0.465 }); return GOOD.contract(seat) } } })
  await w.goal(0.5)
  await w.until("the planning ends", () => w.engine.read.attempts(0).some(attempt => attempt.role === "planner" && attempt.outcome !== "running"))
  expect(w.engine.read.attempts(0).filter(attempt => attempt.role === "reviewer")).toEqual([])
  // It ran out of money, which says nothing about the model.
  expect(w.engine.read.attempts(0)[0]).toMatchObject({ role: "planner", outcome: "stopped" })
}, 25_000)

test("work that the signer refuses is on record as refused by the signer", async () => {
  // The second coder puts a limit on top of what is there. The same work again would not reach the signer.
  const coder = async (seat: Seat) => { if (seat.task === "T1" && seat.nth === 2) { const [path, content] = rightCode(seat.spec_!); await seat.call("write", { path, content: `${content}longest = 100\n` }); return void await finish(seat, "A long name is cut off now.") } await GOOD.coder(seat) }
  w = await world({ profile: "paths: { sensitive: ['src/greet.txt'] }", cast: { coder, signer: seat => {
    const known = w.engine.read.findings("G1")[0]
    return known ? { verdict: "accept", why: "The protection is back.", earlier: [{ id: known.id, state: "fixed", why: "It is there now." }], findings: [] }
      : seat.nth === 1 ? { verdict: "refuse", why: "A protection became weaker.", earlier: [], findings: [{ severity: "major", where: "src/greet.txt:1", what: "Anybody is greeted by name.", example: "Start it with a name of a thousand letters. All of them are printed, and it should stop at a hundred.", assertion: null }] } : GOOD.signer(seat)
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(attempts("T1", "coder").map(attempt => attempt.reason ?? attempt.outcome)).toEqual(["sign", "accepted"])
}, 25_000)

test("when a rescuer changes what a task asks for, its tests are written again first", async () => {
  w = await world({ cast: {
    async coder(seat) {
      if (seat.task === "T1" && !attempts("T1", "rescuer").length) return void (await finish(seat, "", { status: "blocked", blockedBecause: "The task asks for two opposite things.", handoff: { summary: "I stopped before changing anything.", done: [], notDone: [], issues: [], files: [], next: "" } }))
      await GOOD.coder(seat)
    },
    rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), way: "repair", instruction: "", changes: { accept: ["The first line greets Ana.", "The second line greets a stranger."] } }),
  } })
  expect(await w.ended(await w.goal())).toBe("done")
  const order = w.engine.read.attemptsOf("T1").map(attempt => attempt.role)
  expect(order.slice(order.indexOf("rescuer") + 1)).toEqual(["tester", "coder", "reviewer"])
}, 25_000)

test("work that newer lines on the branch overtook is refused at the merge, not blamed on its tests", async () => {
  let moved = false
  w = await world({ cast: { reviewer(seat) {
    if (seat.task === "T1" && !moved) {
      moved = true
      w.bench.git("checkout", "-q", "agents")
      w.bench.commit("Somebody else writes the same file", { "src/greet.txt": "hello = Good evening\n" })
      w.bench.git("checkout", "-q", "main")
    }
    return GOOD.reviewer(seat)
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(attempts("T1", "coder").map(attempt => attempt.reason ?? attempt.outcome)).toEqual(["gate", "accepted"])
  expect(attempts("T1", "coder")[0]!.detail).toContain("Newer work on the branch changed the same lines")
}, 25_000)
