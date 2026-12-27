// Faults around the engine: the database, the computers, the models it may use
// and the proof it is handed.

import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { ComputerDriver, ModelPick, ValidationRun } from "../../src/contract"
import type { EngineOptions } from "../../src/engine"
import { ANA, contentOf, fastClock, finish, folderDriver, GOOD, honestUser, profileFor, type Seat, taskDraft, world, type World } from "./support"

let w: World
afterEach(() => w.close())
const attempts = (task: string, role: string) => w.engine.read.attempts(0).filter(attempt => attempt.task === task && attempt.role === role)
const homeOf = (state: string): string => join(dirname(state), "computers")

describe("the database", () => {
  test("finished work whose result cannot be stored is kept and stored later, and nothing new starts until then", async () => {
    w = await world({ cast: { plan: () => ({ tasks: [{ ...(GOOD.plan({} as never) as { tasks: object[] }).tasks[0], fulfils: ["VAL-GREET-001", "VAL-GREET-002", "VAL-BYE-001", "VAL-BYE-002"], paths: ["src/greet.txt", "src/bye.txt"] }] }), coder: async seat => {
      for (const file of seat.spec_!.paths) await seat.call("write", { path: file, content: contentOf(file) })
      await seat.call("finish", { status: "done", blockedBecause: "", handoff: { summary: "Both files are there.", done: [], notDone: [], issues: [], files: [], next: "" } })
    } } })
    const db = new Database(join(w.state, "engine.db"))
    db.run("CREATE TRIGGER full BEFORE INSERT ON change WHEN NEW.part = 'code' BEGIN SELECT RAISE(ABORT, 'the disk is full'); END")
    const goal = await w.goal()
    await w.until("the engine says what is wrong", () => w.engine.snapshot().reason.includes("the disk is full"))
    expect(w.engine.snapshot().state).toBe("stopped")
    await Bun.sleep(150)
    expect(attempts("T1", "coder").map(attempt => attempt.outcome)).toEqual(["running"])
    db.run("DROP TRIGGER full"); db.close()
    expect(await w.ended(goal)).toBe("done")
    expect(attempts("T1", "coder").map(attempt => attempt.outcome)).toEqual(["accepted"])
    expect(w.engine.snapshot().state).toBe("running")
  }, 25_000)

  test("a damaged search database is built again", async () => {
    w = await world({ before: state => { mkdirSync(state, { recursive: true }); writeFileSync(join(state, "context.db"), "this is no database".repeat(500)) } })
    expect(await w.ended(await w.goal())).toBe("done")
  }, 25_000)
})

describe("the computers", () => {
  /** Computers as in every other test, with a switch for each way they can fail. */
  function brittle() {
    let inner: ReturnType<typeof folderDriver>
    const at = { down: false, broken: (_lease: string): boolean => false, refused: 0 }, options: Partial<EngineOptions> = {}
    const before = (state: string): void => {
      inner = folderDriver(homeOf(state))
      options.driver = {
        ...inner,
        probe: async () => (at.down ? { ok: false, reason: "Docker does not answer." } : { ok: true, reason: "" }),
        create: async order => { if (at.down || at.broken(order.lease)) { at.refused++; throw new Error("connect ENOENT docker.sock") } return inner.create(order) },
      } satisfies ComputerDriver
    }
    return { at, options, before }
  }

  test("while none can be made everything waits; nothing is set aside or counted, and it goes on by itself", async () => {
    const { at, options, before } = brittle()
    options.clock = fastClock(Date.now(), 600)
    w = await world({ options, before, profile: "budgets: { attemptMinutes: 600 }" })
    at.down = true
    const goal = await w.goal()
    await w.until("the engine says why it stands still", () => w.engine.snapshot().state === "stopped")
    expect(w.engine.snapshot().reason).toContain("Docker does not answer.")
    // Many minutes on the clock of the engine.
    await Bun.sleep(1500)
    expect(at.refused).toBeLessThan(12)
    expect(w.engine.read.tasks().map(task => [task.parked, task.tries, task.heldTries])).toEqual([[false, 0, 0], [false, 0, 0]])
    expect(w.engine.read.questions()).toEqual([])
    at.down = false
    expect(await w.ended(goal)).toBe("done")
  }, 25_000)

  test("a fault that only one task has does not stop the others", async () => {
    const { at, options, before } = brittle()
    // A step names its computer after its lease, so the task is known by it.
    at.broken = lease => w?.engine.read.leases().find(item => lease.endsWith(`-${item.id}`))?.task === "T1"
    w = await world({ options, before })
    expect(await w.ended(await w.goal())).toBe("done_with_exceptions")
    expect(w.engine.read.task("T1")!.parked).toBe(true)
    expect(w.engine.read.task("T2")!.status).toBe("done")
    // Nothing was wrong with the plan, so nobody is paid for another one, and the end says what stood in the way.
    expect(w.engine.read.attempts(0).filter(attempt => attempt.role === "planner")).toHaveLength(1)
    expect(w.engine.read.goal("G1")!.reason).toContain("The same problem outside this task came back 3 times: The computer could not be made: connect ENOENT docker.sock")
  }, 25_000)
})

describe("the branch", () => {
  test("that was moved away from finished work stops everything until a person has looked", async () => {
    let base = ""
    w = await world({ profile: "limits: { slots: 1 }", before: (_state, at) => { base = at.git("rev-parse", "agents") }, cast: { coder: async seat => {
      if (base && w.engine.read.tasks().some(task => task.status === "done")) { w.bench.git("branch", "-f", "agents", base); base = "" }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal()
    await w.until("the engine stops", () => w.engine.snapshot().state === "stopped")
    expect(w.engine.snapshot().reason).toContain("The branch agents no longer contains")
    await w.until("nothing runs", () => !w.engine.read.leases().length)
    expect(w.landed()).toEqual([])
    expect(w.engine.read.tasks().filter(task => task.status === "done")).toHaveLength(1)
    // Going on from here is the person's decision.
    expect((await w.engine.run({ kind: "resume" }, ANA)).ok).toBe(true)
    // The lost part is found missing in the product and made again.
    expect(await w.ended(goal)).toBe("done")
    expect(w.file("src/greet.txt")).toContain("Hello, Ana")
  }, 25_000)

  test("work that was merged just before the engine lost sight of it is not merged again", async () => {
    w = await world({ profile: "limits: { slots: 1 }" })
    // The merge happens, and its result cannot be stored.
    const db = new Database(join(w.state, "engine.db"))
    db.run("CREATE TRIGGER lost BEFORE UPDATE ON task WHEN NEW.stage = 'merged' BEGIN SELECT RAISE(ABORT, 'the disk is full'); END")
    const goal = await w.goal()
    await w.until("the engine says what is wrong", () => w.engine.snapshot().reason.includes("the disk is full"))
    expect(w.landed()).toHaveLength(2)
    await w.engine.stop()
    db.run("DROP TRIGGER lost"); db.close()
    await w.again()
    expect(await w.ended(goal)).toBe("done")
    expect(w.landed().map(item => item.task)).toEqual(["T1", "T1", "T2", "T2"])
  }, 25_000)
})

test("only the computer in which the product is tried gets the project's secrets", async () => {
  const made: { lease: string; secrets: Record<string, string>; named: string[] }[] = [], options: Partial<EngineOptions> = { secrets: { SHOP_KEY: "s3cret-value" } }
  let trying = ""
  w = await world({ options, watchUser: order => { trying = order.computer.recipe.secrets.join() }, before: (state, at) => {
    const inner = folderDriver(join(dirname(state), "computers")), profile = profileFor(at.repo)
    options.profile = { ...profile, recipe: { ...profile.recipe, secrets: ["SHOP_KEY"] } }
    options.driver = { ...inner, create(order) { made.push({ lease: order.lease, secrets: order.secrets ?? {}, named: order.recipe.secrets }); return inner.create(order) } }
  } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(trying).toBe("SHOP_KEY")
  const given = made.filter(item => item.named.length || Object.keys(item.secrets).length)
  expect(given.map(({ secrets, named }) => ({ secrets, named }))).toEqual([{ secrets: { SHOP_KEY: "s3cret-value" }, named: ["SHOP_KEY"] }])
  // Two tasks, each with tests, code, a check and a merge.
  expect(made.length).toBeGreaterThan(6)
}, 25_000)

describe("a rescue", () => {
  const blocked = (seat: Seat) => finish(seat, "", { status: "blocked", blockedBecause: "The goal names a file that I may not write.", handoff: { summary: "I stopped before changing anything.", done: [], notDone: [], issues: [], files: [], next: "" } })
  const coder = async (seat: Seat) => { if (seat.task === "T1") await blocked(seat); else await GOOD.coder(seat) }

  test("whose plan cannot be carried out counts, and the next rescuer reads why", async () => {
    const part = (key: string, fulfils: string[]) => ({ ...taskDraft("greet", { title: `Part ${key}`, fulfils, paths: [`src/greet-${key}.txt`], testPaths: [`test/greet-${key}.test`] }), key })
    w = await world({ profile: "limits: { slots: 1, scopeGrowth: 0, rescueRounds: 2 }", cast: {
      coder, rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), way: "split", instruction: "", into: [part("a", ["VAL-GREET-001"]), part("b", ["VAL-GREET-002"])] }),
    } })
    const goal = await w.goal()
    await w.until("a person is asked about the extra work", () => w.engine.read.questions("open").length === 1)
    const [question] = w.engine.read.questions("open")
    expect((await w.engine.run({ kind: "question.answer", question: question!.id, option: "keep", text: "" }, ANA)).ok).toBe(true)
    await w.until("the goal ends", () => w.engine.read.goal(goal)!.state === "done_with_exceptions")
    const rescuers = w.seats.filter(seat => seat.role === "rescuer")
    expect(attempts("T1", "rescuer").map(attempt => [attempt.outcome, attempt.reason])).toEqual([["refused", "blocked"], ["refused", "blocked"]])
    expect(rescuers.at(-1)!.spec.brief).toContain("This was not carried out")
    expect(w.engine.read.task("T1")!.parked).toBe(true)
  }, 25_000)

  test("that finds nothing is told by the engine in its own name, not in the rescuer's", async () => {
    w = await world({ cast: { coder, rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), way: "repair", instruction: "", changes: { check: "nothing" } }) } })
    expect(await w.ended(await w.goal())).toBe("done_with_exceptions")
    const said = w.engine.read.messagesOn("T1").filter(message => message.body.includes("Other work continues"))
    expect(said.map(message => [message.from, message.kind])).toEqual([["system", "notice"]])
  }, 25_000)
})

describe("the models", () => {
  const withRoles = (roles: Partial<Record<"signer" | "coder", ModelPick[]>>, over: string) => {
    const options: Partial<EngineOptions> = {}
    return { options, before: (_state: string, at: { repo: string }) => { const profile = profileFor(at.repo, over); options.profile = { ...profile, roles: { ...profile.roles, ...roles } } } }
  }
  const pick = (model: string): ModelPick => ({ harness: "scripted", model, effort: "medium" })

  test("a sensitive change is signed by a model that wrote nothing of it, and a profile without one does not start", async () => {
    w = await world(withRoles({ signer: [pick("small"), pick("medium")], coder: [pick("small")] }, "paths: { sensitive: ['src/greet.txt'] }"))
    // Both models wrote a part of it: one the tests, the other nothing. The one that wrote nothing signs.
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("T1", "signer").map(attempt => attempt.pick.model)).toEqual(["medium"])
    // With nobody else for it no goal could ever end well, so the engine says that before it begins.
    const alone = world(withRoles({ signer: [pick("small")], coder: [pick("small")] }, "paths: { sensitive: ['src/greet.txt'] }"))
    await expect(alone).rejects.toThrow("roles.signer: small would have to sign off its own work on sensitive paths")
  }, 40_000)

  test("a goal ends when its last task is set aside because no model is left for it", async () => {
    w = await world({
      ...withRoles({ coder: [{ harness: "missing", model: "best", effort: "medium" }, pick("medium")] }, "limits: { attemptsPerModel: 1, rescueRounds: 1 }"),
      cast: { coder: async seat => {
        if (seat.task !== "T1") return GOOD.coder(seat)
        while (w.engine.read.task("T2")!.status !== "done") await Bun.sleep(5)
        await finish(seat, "Nothing worked.")
      } },
    })
    expect(await w.ended(await w.goal())).toBe("done_with_exceptions")
    expect(w.engine.read.task("T1")!.reason).toContain("Every model for this work has used up its tries")
  }, 25_000)
})

describe("the proof", () => {
  /** A user whose report is changed before it is handed in. The first report of a goal is wrong, all later ones are right. */
  function user(change: (run: ValidationRun, evidence: string) => ValidationRun) {
    const options: Partial<EngineOptions> = {}, seen = { runs: 0 }
    return { options, seen, before: (state: string) => { const honest = honestUser(homeOf(state)); options.userTest = async order => { const run = await honest(order); return ++seen.runs === 1 ? change(run, order.evidence) : run } } }
  }
  const wrong: [string, (run: ValidationRun, evidence: string) => ValidationRun, string][] = [
    ["about another revision", run => ({ ...run, revision: "0".repeat(40) }), "was to be tried"],
    ["with proof that was changed afterwards", (run, evidence) => { appendFileSync(join(evidence, run.id, run.evidence[0]!.file), "!"); return run }, "another size"],
    ["with proof that does not exist", run => ({ ...run, evidence: run.evidence.map((item, n) => (n ? item : { ...item, file: "nothing.txt" })) }), "is missing"],
    ["with proof outside its own folder", run => ({ ...run, evidence: run.evidence.map((item, n) => (n ? item : { ...item, file: "../../engine.db" })) }), "does not name a file"],
    ["that says two things about one behaviour", run => ({ ...run, verdicts: [...run.verdicts, { ...run.verdicts[0]!, result: "pass" }] }), "twice"],
  ]
  for (const [what, change, why] of wrong) test(`a run ${what} does not finish a goal`, async () => {
    const { options, before, seen } = user(change)
    w = await world({ options, before })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    expect(seen.runs).toBe(2)
    const [first] = w.engine.read.attemptsOn(goal, "validate")
    expect(first).toMatchObject({ outcome: "refused", reason: "user_test" })
    expect(first!.detail).toContain(why)
  }, 25_000)

  test("what was noticed besides the agreed behaviours is on record and named at the end", async () => {
    const { options, before } = user(run => ({ ...run, discovered: ["The help text names a flag that does not exist."] }))
    w = await world({ options, before })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    expect(w.engine.read.findings(goal)).toMatchObject([{ severity: "minor", state: "open", what: "The help text names a flag that does not exist." }])
    expect(w.engine.read.goal(goal)!.reason).toContain("The help text names a flag that does not exist.")
    expect(existsSync(w.engine.evidence)).toBe(true)
  }, 25_000)
})
