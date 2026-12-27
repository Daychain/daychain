// What a person reads: who does what since when, what waits for them with the command for it, and what happened, as a story and not as a log.

import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectPort } from "../contract"
import { operation, sample, type Output } from "../operations"
import { createEvents } from "../src/events"
import { factoryWords, goalWords, taskWords } from "../src/pictures"
import { goalOf } from "../src/ports/shape"
import { attemptEnd, decisionStory, goalStory, isLast, planOf, taskStory, validationStory, workOf } from "../src/ports/story"
import { openApiStore } from "../src/store"

const NOW = new Date(2026, 11, 27, 12, 0).getTime(), MIN = 60_000
type Status = Output<"factory.status">
const of = <T>(thing: T, more: object): T => ({ ...thing, ...more })
const status = sample(operation("factory.status").out) as Status, found = sample(operation("goals.get").out) as Output<"goals.get">, agent = sample(operation("agents.get").out) as Output<"agents.get">
const project = (more: object = {}) => of(status.projects[0]!, { id: "shop", name: "Tea shop", state: "running", holds: [], working: 0, waiting: 0, waitsFor: null, spend: { today: 0, limit: 10, total: 0 }, ...more })
const goal = (more: object = {}) => of(found.goal, { id: "G1", project: "shop", title: "Show the teas", state: "running", reason: "", questions: 0, tasks: { all: 2, done: 0 }, created: NOW - 40 * MIN, updated: NOW - 5 * MIN, spent: 0, budget: null, ...more })
const task = (id: string, more: object = {}) => of(found.tasks[0]!, { id, project: "shop", goal: "G1", title: `Title ${id}`, status: "todo", stage: "ready", waiting: false, blockedBy: [], reason: "", ...more })
const coder = (more: object = {}) => of(agent.agent, { name: "Coder 1", role: "coder", task: "T1", goal: "G1", state: "working", since: NOW - 3 * MIN, ...more })
const words = (more: Partial<Parameters<typeof factoryWords>[0]> = {}) => factoryWords({ name: "home", projects: [project()], waiting: [], spend: { today: 0, limit: 10 }, trouble: [], finished: [], now: NOW, ...more })

describe("how it stands", () => {
  test("who does what, since when, and what comes then", () => {
    const text = words({ work: new Map([["shop", { goals: [goal()], agents: [coder()], tasks: [task("T1", { status: "in_progress" }), task("T2", { blockedBy: ["T1"] })] }]]) })
    expect(text).toContain('Coder 1 builds T1, "Title T1", since 11:57 (three minutes). Then it is tested, and another agent looks it over.')
    expect(text).toContain('T2, "Title T2", waits for T1.')
    expect(text).toStartWith("Nothing waits for you.")
    expect(text).not.toContain("$")
  })
  test("an agent with a name of its own is told with what it is", () => {
    const text = words({ work: new Map([["shop", { goals: [goal()], agents: [coder({ name: "Mara" })], tasks: [task("T1", { status: "in_progress" })] }]]) })
    expect(text).toContain("- Mara (coder) builds T1")
  })
  test("each thing that waits has the command that does something about it", () => {
    const text = words({ projects: [project({ waitsFor: "yes", state: "stopped" })], waiting: [{ kind: "approval", id: "shop", project: "shop", says: "An owner says yes.", since: NOW - 10 * MIN, you: true, do: "daychain approvals:give --project shop" }] })
    expect(text).toContain("One thing waits for you:")
    expect(text).toContain("daychain approvals:give --project shop")
    expect(text).not.toContain("Nothing waits")
  })
  test("nothing waits is only said when it is known", () => {
    expect(words({ projects: [project({ state: "unreachable" })] })).not.toContain("Nothing waits")
    // An engine that is just starting is no trouble, and says itself how long it takes.
    const text = words({ projects: [project({ state: "unreachable", waitsFor: "start" })] })
    expect(text).toContain("just starting")
    expect(text).not.toContain("does not answer")
  })
  test("without anything to do, the next command stands there", () => {
    expect(words()).toContain('Give it work with: daychain goal "')
    expect(words({ projects: [] })).toContain("daychain projects:create")
  })
  test("a goal that stands still began to wait when the last one who planned it ended, and not when it was made", () => {
    const raw = { id: "G1", title: "x", body: "", state: "paused", reason: "", budgetUsd: 5, created: 1_000, by: "anna", origin: null } as unknown as Parameters<typeof goalOf>[1]
    expect(goalOf("shop", raw, [], 0, 0, [{ goal: "G1", started: 2_000, ended: 9_000 }, { goal: "G2", started: 2_000, ended: 99_000 }] as never).updated).toBe(9_000)
  })
})

describe("a goal that is over", () => {
  const verdict = (assertion: string, result: string, observed = "I looked.") => ({ assertion, result, observed, evidence: [] })
  const points = ["VAL-A-001", "VAL-B-001", "VAL-C-001"].map((id, i) => of(found.contract!.assertions[0]!, { id, title: `Point ${"ABC"[i]}` }))
  const over = (more: object, verdicts: object[]) => goalWords(of(found, { goal: goal({ state: "done", tasks: { all: 2, done: 2 }, ...more }), contract: of(found.contract!, { assertions: points }), questions: [], findings: [], validation: of(found.validation!, { verdicts }) }) as never, NOW)
  test("what it can do now, what is not proven, how to try it and how to go on", () => {
    const text = over({ state: "done_with_exceptions" }, [verdict("VAL-A-001", "pass"), verdict("VAL-B-001", "fail", "The page was empty.")])
    expect(text).toContain('What it can do now:\n- "Point A"')
    expect(text).toContain('Not proven:\n- "Point B": it is not right. "The page was empty."\n- "Point C": it was not tried in the last check.')
    expect(text).toContain("daychain result")
    expect(text).toContain('daychain goal "')
    expect(text).toContain("It took 35 minutes.")
  })
  test("what the tester met beside the points is told, and not left in the record", () => {
    const met = { state: "done", reason: 'The engine says: "All 3 agreed behaviours are confirmed. The user also met: Reloading /booking gives an error 405."' }
    expect(over(met, points.map(({ id }) => verdict(id, "pass")))).toContain('which nobody has agreed on or repaired: "Reloading /booking gives an error 405."')
    expect(over({ state: "done", reason: 'The engine says: "All 3 agreed behaviours are confirmed."' }, [])).not.toContain("also met")
  })
  test("without a check nothing is called proven", () => {
    const text = goalWords(of(found, { goal: goal({ state: "done" }), contract: of(found.contract!, { assertions: points }), questions: [], findings: [], validation: null }) as never, NOW)
    expect(text).toContain("Nobody has tried out the finished product yet, so nothing of it is proven.")
    expect(text).not.toContain("What it can do now")
  })
})

test("whoever is at a task has the same name there as in the list of agents", () => {
  const it = sample(operation("tasks.get").out) as Output<"tasks.get">, attempt = of(it.attempts[0]!, { agent: "coder-1", outcome: "running", started: NOW - 3 * MIN }), o = of(it, { task: task("T1", { status: "in_progress", stage: "code" }), attempts: [attempt], findings: [], handoffs: [], change: null }) as never
  expect(taskWords(o, NOW, new Map([["coder-1", "Mara"]]))).toContain("Mara is at it since 11:57")
  expect(taskWords(o, NOW)).toContain("Coder 1 is at it since 11:57")
})
test("a task that waits for another says it once", () => {
  const it = sample(operation("tasks.get").out) as Output<"tasks.get">, text = taskWords(of(it, { task: task("T2", { blockedBy: ["T1"], reason: "It waits for T1." }), attempts: [], findings: [], handoffs: [], change: null }) as never, NOW)
  expect(text.match(/T1/g)).toHaveLength(1)
})

describe("what happened", () => {
  const on = 'G1, "Show the teas"'
  test("the lines of the engine become sentences, and what repeats another is small", () => {
    expect(goalStory(on, "Contract version 1 is frozen with 6 behaviours").small).toBe(true)
    expect(goalStory(on, "The plan is approved with 3 tasks")).toEqual({ says: `The plan for ${on} is ready: three tasks.` })
    expect(goalStory(on, "VAL-FISH-001 holds: Shows the teas")).toEqual({ says: 'Tried out: "Shows the teas" is proven.' })
    expect(goalStory(on, "VAL-FISH-001 does not hold: Shows the teas").says).toContain("is not right yet")
    expect(goalStory(on, "On hold: no model answers")).toEqual({ says: `${on}, does not go on at the moment: "no model answers"` })
    expect(goalStory(on, "No usable plan after 3 tries: it cannot be tested").says).toContain('After three tries there is no plan')
    expect(taskStory("T1", "Sent back (blocked): the total is wrong")).toEqual({ says: 'T1, is done once more: "the total is wrong"' })
    expect(attemptEnd("Coder 1", "T1", "Finished: all green")).toEqual({ says: "Coder 1 is done with T1.", small: true })
    expect(attemptEnd("Coder 1", "T1", "Lost, not the work's fault: the network broke").small).toBeUndefined()
    expect(decisionStory("anna", false, "Shall it?").small).toBe(true)
    expect(decisionStory("Orchestrator", true, "Leave the old page alone").small).toBeUndefined()
    expect(validationStory("5 of 6 behaviours confirmed")).toBe("The finished product was tried out: 5 of 6 points are proven.")
  })
  test("something that nobody knows here is still told, in quotation marks", () => {
    expect(goalStory(on, "Something quite new")).toEqual({ says: `${on}: "Something quite new"`, small: true })
    // What stands still is never small.
    expect(goalStory(on, "Something quite new", true).small).toBeUndefined()
  })
  test("only the last line of a goal ends it", () => {
    expect(["Done: every agreed behaviour is confirmed", "Finished with exceptions: one is not proven", "The goal was canceled. No", "Merged into agents as 1a2b3c4d."].every(isLast)).toBe(true)
    expect(["VAL-A-001 holds: x", "The checks passed. Waiting for a reviewer."].some(isLast)).toBe(false)
  })
  test("a planner that writes the list once more is told from one that makes the tasks", () => {
    const does = (state: string, reason: string) => workOf("planner", { on: "G1", whole: true, ...planOf({ state, reason }) })[0]
    expect(does("draft", "")).toBe("writes down what will be true when G1 is done")
    expect(does("contract", "What done means is agreed. Making the tasks.")).toBe("divides G1 into tasks")
    expect(does("contract", "The plan was sent back: the prices are missing")).toContain("writes down again")
    expect(does("contract", 'The engine says: "The plan was sent back: the prices are missing"')).toContain("writes down again")
  })
})

describe("told in time", () => {
  afterEach(() => { setSystemTime() })
  /** An engine whose connection breaks each time, after it stood for so long. */
  async function reading(stoodMs: number, enough: number): Promise<{ breaks: number; log: string[]; small: unknown[] }> {
    const home = mkdtempSync(join(tmpdir(), "story-")), store = openApiStore(join(home, "api.db")), log: string[] = [], events = createEvents({ store, now: Date.now, log: line => log.push(line) })
    let breaks = 0, clock = Date.now()
    const port = { id: "shop", kind: "engine", async *events(at: string | null) { if (at === null) yield { type: "task.changed", id: "T1", says: "Coder 1 is done with T1.", small: true, at: "1", data: null }; setSystemTime(clock += stoodMs); breaks++; throw new Error("The connection was closed.") } } as unknown as ProjectPort
    events.follow([port])
    for (let i = 0; i < 300 && breaks < enough; i++) await Bun.sleep(10)
    const small = store.all("SELECT small FROM event").map(row => row["small"])
    await events.close(); store.close(); rmSync(home, { recursive: true, force: true })
    return { breaks, log, small }
  }
  test("a quiet connection that ends is begun again at once, each time, and is no trouble", async () => {
    expect(await reading(10_000, 4)).toEqual({ breaks: 4, log: [], small: [1] })
  })
  test("one that does not come back is written down once", async () => {
    expect((await reading(0, 2)).log).toEqual(["The events of shop stopped, and it is tried again until they are back: The connection was closed."])
  })
})
