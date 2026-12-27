// A goal whose product is further than its wish says, and one that nobody gets done.

import { afterEach, expect, test } from "bun:test"
import { ASSERTIONS, contentOf, FACTS, finish, GOOD, type Seat, taskDraft, world, type World } from "./support"

let w: World | null = null
afterEach(async () => { await w?.close(); w = null })
/** The branch has these files already. */
const has = (files: Record<string, string>) => (_: string, at: World["bench"]): void => { at.git("checkout", "-q", "agents"); at.commit("before", files); at.git("checkout", "-q", "main") }
const ALL = { "src/greet.txt": contentOf("src/greet.txt"), "src/bye.txt": contentOf("src/bye.txt") }
const about = (role: string, task = "T1") => w!.engine.read.attempts(0).filter(attempt => attempt.task === task && attempt.role === role)
/** The tests of a task, and for each behaviour the change that takes it away. */
const shows = async (seat: Seat): Promise<void> => {
  const { testPaths, fulfils } = seat.spec_!
  await seat.call("write", { path: testPaths[0], content: fulfils.map(id => `expect ${FACTS[id]![0]} ${FACTS[id]![1]} = ${FACTS[id]![2]}\n`).join("") })
  await finish(seat, "It says so already.", { holds: fulfils.map(id => ({ what: id, path: FACTS[id]![0], find: `${FACTS[id]![1]} = ${FACTS[id]![2]}`, put: `${FACTS[id]![1]} = nothing` })) })
}
const plans = (): number => w!.seats.filter(seat => seat.role === "planner" && !/validation contract for one goal/.test(seat.spec.system)).length
const never = async (seat: Seat): Promise<void> => { await finish(seat, "I see no way.", { status: "blocked", blockedBecause: "Nothing here can be changed.", blockedOn: "task" }) }

test("what is still missing beside a behaviour that holds goes to a coder, not once more to whoever writes tests", async () => {
  let reviews = 0
  w = await world({ before: has(ALL), cast: {
    plan: () => ({ tasks: [taskDraft("greet", { paths: ["src/greet.txt", "docs/greet.txt"] }), taskDraft("bye")] }), tester: shows,
    coder: async seat => { await seat.call("write", { path: "docs/greet.txt", content: "Say greet and a name.\n" }); await finish(seat, "I wrote the line for people.") },
    reviewer: seat => {
      const open = w!.engine.read.findings("G1").filter(item => item.task === seat.task && item.state === "open")
      if (seat.task === "T1" && !reviews++) return { verdict: "refuse", why: "One point is missing.", earlier: [], findings: [{ severity: "major", where: "not in the change", what: "Nothing tells people how to greet.", example: "Read docs/greet.txt: it is not there.", assertion: null }] }
      return { ...(GOOD.reviewer(seat) as object), earlier: open.map(item => ({ id: item.id, state: "fixed", why: "The line is there now." })) }
    },
  } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(w.file("docs/greet.txt")).toBe("Say greet and a name.")
  expect([about("tester").length, about("coder").length, about("rescuer").length]).toEqual([1, 1, 0])
  // Nobody missed anything there, so nobody wrote code.
  expect(about("coder", "T2")).toEqual([])
}, 40_000)

test("when none of its tasks can be finished the product is tried all the same, and what it does already is done", async () => {
  w = await world({ before: has(ALL), cast: { tester: never } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  expect(w.engine.read.goal(goal)!.reason).toStartWith("The product did this already, so nothing was changed.")
  expect(w.landed().filter(item => item.task)).toEqual([])
  expect(w.engine.read.tasks(goal).map(task => task.status)).toEqual(["canceled", "canceled"])
  expect(w.engine.read.questions()).toEqual([])
}, 40_000)

test("a plan that does not get there is made once more, by a planner who knows why", async () => {
  // The first plan gives nobody a way. The second one does.
  w = await world({ cast: { plan: () => ({ tasks: plans() === 1 ? [taskDraft("greet", { title: "A dead end" }), taskDraft("bye", { title: "Another dead end" })] : [taskDraft("greet"), taskDraft("bye")] }),
    tester: seat => (seat.spec_!.title.includes("dead end") ? never(seat) : GOOD.tester(seat)) } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  expect(plans()).toBe(2)
  const second = w.seats.findLast(seat => seat.role === "planner")!.spec.brief
  expect(second).toContain("A dead end")
  expect(second).toContain("Nothing here can be changed.")
  expect(w.engine.read.questions()).toEqual([])
  expect(w.engine.read.tasks(goal).map(task => task.status)).toEqual(["canceled", "canceled", "done", "done"])
}, 60_000)

test("only what is still missing is planned once more, and what is merged stays", async () => {
  w = await world({ cast: { plan: () => ({ tasks: plans() === 1 ? [taskDraft("greet"), taskDraft("bye", { title: "A dead end" })] : [taskDraft("bye")] }), tester: seat => (seat.spec_!.title.includes("dead end") ? never(seat) : GOOD.tester(seat)) } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  expect(w.engine.read.tasks(goal).map(task => task.status)).toEqual(["done", "canceled", "done"])
  expect([...new Set(w.landed().map(item => item.task))]).toEqual(["T1", "T3"])
}, 60_000)

test("what nobody gets done ends by itself, in words that ask nobody to repair a program", async () => {
  w = await world({ cast: { tester: never } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done_with_exceptions")
  const { reason } = w.engine.read.goal(goal)!
  expect(plans()).toBe(2)
  expect(reason).toContain("Nothing was changed.")
  expect(reason).toContain(`"${ASSERTIONS.find(({ id }) => id === "VAL-GREET-001")!.title}" (VAL-GREET-001)`)
  expect(reason).not.toMatch(/retry|with a note|blocked/i)
  expect(w.landed()).toEqual([])
  expect(w.engine.read.questions()).toEqual([])
  // A person who thinks again can still have one of them tried.
  const task = w.engine.read.tasks(goal).at(-1)!.id
  expect((await w.engine.run({ kind: "task.retry", task, note: "Write it into a new file." }, "person:ana")).ok).toBe(true)
}, 60_000)

test("what an agent is told to do with its work is not shown to people as the state of a task", async () => {
  const reasons = (): string[] => w!.engine.read.events(0, 2000).filter(event => event.text.startsWith("Sent back")).map(event => event.text)
  w = await world({ before: has(ALL), cast: { tester: async seat => { if (seat.nth === 1) { await seat.call("write", { path: seat.spec_!.testPaths[0], content: "expect src/greet.txt hello = Hello, Ana\n" }); return finish(seat, "I wrote them.") } return shows(seat) } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(about("tester")[0]!.detail).toContain('hand the tests over with "holds"')
  expect(reasons()).not.toEqual([])
  expect(reasons().join("\n")).not.toContain('"holds"')
}, 40_000)
