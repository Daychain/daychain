// The question that a goal asks before anything is made, and what happens when there is nothing to agree to.

import { expect, test } from "bun:test"
import type { Assertion, Told } from "../../src/contract"
import { contractDigest, type Result } from "../../src/core"
import { assertion, PERSON, profileOf, world, type World } from "./helpers"

const asks = "autonomy: { plan: ask, change: ask, merge: ask }"
const planner = "agent:planner-1"
const refused = (reason: "nothing_agreed", detail: string): Result => ({ kind: "refused", reason, detail })
const wish = async (w: World): Promise<string> => (await w.kernel.run({ kind: "goal.create", title: "Customers can book a time", body: "", budgetUsd: 5, origin: null }, PERSON)).id!
const freeze = (w: World, goal: string, assertions: Assertion[], told: Told = {}) => {
  const contract = { goal, version: (w.store.contract(goal)?.version ?? 0) + 1, assertions, ...told }
  const done = w.kernel.freeze({ ...contract, digest: contractDigest(contract) }, [{ class: "scope", by: planner, summary: "Agreed what it must do", why: "Written down.", task: null }], planner)
  // The step that wrote the list ends, and that is when a person is asked.
  if (done.ok && w.kernel.mustAgree(goal)) w.goalStep(goal, "plan", { kind: "ok" })
  return done
}
const point = (id: string, who: string | undefined, title: string): Assertion => ({ ...assertion(id), title, ...(who ? { who } : {}) })
const answer = (w: World, option: string, text = "") => w.kernel.run({ kind: "question.answer", question: w.store.questions("open")[0]!.id, option, text }, PERSON)

test("the question says what it will do by who does it, what was assumed, what will not be there and what is not promised", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await wish(w)
  const told = { says: "People book by themselves. Nobody has to call.", assumed: ["Customers can book seven days ahead"], absent: ["Customers cannot pay online"], left: [{ title: "Two people never get the same time.", why: "Nobody found a way to show that it holds." }] }
  const points = [point("VAL-1", "you", "You see your appointments of today"), point("VAL-2", "your customers", "Your customers see which times are free"), point("VAL-3", "Your customers", "A time that is taken cannot be booked again")]
  expect(freeze(w, goal, points, told).ok).toBe(true)
  const [asked] = w.store.questions("open")
  expect(asked!.question).toBe("Is this what you want: Customers can book a time?")
  expect(asked!.advice).toBe([
    "Agree if these 3 points are what you want. Nothing is made before you agree. It may cost up to $5.", told.says,
    "You left this open, and it was read as follows:", "- Customers can book seven days ahead",
    "This will not be there:", "· Customers cannot pay online",
    "This is not promised:", "· Two people never get the same time. Nobody found a way to show that it holds.",
    "What it will do:",
    "Your customers:", "- Your customers see which times are free", "- A time that is taken cannot be booked again",
    "You:", "- You see your appointments of today",
  ].join("\n"))
  expect(w.store.contract(goal)).toMatchObject(told)
})

test("an older list, without who and without anything beside it, is asked about as before", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await wish(w)
  freeze(w, goal, [assertion("VAL-1"), assertion("VAL-2")])
  expect(w.store.questions("open")[0]!.advice).toBe("Agree if these 2 points are what you want. Nothing is made before you agree. It may cost up to $5.\nWhat it will do:\n- Title of VAL-1\n- Title of VAL-2")
})

test("a list that was sent back is written again with what was said, and a second note does not lose the first", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await wish(w)
  freeze(w, goal, [assertion("VAL-1")])
  expect((await answer(w, "no", "Also on Saturday.")).ok).toBe(true)
  expect(w.kernel.sentBack(goal)).toBe("Also on Saturday.")
  await w.kernel.run({ kind: "plan.reject", goal, note: "And not on Monday." }, PERSON)
  expect(w.kernel.sentBack(goal)).toBe("Also on Saturday.\n\nAnd not on Monday.")
  freeze(w, goal, [assertion("VAL-1"), assertion("VAL-2")])
  expect(w.kernel.sentBack(goal)).toBeNull()
})

test("when not one point could be agreed the person is asked once, and what they say reaches the planner", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await wish(w)
  w.goalStep(goal, "plan", refused("nothing_agreed", "Nothing could be agreed."))
  expect(w.store.goal(goal)).toMatchObject({ state: "paused", held: null, tries: 0, reason: "Nobody could turn this wish into points that can be shown. Waiting for a person to say more." })
  const open = w.store.questions("open")
  expect(open).toHaveLength(1)
  expect(open[0]).toMatchObject({ class: "direction", goal, task: null, question: "What should somebody be able to do when this is finished: Customers can book a time?" })
  expect(open[0]!.options.map(({ key, leadsTo }) => [key, /\byour note\b/i.test(leadsTo)])).toEqual([["again", true], ["cancel", false]])
  expect((await answer(w, "again", "They pick a free half hour and leave their name.")).ok).toBe(true)
  expect(w.store.goal(goal)).toMatchObject({ state: "draft", tries: 0, held: null })
  expect(w.kernel.sentBack(goal)).toBe("They pick a free half hour and leave their name.")
  expect(w.store.questions("open")).toEqual([])
  // The next list settles it: what was said is in it.
  freeze(w, goal, [assertion("VAL-1")])
  expect(w.kernel.sentBack(goal)).toBeNull()
})

test("or they drop the wish", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await wish(w)
  w.goalStep(goal, "plan", refused("nothing_agreed", "Nothing could be agreed."))
  expect((await answer(w, "cancel")).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("canceled")
})

test("who does it and how the world is belong to what was agreed", async () => {
  const w = world(), goal = await wish(w), ready: Assertion = { ...point("VAL-1", "your customers", "A time that has passed is gone"), given: { now: "Tuesday 08:30", before: ["The owner set the password Chair-482!."], visitors: [{ name: "Anna", on: "phone" }] } }
  expect(freeze(w, goal, [ready, assertion("VAL-2")]).ok).toBe(true)
  expect(w.store.contract(goal)!.assertions[0]).toEqual(ready)
  // Another world is another promise, so only a person may take the old one away.
  expect(freeze(w, goal, [{ ...ready, given: { now: "Tuesday 17:30" } }, assertion("VAL-2")]).needsPerson).toBe(true)
  // A correction of the words leaves the rest as it is.
  await w.add(goal, { fulfils: ["VAL-1", "VAL-2"] })
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, PERSON)
  expect(w.kernel.correct(goal, [{ id: "VAL-1", behaviour: "At 08:30 the page offers 09:00 and not 08:00." }], { class: "scope", by: "agent:rescuer-1", summary: "Corrected VAL-1", why: "It said two things.", task: null }, "agent:rescuer-1").ok).toBe(true)
  expect(w.store.contract(goal)!.assertions[0]).toEqual({ ...ready, behaviour: "At 08:30 the page offers 09:00 and not 08:00." })
  for (const given of [{ now: 5 }, { before: "one" }, { before: [""] }, { visitors: [{ name: "Anna", on: "watch" }] }, { other: true }]) expect(freeze(w, goal, [{ ...ready, given: given as never }, assertion("VAL-2")]).ok).toBe(false)
})
