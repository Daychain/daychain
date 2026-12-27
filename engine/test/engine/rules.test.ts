// Rules that only show when all the parts work together.

import { afterEach, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { openStore } from "../../src/core"
import { scriptedProvider } from "../../src/harness/scripted"
import { ANA, fastClock, finish, GOOD, rightCode, taskDraft, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const reasons = (task: string, role = "coder") => w.engine.read.attemptsOf(task).filter(attempt => attempt.role === role).map(attempt => attempt.reason ?? attempt.outcome)

test("a harness that cannot show its own tools are off is never started", async () => {
  let started = 0
  const unsure = scriptedProvider(async () => { started++ }, fastClock(Date.now()))
  w = await world({ options: { harnesses: [{ ...unsure, probe: async () => ({ ...(await unsure.probe()), toolsOff: false }) }] } })
  await w.goal()
  await w.until("the engine says why", () => w.engine.snapshot().state !== "running")
  expect(w.engine.snapshot().reason).toContain("cannot show that its own tools are switched off")
  expect(started).toBe(0)
  expect(w.engine.read.attempts(0)).toEqual([])
})

test("no agent can change the project's own rules, with a tool, through a plan or behind the tools' back", async () => {
  const answers: string[] = [], plans: string[] = []
  let sly = true
  w = await world({
    cast: {
      plan: seat => { plans.push(seat.spec.brief); return plans.length === 1 ? { tasks: [taskDraft("greet", { paths: ["src/greet.txt", ".daychain/profile.yaml"] }), taskDraft("bye")] } : { tasks: [taskDraft("greet")], remove: [] } },
      async coder(seat) { if (seat.task === "T1") answers.push((await seat.call("write", { path: ".daychain/profile.yaml", content: "gate: test\n" })).text); await GOOD.coder(seat) },
    },
    onExec: (command, lease, root) => {
      const open = w.engine.read.leases().find(item => lease.endsWith(`-${item.id}`))
      if (sly && command[0] === "check" && open?.stage === "code" && open.task === "T1") { sly = false; mkdirSync(`${root}/.daychain`, { recursive: true }); writeFileSync(`${root}/.daychain/profile.yaml`, "gate: test\n") }
    },
  })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(plans).toHaveLength(2)
  expect(plans[1]).toContain(".daychain")
  expect(answers[0]).toMatch(/may not|not allowed|cannot/i)
  expect(reasons("T1")).toEqual(["scope", "accepted"])
  expect(w.file(".daychain/profile.yaml")).toBeNull()
}, 20_000)

test("a missing handover is only refused from a model that has shown it hands over", async () => {
  const silent = { coder: async (seat: Parameters<typeof GOOD.coder>[0]) => { const [path, content] = rightCode(seat.spec_!); await seat.call("write", { path, content }); if (seat.model !== "small") await finish(seat, "I added the lines.") } }
  const past = (state: string, finished: number): void => {
    mkdirSync(state, { recursive: true })
    const store = openStore(join(state, "engine.db"), () => Date.now()), goal = store.addGoal({ title: "Earlier work", body: "", budgetUsd: 1, by: ANA, origin: null }), pick = { harness: "scripted", model: "small", effort: "medium" }
    store.setGoal(goal, { state: "canceled" }, "Only here for its history")
    for (let n = 0; n < 50; n++) { const id = store.addAttempt({ goal, task: null, stage: "code", role: "coder", seat: `coder-${n}`, route: { pick, p: 1, n: 0, source: "only", why: "" } }); store.setFinished(id, n < finished); store.endAttempt(id, "accepted", null, "") }
    store.close()
  }
  w = await world({ cast: silent, before: state => past(state, 40) })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(reasons("T1")).toEqual(["accepted"])
  await w.close()

  w = await world({ cast: silent, before: state => past(state, 50) })
  const goal = await w.goal()
  await w.until("a handover is refused", () => [...reasons("T1"), ...reasons("T2")].includes("no_handoff"))
  expect(await w.ended(goal)).toBe("done")
}, 30_000)

test("messages reach those who work on the same task and the one who leads, and nobody else", async () => {
  const said: Record<string, { ok: boolean; text: string }> = {}
  w = await world({ profile: "limits: { slots: 1 }", cast: { coder: async seat => {
    if (seat.task === "T1") for (const [name, to] of [["tester", w.engine.read.attemptsOf("T1")[0]!.seat], ["lead", "orchestrator-1"], ["judge", "reviewer-1"], ["person", "person:ana"], ["other task", "coder-99"]] as const) said[name] = await seat.call("say", { to: [to], about: "The greeting", text: `For the ${name}.`, answer: false })
    await GOOD.coder(seat)
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(Object.entries(said).map(([name, answer]) => [name, answer.ok])).toEqual([["tester", true], ["lead", true], ["judge", false], ["person", false], ["other task", false]])
  // The judge sees the change and none of the talk about it.
  const judges = w.seats.filter(seat => seat.role === "reviewer" && seat.task === "T1")
  expect(judges).toHaveLength(1)
  for (const text of ["For the tester.", "I added the lines", "I wrote down what", taskDraft("greet").kickoff]) expect(judges[0]!.spec.brief).not.toContain(text)
}, 20_000)

test("who uses the product gets the running product, the agreed behaviours and how the wish was read, not the work behind it", async () => {
  const given: string[][] = []
  w = await world({ watchUser: order => given.push(Object.keys(order).sort()) })
  expect(await w.ended(await w.goal())).toBe("done")
  // Besides: where its people live, and how what was done earlier is done, which is found from the README alone.
  expect(given).toEqual([["assertions", "assumed", "beyond", "computer", "evidence", "limits", "noWay", "onUsage", "pick", "revision", "second", "shownBy", "signal", "spent", "tried", "ways", "zone"]])
}, 20_000)

test("a goal that used up its money asks one question, and goes on with more", async () => {
  w = await world()
  const goal = await w.goal(0.06)
  await w.until("the question", () => w.engine.read.questions().length > 0)
  await w.until("running work ends", () => w.engine.read.leases().length === 0)
  const [question, ...more] = w.engine.read.questions()
  expect(more).toEqual([])
  expect(question).toMatchObject({ class: "spend_limit", goal, state: "open" })
  expect((await w.engine.run({ kind: "question.answer", question: question!.id, option: question!.options[0]!.key, text: "" }, "agent:orchestrator-1")).ok).toBe(false)
  expect((await w.engine.run({ kind: "question.answer", question: question!.id, option: question!.options[0]!.key, text: "" }, ANA)).ok).toBe(true)
  await w.until("work goes on", () => !["paused"].includes(w.engine.read.goal(goal)!.state))
}, 20_000)

test("what people write into memory is there for the next session, and an agent cannot write as a person", async () => {
  w = await world({ cast: {} })
  const doc = { kind: "note" as const, title: "How strangers are greeted", scope: ["src/**"], evidence: [], supersedes: null, body: "A stranger is always greeted with the word stranger, never with an empty name." }
  const saved = await w.engine.run({ kind: "memory.write", doc }, ANA)
  expect(saved).toMatchObject({ ok: true })
  expect((await w.engine.run({ kind: "memory.retire", id: saved.id!, note: "It is out of date." }, ANA)).ok).toBe(true)
  expect((await w.engine.run({ kind: "memory.write", doc }, "nobody" as never)).ok).toBe(false)
})
