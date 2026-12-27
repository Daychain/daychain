// What stands around a list of promises: when nothing can be agreed, what is
// told while it is written, and instructions that leave its owner stuck.

import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import type { UserTest } from "../../src/run/goal"
import { type Missing, NoWay } from "../../src/validate/user-testing"
import { ANA, ASSERTIONS, finish, GOOD, honestUser, listed, type Seat, story, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const news = (goal: string): string[] => w.engine.read.events(0, 1000).filter(event => event.type === "goal" && event.ref === goal).map(event => event.text)

/** Whoever checks refuses everything until `yes`. */
const never = { yes: false }
const doubting = () => ({ ...(GOOD.checker(undefined as never) as object), assertions: ASSERTIONS.map(({ id }) => ({ id, test: "Start the program and compare the line it prints.", needs: [], aid: "", early: false, adds: [], testable: never.yes, problem: never.yes ? "" : "It does not say what is seen." })) })

test("a wish that nobody can turn into points is asked about once, and what the person says makes a list", async () => {
  never.yes = false
  let written = 0
  w = await world({ profile: "autonomy: { plan: ask }", cast: {
    // Each round says it a little differently, and it stays refused.
    contract: seat => {
      written++
      if (seat.spec.brief.includes("What stands open")) return { assertions: [], out: [], why: ASSERTIONS.map(({ id, title }) => ({ id, title, why: "Nobody can see that." })) }
      const list = listed(ASSERTIONS.map(one => ({ ...one, title: `${one.title} ${written}` })))
      return seat.spec.brief.includes("# What to correct") ? { assertions: list.assertions, remove: [], assumptions: null } : list
    },
    checker: doubting,
  } })
  const goal = await w.goal()
  await w.until("a person is asked", () => w.engine.snapshot().questions.length > 0)
  const [question] = w.engine.snapshot().questions
  expect(w.engine.read.goal(goal)).toMatchObject({ state: "paused", tries: 0 })
  expect(question!.question).toBe("What should somebody be able to do when this is finished: Greet people?")
  const tries = w.engine.read.attempts(0).filter(attempt => attempt.outcome === "refused").length, wrote = written
  await Bun.sleep(200)
  // Nobody tries the same again by themselves.
  expect(written).toBe(wrote)
  expect(tries).toBeLessThanOrEqual(1)
  never.yes = true
  expect((await w.engine.run({ kind: "question.answer", question: question!.id, option: "again", text: "They type a name and read a greeting." }, ANA)).ok).toBe(true)
  await w.until("there is a list", () => w.engine.read.goal(goal)!.state === "planned")
  expect(w.seats.findLast(seat => /validation contract for one goal/.test(seat.spec.system))!.spec.brief).toContain("They type a name and read a greeting.")
  expect(news(goal).join("\n")).toContain("could not be agreed in 3 rounds. The two change places: whoever refused writes them now.")
}, 30_000)

test("while the list is written, whoever waits reads what goes on", async () => {
  w = await world({ profile: "autonomy: { plan: ask }" })
  const goal = await w.goal()
  await w.until("the list waits", () => w.engine.read.goal(goal)!.state === "planned")
  expect(news(goal)).toContain("What it has to do is written down in points.")
  expect(news(goal)).toContain("4 points are written. Another model checks whether each can be tried when it is made.")
  expect((await w.engine.run({ kind: "plan.reject", goal, note: "Friendlier." }, ANA)).ok).toBe(true)
  await w.until("it is written again", () => news(goal).includes("The list is written again with what you said."))
}, 30_000)

/** Whoever writes the tests for the repair asks for the line, and whoever makes it writes one down. */
const manual = (line: string) => ({
  async tester(seat: Seat) {
    if (!seat.spec_!.paths.includes("README.md")) return GOOD.tester(seat)
    await seat.call("write", { path: seat.spec_!.testPaths[0], content: `expect README.md password = ${line}\n` })
    await finish(seat, "I ask for the line about the password.")
  },
  async coder(seat: Seat) {
    if (!seat.spec_!.paths.includes("README.md")) return GOOD.coder(seat)
    await seat.call("write", { path: "README.md", content: `# Greeter\n\nA program that greets people.\n\npassword = ${line}\n` })
    await seat.call("run", { check: "test" })
    await finish(seat, "I wrote down how the password is set.")
  },
})

/** A user who finds that the README leaves its owner stuck, as often as it does. */
function stuck(state: string, missing: Missing[], heard: { asked: boolean[]; runs: string[] }): UserTest {
  const honest = honestUser(join(state, "../computers"))
  return async order => {
    const readme = new TextDecoder().decode(await order.computer.readFile(join(order.computer.recipe.workdir, "README.md")))
    heard.runs.push(readme)
    if (!readme.includes("set-password")) {
      const first = order.noWay(missing)
      heard.asked.push(first)
      if (first) throw new NoWay(missing)
    }
    return honest(order)
  }
}
const missing: Missing[] = [
  { assertion: "VAL-GREET-001", sentence: "On the server, the owner set the password Chair-482!.", why: "README.md names no command for it." },
  { assertion: "VAL-BYE-001", sentence: "On the server, the owner set the password Chair-482!.", why: "README.md names no command for it." },
]

test("what the instructions do not say is repaired before anything is tried", async () => {
  const heard = { asked: [] as boolean[], runs: [] as string[] }, options: { userTest?: UserTest } = {}
  w = await world({ options, before: state => { options.userTest = stuck(state, missing, heard) }, cast: manual("greeter set-password <password>") })
  const goal = await w.goal()
  const ended = await w.ended(goal)
  if (ended !== "done") throw new Error(story(w.engine))
  const [repair, ...others] = w.engine.read.tasks().filter(task => task.spec.title.startsWith("Repair: "))
  // Two promises need the same sentence, so it is one repair.
  expect(others).toEqual([])
  expect(repair!.spec).toMatchObject({ kind: "fix", paths: expect.arrayContaining(["README.md"]) })
  expect(repair!.spec.goal).toContain("On the server, the owner set the password Chair-482!.")
  expect(heard.asked).toEqual([true])
  expect(heard.runs).toHaveLength(2)
  expect(w.file("README.md")).toContain("greeter set-password")
}, 30_000)

test("a second time it is not repaired again, and the trial goes on without it", async () => {
  const heard = { asked: [] as boolean[], runs: [] as string[] }, options: { userTest?: UserTest } = {}
  w = await world({ options, before: state => { options.userTest = stuck(state, missing, heard) }, cast: manual("ask somebody who knows") })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  expect(heard.asked[0]).toBe(true)
  expect(heard.asked.at(-1)).toBe(false)
  expect(w.engine.read.tasks().filter(task => task.spec.title.startsWith("Repair: "))).toHaveLength(1)
}, 30_000)

test("whoever tries it knows where its people live, and what was found out about preparing is kept", async () => {
  const seen: { zone: string; kept: unknown }[] = [], options: { userTest?: UserTest; zone?: string } = { zone: "Asia/Tokyo" }
  w = await world({ options, before: state => {
    const honest = honestUser(join(state, "../computers"))
    options.userTest = async order => {
      seen.push({ zone: order.zone, kept: order.ways.load("key") })
      order.ways.keep("key", { ways: [], foundBy: { model: "m", session: "s" } as never })
      const run = await honest({ ...order, tried: () => {} })
      const verdicts = run.verdicts.map((verdict, index) => (seen.length === 1 && index === 0 ? { ...verdict, result: "unproven" as const } : verdict))
      for (const verdict of verdicts) order.tried(verdict, false)
      return { ...run, verdicts, startedAt: Date.now() + 3_600_000 }
    }
  } })
  await w.ended(await w.goal())
  expect(seen.map(({ zone }) => zone)).toEqual(["Asia/Tokyo", "Asia/Tokyo"])
  expect(seen.map(({ kept }) => kept !== null)).toEqual([false, true])
}, 30_000)
