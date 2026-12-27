// A question for a person reaches a person, and the answer reaches the work.

import { afterEach, expect, test } from "bun:test"
import { ANA, GOOD, taskDraft, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const legal = { question: "May we copy the greeting from the other product?", class: "legal", advice: "No. Write our own.", options: [{ label: "Yes", leadsTo: "We copy it." }, { label: "No", leadsTo: "We write our own." }] }

test("no model answers a legal question, and nothing is merged against a no", async () => {
  const told: string[] = []
  w = await world({ cast: {
    plan: () => ({ tasks: [taskDraft("greet"), taskDraft("bye")] }),
    async coder(seat) { if (seat.task === "T1" && seat.nth === 1) told.push((await seat.call("ask", legal)).text); await GOOD.coder(seat) },
  } })
  const goal = await w.goal()
  await w.until("the question is open", () => w.engine.read.questions().length === 1)
  await w.until("the other task is merged", () => w.engine.read.task("T2")!.status === "done")
  await w.until("the change waits", () => w.engine.read.task("T1")!.stage === "check" && !w.engine.read.leaseOf("T1"))
  const [question] = w.engine.read.questions()
  expect(question).toMatchObject({ class: "legal", task: "T1" })
  expect(told[0]).toContain(`question ${question!.id}`)
  expect(w.seats.filter(seat => seat.role === "orchestrator")).toEqual([])
  expect(new Set(w.landed().map(item => item.task))).toEqual(new Set(["T2"]))

  await w.engine.run({ kind: "question.answer", question: question!.id, option: "b", text: "Our own words only." }, ANA)
  expect(await w.ended(goal)).toBe("done")
  const [before, after] = w.seats.filter(seat => seat.role === "coder" && seat.task === "T1"), judge = w.seats.find(seat => seat.role === "reviewer" && seat.task === "T1")
  expect(before!.spec.brief).not.toContain("Our own words only.")
  for (const seat of [after!, judge!]) expect(seat.spec.brief).toContain("Decision: No. Our own words only.")
}, 20_000)
