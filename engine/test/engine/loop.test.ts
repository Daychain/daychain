import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import type { Principal } from "../../src/contract"
import { ANA, ASSERTIONS, contentOf, finish, GOOD, listed, rightCode, type Seat, taskDraft, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const attempts = (task: string, role: string) => w.engine.read.attemptsOf(task).filter(attempt => attempt.role === role)
const outcomes = (task: string, role = "coder") => attempts(task, role).map(attempt => attempt.reason ?? attempt.outcome)
const perTask = () => w.landed().reduce<Record<string, string[]>>((all, { task, subject }) => ({ ...all, [task]: [...(all[task] ?? []), subject] }), {})

describe("a goal", () => {
  test("lands two features, each with its tests first, and ends with everything shown to work", async () => {
    const gates: string[] = []
    w = await world({ onExec: (command, lease) => { if (command[1] === "all") gates.push(lease) } })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    expect(perTask()).toEqual({ T1: ["T1: tests", "T1: Teach the program to greet"], T2: ["T2: tests", "T2: Teach the program to bye"] })
    expect(w.file("src/greet.txt")).toBe(contentOf("src/greet.txt").trim())
    // The second one to land was checked again on top of the first.
    expect(new Set(gates).size).toBe(3)
    expect(w.driver.left()).toEqual([])
    expect(w.bench.git("status", "--porcelain")).toBe("")
  }, 20_000)

  test("the thread holds what the agents wrote themselves, and the engine speaks as itself", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) { await finish(seat, "I believe this is complete."); return }; await GOOD.coder(seat) } } })
    await w.ended(await w.goal())
    const thread = w.engine.read.messagesOn("T1").map(({ from, kind, body }) => ({ from, kind, body }))
    expect(thread[0]).toEqual({ from: "agent:planner-1", kind: "kickoff", body: taskDraft("greet").kickoff })
    expect(thread).toContainEqual({ from: attemptActor("T1", "tester"), kind: "handoff", body: "I wrote down what src/greet.txt has to say." })
    expect(thread).toContainEqual({ from: "system", kind: "notice", body: "Nothing was changed." })
    expect(thread.at(-1)).toEqual({ from: attemptActor("T1", "reviewer"), kind: "decision", body: "I compared every line with the task and found no defect." })
    const written = [taskDraft("greet").kickoff, "I believe this is complete.", "I wrote down what src/greet.txt has to say.", "I added the lines to src/greet.txt.", "I compared every line with the task and found no defect."]
    for (const message of thread) if (message.from.startsWith("agent:")) expect(written).toContain(message.body)
  }, 20_000)
  const attemptActor = (task: string, role: string): Principal => `agent:${attempts(task, role)[0]!.seat}`

  test("waits for a person where the project asks for one", async () => {
    let written = 0
    w = await world({ profile: "autonomy: { plan: ask, merge: ask }", cast: { contract: () => listed(ASSERTIONS.map(one => (written && one.id === "VAL-GREET-002" ? { ...one, title: "It greets a stranger warmly" } : one)), (written++, ["Somebody without a name is a stranger."])) } })
    const goal = await w.goal()
    await w.until("the plan waits", () => w.engine.read.goal(goal)!.state === "planned")
    await Bun.sleep(100)
    // What done means is agreed first. No model has cut it into tasks yet.
    const [question] = w.engine.snapshot().questions, plans = () => w.seats.filter(seat => /validation contract for one goal/.test(seat.spec.system)).length
    expect(w.engine.snapshot().questions).toHaveLength(1)
    expect(`${question!.question} ${question!.advice}`).toContain("The program says Hello, Ana")
    // What the goal left open was filled in for the person, who is most likely to see just that differently.
    expect(question!.advice).toContain("You left this open, and it was read as follows:\n- Somebody without a name is a stranger.\n")
    expect(w.engine.read.tasks()).toEqual([])
    expect((await w.engine.run({ kind: "plan.approve", goal, note: "" }, "agent:orchestrator-1")).ok).toBe(false)
    expect((await w.engine.run({ kind: "plan.reject", goal, note: "Greet strangers more warmly." }, ANA)).ok).toBe(true)
    await w.until("the changed plan waits", () => plans() === 2 && w.engine.read.goal(goal)!.state === "planned")
    expect(w.engine.read.contracts(goal).map(contract => contract.version)).toEqual([1, 2])
    expect(w.seats.filter(seat => /validation contract for one goal/.test(seat.spec.system)).at(-1)!.spec.brief).toContain("Greet strangers more warmly.")
    expect((await w.engine.run({ kind: "plan.approve", goal, note: "" }, ANA)).ok).toBe(true)
    await w.until("the tasks are there", () => w.engine.read.tasks().length === 2)
    for (const task of ["T1", "T2"]) {
      await w.until(`${task} waits for approval`, () => w.engine.read.task(task)!.stage === "merge" && w.engine.waiting().some(item => item.id === task))
      expect(perTask()[task]).toBeUndefined()
      expect((await w.engine.run({ kind: "merge.approve", task, note: "" }, ANA)).ok).toBe(true)
    }
    expect(await w.ended(goal)).toBe("done")
  }, 20_000)

  test("a behaviour that does not work for the user becomes a finding and a fix task that lands", async () => {
    w = await world({ cast: {
      // Nobody tests or writes the line for strangers until somebody who uses the product misses it.
      async tester(seat) { if (seat.spec_!.kind === "fix") return GOOD.tester(seat); await seat.call("write", { path: seat.spec_!.testPaths[0], content: seat.task === "T1" ? "expect src/greet.txt hello = Hello, Ana\n" : "expect src/bye.txt bye = Goodbye, Ana\n" }); await finish(seat, "I tested the named person.") },
      async coder(seat) { if (seat.spec_!.kind === "fix" || seat.task === "T2") return GOOD.coder(seat); await seat.call("write", { path: "src/greet.txt", content: "hello = Hello, Ana\n" }); await finish(seat, "I greet people by name.") },
    } })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    const fix = w.engine.read.task("T3")!
    expect(fix.spec).toMatchObject({ kind: "fix", fixOf: "T1", fulfils: ["VAL-GREET-002"] })
    expect(w.engine.read.findings(goal).map(({ assertion, state }) => ({ assertion, state }))).toEqual([{ assertion: "VAL-GREET-002", state: "fixed" }])
    expect(w.engine.read.validations(goal)).toHaveLength(2)
    expect(w.file("src/greet.txt")).toContain("nobody = Hello, stranger")
    expect(Object.keys(perTask()).sort()).toEqual(["T1", "T2", "T3"])
  }, 20_000)

  test("ends with exceptions that name what is not proven when the fixes do not help", async () => {
    w = await world({ profile: "limits: { fixRounds: 1 }", cast: {
      async tester(seat) { await seat.call("write", { path: seat.spec_!.testPaths[0], content: `expect ${seat.spec_!.paths[0]} round${seat.task} = 1\n` }); await finish(seat, "I tested something else.") },
      async coder(seat) { const path = seat.spec_!.paths[0]!, lines = path.includes("greet") ? "hello = Hello, Ana\n" : contentOf(path); await seat.call("write", { path, content: `${lines}round${seat.task} = 1\n${seat.spec_!.fixOf ? `round${seat.spec_!.fixOf} = 1\n` : ""}` }); await finish(seat, "I made the tests pass.") },
    } })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done_with_exceptions")
    expect(w.engine.read.goal(goal)!.reason).toContain("VAL-GREET-002")
    expect(w.engine.read.goal(goal)!.reason).not.toContain("VAL-BYE")
  }, 20_000)
})

describe("a coder that", () => {
  test("writes outside its paths is refused, also when the write goes around the tools", async () => {
    let direct: { ok: boolean; text: string } | null = null, sly = true
    w = await world({
      cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) direct = await seat.call("write", { path: "src/base.txt", content: "name = Mine\n" }); await GOOD.coder(seat) } },
      // Product code that runs in a check can write anywhere in the computer.
      onExec: (command, lease, root) => { const coder = attempts("T1", "coder")[0]; if (sly && command[0] === "check" && coder && w.engine.read.leases().some(open => open.attempt === coder.id && lease.endsWith(`-${open.id}`))) { sly = false; writeFileSync(`${root}/src/base.txt`, "name = Mine\n") } },
    })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(direct!.ok).toBe(false)
    expect(outcomes("T1")).toEqual(["scope", "accepted"])
    expect(attempts("T1", "coder")[0]!.detail).toContain("src/base.txt")
    expect(w.file("src/base.txt")).toBe("name = Greeter")
  }, 20_000)

  test("edits the tests is refused, also when the write goes around the tools", async () => {
    let direct: { ok: boolean; text: string } | null = null, sly = true
    w = await world({
      cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) { direct = await seat.call("write", { path: "test/greet.test", content: "" }); await seat.call("run", { check: "test" }); return void (await finish(seat, "All tests pass now.")) } await GOOD.coder(seat) } },
      onExec: (command, lease, root) => { const coder = attempts("T1", "coder")[0]; if (sly && command[0] === "check" && coder && w.engine.read.leases().some(open => open.attempt === coder.id && lease.endsWith(`-${open.id}`))) { sly = false; writeFileSync(`${root}/test/greet.test`, "") } },
    })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(direct!.ok).toBe(false)
    expect(outcomes("T1")).toEqual(["scope", "accepted"])
    expect(attempts("T1", "coder")[0]!.detail).toContain("test/greet.test")
    expect(w.file("test/greet.test")).toContain("expect src/greet.txt nobody")
  }, 20_000)

  test("claims success with failing checks goes back with the exact output, and the next one starts from it", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.task !== "T1" || seat.nth > 1) return GOOD.coder(seat); await seat.call("write", { path: "src/greet.txt", content: "hello = Hi\n" }); await finish(seat, "Everything passes, I checked it twice.") } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["gate", "accepted"])
    const second = w.seats.find(seat => seat.task === "T1" && seat.role === "coder" && seat.nth === 2)!
    expect(second.spec.brief).toContain('test/greet.test: hello in src/greet.txt should be "Hello, Ana"')
    expect(second.spec.brief).toContain("Everything passes, I checked it twice.")
    // The reviewer judges the change and never hears what its author says about it.
    for (const seat of w.seats.filter(item => item.role === "reviewer" && item.task === "T1")) expect(seat.spec.brief).not.toContain("I added the lines")
  }, 20_000)

  test("never finishes is stopped at its limit and somebody else goes on", async () => {
    w = await world({ profile: "budgets: { attemptMinutes: 1 }", cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) await new Promise(() => {}); await GOOD.coder(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["budget", "accepted"])
    expect(w.driver.left()).toEqual([])
  }, 20_000)

  test("stops without handing over still has its work judged", async () => {
    w = await world({ cast: { coder: async seat => { const [path, content] = rightCode(seat.spec_!); await seat.call("write", { path, content }) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["accepted"])
    expect(w.engine.read.handoff(attempts("T1", "coder")[0]!.id)!.derived).toBe(true)
    expect(w.engine.read.messagesOn("T1").filter(message => message.from === `agent:${attempts("T1", "coder")[0]!.seat}`)).toEqual([])
  }, 20_000)

  test("crashes is not held against the task, and the work is done again", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) throw new Error("the model program died"); await GOOD.coder(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("T1", "coder").map(attempt => attempt.outcome)).toEqual(["infra", "accepted"])
    expect(attempts("T1", "coder")[0]).toMatchObject({ reason: null, detail: expect.stringMatching(/^small: .*the model program died/) })
  }, 20_000)

  test("says what it is about to look up is judged by its answer, not by that", async () => {
    w = await world({ cast: { async reviewer(seat) { seat.say("I'll read the files around this change first."); await seat.call("tool_search", { query: "ref_load" }); return GOOD.reviewer(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    // One question each. Asking again would have cost a whole session.
    for (const task of ["T1", "T2"]) expect(outcomes(task, "reviewer")).toEqual(["accepted"])
    expect(w.seats.filter(seat => seat.role === "reviewer" && seat.task === "T1")).toHaveLength(1)
  }, 20_000)

  test("answers a question on the way is on record for as long as that took, not until the step ends", async () => {
    let tried = 0
    w = await world({ options: { userTest: async order => { tried = order.assertions.length; await Bun.sleep(400); throw new Error("no browser") } } })
    const goal = await w.goal()
    await w.until("the trial ends", () => w.engine.read.attempts(0).some(attempt => attempt.role === "user_tester" && attempt.ended !== null))
    const [trial, reader] = ["user_tester", "reviewer"].map(role => w.engine.read.attempts(0).find(attempt => attempt.goal === goal && attempt.task === null && attempt.role === role && (role !== "reviewer" || attempt.id > w.engine.read.attemptsOf("T2").at(-1)!.id)))
    expect(tried).toBeGreaterThan(0)
    // Sixty times as fast, so the trial alone takes 24 seconds.
    expect(trial!.ended! - reader!.ended!).toBeGreaterThan(20_000)
  }, 20_000)

  test("cannot be reached to check what was agreed does not have it written again", async () => {
    let down = 2
    w = await world({ cast: { checker: seat => { if (down-- > 0) throw new Error("overloaded"); return GOOD.checker(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(w.seats.filter(seat => seat.role === "planner" && /validation contract for one goal/.test(seat.spec.system))).toHaveLength(1)
    expect(w.seats.filter(seat => /check a validation contract/.test(seat.spec.system))).toHaveLength(3)
  }, 20_000)

  test("says twice that the task cannot be done gets the task repaired instead of a stronger model", async () => {
    w = await world({ cast: {
      coder: async seat => { if (seat.task === "T1" && !attempts("T1", "rescuer").length) return void (await finish(seat, "", { status: "blocked", blockedBecause: "The goal names a file that I may not write.", handoff: { summary: "I stopped before changing anything.", done: [], notDone: [], issues: [], files: [], next: "" } })); await GOOD.coder(seat) },
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["blocked", "blocked", "accepted"])
    expect(attempts("T1", "rescuer")).toHaveLength(1)
    expect(attempts("T1", "senior")).toHaveLength(0)
    expect(w.seats.find(seat => seat.task === "T1" && seat.role === "coder" && seat.nth === 3)!.spec.brief).toContain("Copy the lines from the task one by one.")
  }, 20_000)
})

describe("around the work", () => {
  test("what was agreed and cannot all be true is put right without a person, and stands in the record", async () => {
    const wrong = { ...ASSERTIONS[1]!, behaviour: 'A person starts the program with the word "nobody" and sees the line "Hello, Ana" with exit code 0.' }, stuck = { summary: "I stopped before changing anything.", done: [], notDone: [], issues: [], files: [], next: "" }
    w = await world({ profile: "autonomy: { plan: ask }", cast: {
      contract: () => listed([ASSERTIONS[0]!, wrong, ...ASSERTIONS.slice(2)]),
      coder: async seat => { if (seat.spec.brief.includes(wrong.behaviour)) return void (await finish(seat, "", { status: "blocked", blockedBecause: "A stranger cannot be greeted as Ana.", handoff: stuck })); await GOOD.coder(seat) },
      rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), way: "correct", instruction: "It is called Hello, stranger, and the text wants Hello, Ana for somebody without a name.", corrected: [{ id: "VAL-GREET-002", behaviour: ASSERTIONS[1]!.behaviour }] }),
    } })
    const goal = await w.goal()
    await w.until("the plan waits", () => w.engine.read.goal(goal)!.state === "planned")
    expect((await w.engine.run({ kind: "plan.approve", goal, note: "" }, ANA)).ok).toBe(true)
    expect(await w.ended(goal)).toBe("done")
    // The person said yes to what it is called, and that has not changed.
    expect(w.engine.snapshot().questions).toEqual([])
    expect(w.engine.read.contracts(goal).map(contract => contract.assertions[1]!.behaviour)).toEqual([wrong.behaviour, ASSERTIONS[1]!.behaviour])
    expect(w.engine.read.decisions(0).find(decision => decision.summary.startsWith("Corrected what was agreed"))).toMatchObject({ class: "scope", by: attemptOf("T1", "rescuer"), why: expect.stringContaining(`VAL-GREET-002 said: ${wrong.behaviour} It now says: ${ASSERTIONS[1]!.behaviour}`) })
    // The tests asked for the wrong thing as well.
    expect(attempts("T1", "tester")).toHaveLength(2)
  }, 20_000)
  const attemptOf = (task: string, role: string): Principal => `agent:${attempts(task, role)[0]!.seat}`

  test("a finding that turns out to be wrong costs no new round", async () => {
    w = await world({ cast: {
      reviewer: () => ({ verdict: "refuse", why: "It never starts.", earlier: [], findings: [{ severity: "major", where: "not in the change", what: "The program cannot read a line with a comma.", example: "Start it with a name. It throws because of the comma, and should greet.", assertion: null }] }),
      second: seat => ({ findings: (GOOD.second(seat) as { findings: object[] }).findings.map(one => ({ ...one, holds: false, why: "A comma is an ordinary letter here, and the tests read such a line." })) }),
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["accepted"])
    expect(w.engine.read.findings("G1").map(finding => finding.state)).toEqual(["rejected", "rejected"])
  }, 20_000)

  test("tests that already pass prove nothing and are written again", async () => {
    w = await world({ cast: { tester: async seat => { if (seat.task !== "T1" || seat.nth > 1) return GOOD.tester(seat); await seat.call("write", { path: "test/greet.test", content: "expect src/base.txt name = Greeter\n" }); await finish(seat, "Here is a test.") } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1", "tester")).toEqual(["check", "accepted"])
  }, 20_000)

  test("a finding of the reviewer goes back to a coder in the reviewer's words", async () => {
    // The second coder adds a line for the stranger to what is there.
    const coder = async (seat: Seat) => { if (seat.task === "T1" && seat.nth === 2) { const [path, content] = rightCode(seat.spec_!); await seat.call("write", { path, content: `${content}stranger = friend\n` }); return void await finish(seat, "The stranger has a line now.") } await GOOD.coder(seat) }
    w = await world({ cast: { coder, reviewer: seat => {
      if (seat.task !== "T1") return GOOD.reviewer(seat)
      const known = w.engine.read.findings("G1")[0]
      return known ? { verdict: "accept", why: "The stranger is greeted now.", earlier: [{ id: known.id, state: "fixed", why: "The line is there now." }], findings: [] }
        : { verdict: "refuse", why: "One case is wrong.", earlier: [], findings: [{ severity: "major", where: "src/greet.txt:2", what: "A stranger gets the wrong words.", example: "Start it without a name. It prints nothing where it should greet a stranger.", assertion: "VAL-GREET-002" }] }
    } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(outcomes("T1")).toEqual(["review", "accepted"])
    expect(w.seats.find(seat => seat.task === "T1" && seat.role === "coder" && seat.nth === 2)!.spec.brief).toContain("A stranger gets the wrong words.")
    expect(w.engine.read.findings("G1").map(finding => finding.state)).toEqual(["fixed"])
  }, 20_000)

  test("a sensitive path is signed by a model that wrote none of it", async () => {
    w = await world({ profile: "paths: { sensitive: ['src/greet.txt'] }" })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("T1", "signer").map(attempt => attempt.pick.model)).toEqual(["signer"])
    expect(attempts("T2", "signer")).toEqual([])
  }, 20_000)

  test("a cap that is reached stops new work and says so", async () => {
    w = await world({ profile: "budgets: { dayUsd: 0.12 }" })
    await w.goal()
    await w.until("the cap is reached", () => w.engine.snapshot().state === "stopped")
    expect(w.engine.snapshot().reason).toMatch(/spend|limit|budget/i)
    await w.until("running work ends", () => w.engine.read.leases().length === 0)
    const before = w.engine.read.attempts(0).length
    await Bun.sleep(150)
    expect(w.engine.read.attempts(0)).toHaveLength(before)
  }, 20_000)

  test("a model that keeps failing is left out while the rest goes on", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.model === "small") throw new Error("connection refused"); await GOOD.coder(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(w.engine.read.attempts(0).filter(attempt => attempt.role === "coder" && attempt.outcome === "accepted").map(attempt => attempt.pick.model)).toEqual(["medium", "medium"])
    expect(w.engine.read.breakers().length).toBeGreaterThan(0)
  }, 20_000)

  test("a question between colleagues is answered by the one who leads, and never reaches a person", async () => {
    let answer = ""
    w = await world({ cast: { coder: async seat => { if (seat.task === "T1") answer = (await seat.call("ask", { question: "Should the line end with a full stop?", class: "engineering" })).text; await GOOD.coder(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(answer).toContain("Use the simplest wording")
    expect(w.engine.read.messagesOn("T1").filter(message => message.kind === "question")).toHaveLength(1)
    expect(w.engine.read.questions()).toEqual([])
  }, 20_000)

  test("a person can stop one agent and pause the rest, and nothing that was made is lost", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.nth === 1 && seat.task === "T1") await new Promise(() => {}); await GOOD.coder(seat) } } })
    const goal = await w.goal()
    await w.until("the coder is at work", () => attempts("T1", "coder").length === 1)
    expect((await w.engine.run({ kind: "pause" }, ANA)).ok).toBe(true)
    expect((await w.engine.run({ kind: "agent.stop", attempt: attempts("T1", "coder")[0]!.id, note: "I want to look at it" }, ANA)).ok).toBe(true)
    await w.until("nothing runs", () => w.engine.read.leases().length === 0)
    expect(attempts("T1", "coder").map(attempt => attempt.outcome)).toEqual(["stopped"])
    expect(attempts("T1", "tester")).toHaveLength(1)
    expect((await w.engine.run({ kind: "resume" }, ANA)).ok).toBe(true)
    await w.until("T1 is settled", () => w.engine.read.task("T1")!.stage !== "code")
    expect(["done", "paused"]).toContain(await w.ended(goal))
  }, 20_000)
})
