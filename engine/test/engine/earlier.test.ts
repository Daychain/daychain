// What is told while the product is being tried, and what of it is not tried
// again in the next round.

import { afterEach, expect, test } from "bun:test"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import type { Verdict } from "../../src/computer/contract"
import type { UserTest } from "../../src/run/goal"
import { why } from "../../src/validate/means"
import { ANA, ASSERTIONS, honestUser, world, type World } from "./support"

let w: World
afterEach(() => w.close())

type Order = Parameters<UserTest>[0]
const IDS = ASSERTIONS.map(({ id }) => id), [HELLO, NOBODY, BYE] = IDS as [string, string, string]

/** A goal whose user is honest, except for what `change` makes of each run. */
async function tried(change: (verdict: Verdict, run: number) => Partial<Verdict>, more: { after?(run: number, folder: string): void } = {}) {
  const orders: Order[] = []
  const options: { userTest?: UserTest } = {}
  w = await world({ options, before: state => {
    const honest = honestUser(join(state, "../computers"))
    options.userTest = async order => {
      const nth = orders.push(order), run = await honest({ ...order, tried: () => {} })
      const verdicts = run.verdicts.map(verdict => ({ ...verdict, ...change(verdict, nth) }))
      for (const verdict of verdicts) order.tried(verdict, false)
      more.after?.(nth, join(order.evidence, run.id))
      // Whoever really tries it takes longer than these clocks.
      return { ...run, verdicts, startedAt: Date.now() + 3_600_000 }
    }
  } })
  const goal = await w.goal(), state = await w.ended(goal)
  /** What each run was asked to try, and what of that it was told that nobody can. */
  return { goal, state, orders, asked: orders.map(order => order.assertions.map(({ id }) => id)), beyond: orders.map(order => order.beyond.map(({ assertion }) => assertion)) }
}
const news = (goal: string): string[] => w.engine.read.events(0, 1000).filter(event => event.type === "goal" && event.ref === goal).map(event => event.text)

test("each behaviour that was tried is told at once with its result", async () => {
  const { goal, state } = await tried(({ assertion }) => (assertion === NOBODY ? { result: "unproven" } : {}))
  expect(state).toBe("done_with_exceptions")
  const told = news(goal).filter(text => text.startsWith("VAL-"))
  expect(told.slice(0, 5)).toEqual([`${HELLO} holds: The program says Hello, Ana`, `${NOBODY} not seen yet: The program says Hello, stranger`, ...ASSERTIONS.slice(2).map(({ id, title }) => `${id} holds: ${title}`), `${NOBODY} not seen yet: The program says Hello, stranger`])
}, 30_000)

test("while it is going on, the goal counts what is done", async () => {
  const seen: string[] = []
  const options: { userTest?: UserTest } = {}
  w = await world({ options, before: state => {
    const honest = honestUser(join(state, "../computers"))
    options.userTest = order => honest({ ...order, tried: (verdict, used) => { order.tried(verdict, used); seen.push(w.engine.read.goal("G1")!.reason!) } })
  } })
  await w.ended(await w.goal())
  expect(seen).toEqual([1, 2, 3, 4].map(n => `Checking the agreed behaviours in the running product: ${n} of 4 done, ${n} hold.`))
}, 30_000)

test("the next round only asks for what is left, counts the rest as done, and names the tests of others for each", async () => {
  const reasons: string[] = []
  const { state, asked, orders } = await tried(({ assertion }, run) => (run === 1 && assertion === NOBODY ? { result: "unproven" } : {}), { after: () => void reasons.push(w.engine.read.goal("G1")!.reason!) })
  expect([state, asked]).toEqual(["done", [IDS, [NOBODY]]])
  expect(reasons).toEqual(["3 hold, 1 not proven", "4 hold"].map(seen => `Checking the agreed behaviours in the running product: 4 of 4 done, ${seen}.`))
  expect(orders[1]!.shownBy[HELLO]).toEqual([{ check: "test", files: ["test/greet.test"] }])
}, 30_000)

for (const [file, change, stays] of [["src/greet.txt", "the product", false], ["test/greet.test", "only a test", true]] as const) test(`after a change to ${change}, what was seen ${stays ? "still holds" : "is tried again"}, and what nobody can try whatever the product does stays so`, async () => {
  const nobody = (lack: "clock" | "start") => ({ result: "unproven" as const, cannot: why(lack), lack })
  const { asked, beyond } = await tried(({ assertion }, run) => (run === 1 ? { [HELLO]: nobody("clock"), [NOBODY]: nobody("start"), [BYE]: { result: "unproven" as const } }[assertion] ?? {} : {}), {
    after: run => {
      if (run !== 1) return
      const at = join(w.bench.dir, "elsewhere")
      w.bench.git("worktree", "add", "-q", at, "agents")
      appendFileSync(join(at, file), "\n")
      for (const command of [["commit", "-qam", "By hand"], ["checkout", "-q", "--detach"]]) w.bench.git("-C", at, ...command)
      w.bench.git("worktree", "remove", "--force", at)
    },
  })
  expect([asked[1], beyond[1]]).toEqual([stays ? [HELLO, BYE] : IDS, [HELLO]])
}, 30_000)

test("what tests showed where nobody could try it is left to the tests of the next commit too, and no model is asked", async () => {
  const { asked, beyond } = await tried(({ assertion }, run) => (run === 1 ? { [HELLO]: { lack: "clock", by: "tests" as const }, [BYE]: { result: "unproven" as const } }[assertion] ?? {} : {}), {
    after: run => {
      if (run !== 1) return
      const at = join(w.bench.dir, "elsewhere")
      w.bench.git("worktree", "add", "-q", at, "agents")
      appendFileSync(join(at, "src/greet.txt"), "\n")
      for (const command of [["commit", "-qam", "By hand"], ["checkout", "-q", "--detach"]]) w.bench.git("-C", at, ...command)
      w.bench.git("worktree", "remove", "--force", at)
    },
  })
  expect([asked[1], beyond[1]]).toEqual([IDS, [HELLO]])
}, 30_000)

test("whoever asks for another look gets one at everything, also at what nobody could try", async () => {
  const { goal, state, orders } = await tried(({ assertion }) => (assertion === NOBODY ? { result: "unproven", cannot: why("clock"), lack: "clock" } : {})), before = orders.length
  expect(state).toBe("done_with_exceptions")
  expect((await w.engine.run({ kind: "validation.run", goal }, ANA)).ok).toBe(true)
  await w.until("it is tried again", () => orders.length > before)
  expect(orders[before]!.assertions).toHaveLength(IDS.length)
  expect(orders[before]!.beyond).toEqual([])
}, 30_000)
