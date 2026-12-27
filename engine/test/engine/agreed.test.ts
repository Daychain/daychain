// What a person says yes to: the list, and how what they left open was read.

import { afterEach, describe, expect, test } from "bun:test"
import { contractDigest } from "../../src/core"
import { withReadings } from "../../src/host"
import { PERSON, profileOf, world as coreWorld } from "../core/helpers"
import { ANA, ASSERTIONS, GOOD, listed, world, type World } from "./support"

let w: World | null = null
afterEach(async () => { await w?.close(); w = null })
const READ = "Somebody without a name is a stranger.", SAYS = "Whoever starts the program is greeted, and hears goodbye when they leave."

test("how a wish was read is agreed with the list, and reaches everybody who makes, judges or tries the work", async () => {
  const orders: (string[] | undefined)[] = []
  let refused = false
  w = await world({
    profile: "autonomy: { plan: ask, change: auto, merge: auto }\npaths: { sensitive: [src/bye.txt] }", watchUser: order => { orders.push(order.assumed) },
    cast: {
      contract: () => ({ says: SAYS, ...listed(ASSERTIONS, [READ]) }),
      // Once with a rescuer, so that they are looked at as well.
      coder: async seat => { if (seat.task !== "T1" || refused || seat.nth > 2) return GOOD.coder(seat); refused = seat.nth === 2; await seat.call("finish", { status: "blocked", blockedBecause: "There is no file to write.", blockedOn: "task", handoff: { summary: "I am stuck.", done: [], notDone: [], issues: [], files: [], next: "" } }) },
    },
  })
  const goal = await w.goal()
  await w.until("the question", () => w!.engine.read.questions().length === 1)
  const before = w.seats.length, [question] = w.engine.read.questions()
  expect(w.engine.read.contract(goal)).toMatchObject({ says: SAYS, assumed: [READ] })
  expect((await w.engine.run({ kind: "question.answer", question: question!.id, option: "yes", text: "" }, ANA)).ok).toBe(true)
  await w.until("the goal ends", () => ["done", "done_with_exceptions", "paused"].includes(w!.engine.read.goal(goal)!.state), 40_000)
  expect(w.engine.read.goal(goal)!.state).toBe("done")
  const later = w.seats.slice(before)
  expect([...new Set(later.map(seat => seat.role))].toSorted()).toEqual(["coder", "planner", "rescuer", "reviewer", "signer", "tester"])
  expect(later.filter(seat => !seat.spec.brief.includes(READ)).map(seat => `${seat.role} ${seat.task}`)).toEqual([])
  expect(orders).toEqual([[READ]])
}, 60_000)

test("the question says first what changes for people, and names a daily limit that is lower than what the goal may cost", async () => {
  w = await world({ profile: "autonomy: { plan: ask }\nbudgets: { dayUsd: 5 }", cast: { contract: () => ({ says: SAYS, already: ["VAL-BYE-001"], ...listed(ASSERTIONS, [READ]) }) } })
  await w.goal(20)
  await w.until("the question", () => w!.engine.read.questions().length === 1)
  expect(w.engine.read.questions()[0]!.advice).toBe([
    "Agree if these 4 points are what you want. Nothing is made before you agree. It may cost up to $20. The whole factory may spend $5 a day, so this can take more than one day.",
    SAYS,
    "You left this open, and it was read as follows:",
    `- ${READ}`,
    '- The product seems to do this already: "The program says Goodbye, Ana". It is tried all the same, and what holds is not built again.',
    "What it will do:", "You:",
    ...ASSERTIONS.map(({ title }) => `- ${title}`),
  ].join("\n"))
}, 30_000)

describe("how a wish was read", () => {
  test("is part of the list, so nobody can change it afterwards without that being seen", async () => {
    const c = coreWorld({ profile: profileOf() }), goal = await c.goal(), contract = { ...c.store.contract(goal)!, assumed: [READ] }
    expect(contractDigest(contract)).not.toBe(contract.digest)
    expect(contractDigest({ ...contract, assumed: [] })).toBe(contract.digest)
  })

  test("stays when a person agrees to another list, and when a behaviour is put right", async () => {
    const c = coreWorld({ profile: profileOf() }), made = await c.kernel.run({ kind: "goal.create", title: "A list", body: "", budgetUsd: 5, origin: null }, PERSON), goal = made.id!
    const assertions = ["VAL-1"].map(id => ({ id, title: `Title of ${id}`, behaviour: `A person sees ${id}.`, surface: "web" as const, requires: ["screenshot" as const] })), first = { goal, version: 1, assertions, assumed: [READ] }
    expect(c.kernel.freeze({ ...first, digest: contractDigest(first) }, [], "agent:planner-1").ok).toBe(true)
    const next = [...assertions, { ...assertions[0]!, id: "VAL-2", title: "Title of VAL-2", behaviour: "A person sees VAL-2." }]
    expect((await c.kernel.run({ kind: "contract.propose", goal, assertions: next }, PERSON)).ok).toBe(true)
    const digest = contractDigest({ goal, version: 2, assertions: next, assumed: [READ] })
    expect((await c.kernel.run({ kind: "contract.agree", goal, digest }, PERSON)).ok).toBe(true)
    expect(c.store.contract(goal)!.assumed).toEqual([READ])
  })

  test("goes to whoever tries one behaviour, who reads nothing else", () => {
    const [one] = withReadings([ASSERTIONS[0]!], [READ])
    expect(one!.behaviour).toStartWith(ASSERTIONS[0]!.behaviour)
    expect(one!.behaviour).toContain(READ)
    expect(withReadings(ASSERTIONS, [])).toEqual(ASSERTIONS)
    // Whoever tries it takes no more than this in one go.
    expect(withReadings([ASSERTIONS[0]!], Array.from({ length: 12 }, () => "x".repeat(300)))[0]!.behaviour.length).toBeLessThanOrEqual(2000)
  })
})

test("a planner that never answers in the right form is told in plain words, and what was wrong with it stands at its attempt", async () => {
  w = await world({ cast: { contract: () => "I would rather talk about the weather." } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("paused")
  expect(w.engine.read.goal(goal)!.reason).toBe("No usable plan after 3 tries: The model wrote no list of what this has to do that can be used. Nothing was changed. Send it back and say in other words what you want, or ask for less at once. Or cancel it.")
  expect(w.engine.read.attempts(0).at(-1)!.detail).toContain("JSON")
})
