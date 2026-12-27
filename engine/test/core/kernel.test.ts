import { expect, test } from "bun:test"
import type { Principal, EngineAction } from "../../src/contract"
import { contractDigest, engineState, snapshot } from "../../src/core"
import { assertion, BOSS, patchOf, PERSON, profileOf, routeOf, spec, world, type World } from "./helpers"

const asks = "autonomy: { plan: ask, change: ask, merge: ask }"
const open = (w: World) => w.store.questions()
const answer = (w: World, option: string | null, text = "", question = open(w)[0]!.id, actor: Principal = PERSON) => w.kernel.run({ kind: "question.answer", question, option, text }, actor)

// ── Contract before tasks ────────────────────────────────────────────────────

test("tasks cannot exist before the contract is frozen", async () => {
  const w = world(), made = await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 5, origin: null }, PERSON)
  const early = await w.add(made.id!)
  expect(early.ok).toBe(false)
  expect(early.note).toContain("no frozen contract")
  w.freeze(made.id!, ["VAL-1"])
  expect((await w.add(made.id!)).ok).toBe(true)
})

test("a frozen version is final, and a tampered one is refused", async () => {
  const w = world(), goal = await w.goal(["VAL-1"])
  const same = { goal, version: 1, assertions: [assertion("VAL-2")] }
  expect(w.kernel.freeze({ ...same, digest: contractDigest(same) }, [], PERSON).note).toContain("cannot be edited")
  const next = { goal, version: 2, assertions: [assertion("VAL-1"), assertion("VAL-2")] }
  expect(w.kernel.freeze({ ...next, digest: contractDigest({ ...next, assertions: [assertion("VAL-1")] }) }, [], PERSON).note).toContain("does not match its digest")
  expect(w.store.contracts(goal)).toHaveLength(1)
})

test("agents may add to the contract, but weakening it is a person's decision", async () => {
  const w = world(), goal = await w.goal(["VAL-1", "VAL-2"])
  expect(w.freeze(goal, ["VAL-1", "VAL-2", "VAL-3"]).ok).toBe(true)
  expect(w.store.decisions(0).at(-1)).toMatchObject({ class: "scope", by: "agent:planner-1" })
  const weaker = w.freeze(goal, ["VAL-1"])
  expect(weaker).toMatchObject({ ok: false, needsPerson: true })
  expect(w.store.contract(goal)!.version).toBe(2)
  expect(open(w)[0]).toMatchObject({ id: weaker.id, class: "direction" })
  expect(open(w)[0]!.advice).toContain("VAL-2, VAL-3")
  expect((await answer(w, "yes")).ok).toBe(true)
  expect(w.store.contract(goal)!.assertions.map(item => item.id)).toEqual(["VAL-1"])
  // Same id, other words: also a change of what was agreed.
  const other = { goal, version: 4, assertions: [{ ...assertion("VAL-1"), behaviour: "Something easier." }] }
  expect(w.kernel.freeze({ ...other, digest: contractDigest(other) }, [{ class: "scope", by: BOSS, summary: "s", why: "w", task: null }], BOSS).needsPerson).toBe(true)
})

test("a rescuer puts right how one behaviour was written, once, and a person's yes stays", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await w.goal(["VAL-1", "VAL-2"]), rescuer: Principal = "agent:rescuer-1"
  const correct = (behaviour: string, id = "VAL-1", actor = rescuer) => w.kernel.correct(goal, [{ id, behaviour }], { class: "scope", by: actor, summary: "Corrected VAL-1", why: "It said two things.", task: null }, actor)
  expect(correct("It shows two rows.").note).toContain("stays as it is")
  await w.add(goal, { fulfils: ["VAL-1", "VAL-2"] })
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, PERSON)
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(correct("It shows two rows.", "VAL-1", "agent:coder-1").ok).toBe(false)
  expect(correct("It shows two rows.", "VAL-9").ok).toBe(false)
  expect(correct("").ok).toBe(false)
  expect(correct("It shows two rows.").ok).toBe(true)
  const [first, second] = w.store.contracts(goal)
  expect(second).toMatchObject({ version: 2, digest: contractDigest(second!) })
  expect(second!.assertions).toEqual([{ ...first!.assertions[0]!, behaviour: "It shows two rows." }, first!.assertions[1]!])
  expect(w.kernel.mustAgree(goal)).toBe(false)
  expect(open(w)).toEqual([])
  expect(correct("It shows three rows.").note).toContain("was corrected before")
  expect(correct("It shows no rows.", "VAL-2").ok).toBe(true)
})

test("a contract needs real, checkable behaviours", async () => {
  const w = world(), made = await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 5, origin: null }, PERSON)
  const freeze = (assertions: unknown) => { const c = { goal: made.id!, version: 1, assertions: assertions as never }; return w.kernel.freeze({ ...c, digest: "x" }, [], "system").note }
  expect(freeze([])).toContain("at least one behaviour")
  expect(freeze([assertion("VAL-1"), assertion("VAL-1")])).toContain("twice")
  expect(freeze([{ ...assertion("VAL-1"), requires: [] }])).toContain("proof")
  expect(freeze([{ ...assertion("val 1") }])).toContain("needs an id")
  expect(freeze([null])).toContain("not readable")
  expect(freeze("nonsense")).toContain("at least one behaviour")
})

// ── Task rules ───────────────────────────────────────────────────────────────

test("every rule for a task is enforced with a sentence that names the fault", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto }\npaths: { locked: [legal/**] }") }), goal = await w.goal(["VAL-1"])
  const first = (await w.add(goal)).id!
  const wrong: [object, string][] = [
    [{ fulfils: [] }, "at least one agreed behaviour"], [{ fulfils: ["VAL-9"] }, "VAL-9 is not in the contract"], [{ paths: [] }, "which files may change"], [{ paths: ["../x"] }, "leaves the repository"], [{ testPaths: ["/x"] }, "relative"], [{ read: ["~/.ssh/id"] }, "relative"],
    [{ paths: ["legal/terms.md"] }, "is locked"], [{ paths: ["**"] }, "is locked"], [{ paths: [".Daychain/project.yaml"] }, "is locked"], [{ testPaths: [".daychain/*"] }, "is locked"], [{ testPaths: ["src/list.ts"] }, "as code and as test"],
    [{ check: "rm -rf" }, "no check called"], [{ check: "constructor" }, "no check called"], [{ depends: ["T99"] }, "T99, which does not exist"], [{ kind: "fix" }, "must name the task it repairs"], [{ fixOf: first }, "only a fix may"], [{ kind: "fix", fixOf: "T99" }, "T99, which does not exist"],
    [{ difficulty: 4 }, "difficulty"], [{ kind: "epic" }, "kind"], [{ accept: [] }, "acceptance point"], [{ title: "" }, "title"], [{ paths: "src" }, "list of texts"], [{ depends: [3] }, "list of texts"],
  ]
  for (const [over, text] of wrong) { const result = await w.add(goal, over as never); expect([over, result.ok, result.note.includes(text) || result.note]).toEqual([over, false, true]) }
  expect((await w.kernel.run({ kind: "task.create", goal, spec: null } as never, BOSS)).note).toContain("not readable")
  expect(w.store.tasks()).toHaveLength(1)
  expect((await w.add(goal, { kind: "chore", fulfils: [] })).ok).toBe(true)
})

test("tasks that wait for each other in a circle are refused as a whole", async () => {
  const w = world(), goal = await w.goal(), [a, b, c] = [w.store.newTaskId(), w.store.newTaskId(), w.store.newTaskId()] as [string, string, string]
  const plan = (of: string) => ({ update: [], cancel: [], add: [{ id: a, spec: spec({ depends: [of] }) }, { id: b, spec: spec({ depends: [a] }) }, { id: c, spec: spec({ depends: [b] }) }] })
  const why = { summary: "Plan", why: "w", task: null }
  const result = w.kernel.reshape(goal, plan(c), why, "agent:planner-1")
  expect(result.note).toContain("in a circle")
  expect(w.store.tasks()).toHaveLength(0)
  expect(w.kernel.reshape(goal, { ...plan(c), add: [{ id: a, spec: spec({ depends: [a] }) }] }, why, "agent:planner-1").ok).toBe(false)
  const fine = plan(c); fine.add[0]!.spec.depends = []
  expect(w.kernel.reshape(goal, fine, why, "agent:planner-1").ok).toBe(true)
  expect(w.store.tasks().map(task => task.id)).toEqual([a, b, c])
})

test("a plan is approved only when every agreed behaviour has a task and there is no circle", async () => {
  const w = world(), goal = await w.goal(["VAL-1", "VAL-2"])
  const approve = () => w.kernel.run({ kind: "plan.approve", goal, note: "" }, PERSON)
  expect((await approve()).note).toContain("no tasks")
  const first = (await w.add(goal)).id!
  expect((await approve()).note).toContain("VAL-2")
  const second = (await w.add(goal, { fulfils: ["VAL-2"], depends: [first] })).id!
  // A circle that got into the database another way is still caught.
  w.store.setTask(first, { spec: spec({ depends: [second] }) }, "edited")
  expect((await approve()).note).toContain("in a circle")
  w.store.setTask(first, { spec: spec() }, "edited")
  expect((await approve()).ok).toBe(true)
  expect(w.store.goal(goal)).toMatchObject({ state: "running", planned: 2 })
  expect((await approve()).ok).toBe(false)
})

// ── Who may do what ──────────────────────────────────────────────────────────

test("each command is closed to agents whose role has no business with it", async () => {
  const w = world(), { goal, tasks } = await w.running(), task = tasks[0]!
  const actions: [EngineAction, Principal[]][] = [
    [{ kind: "pause" }, []], [{ kind: "resume" }, []], [{ kind: "question.answer", question: "Q1", option: "yes", text: "" }, []],
    [{ kind: "goal.create", title: "x", body: "", budgetUsd: 1, origin: null }, [BOSS]], [{ kind: "goal.cancel", goal, note: "" }, [BOSS]], [{ kind: "plan.approve", goal, note: "" }, [BOSS, "agent:planner-1"]], [{ kind: "plan.reject", goal, note: "" }, [BOSS]],
    [{ kind: "task.create", goal, spec: spec() }, [BOSS, "agent:planner-1"]], [{ kind: "task.move", task, position: 1 }, [BOSS]], [{ kind: "task.retry", task, note: "" }, [BOSS]], [{ kind: "task.cancel", task, note: "" }, [BOSS, "agent:planner-1", "agent:rescuer-1"]],
    [{ kind: "change.approve", task, note: "" }, ["agent:signer-1"]], [{ kind: "merge.approve", task, note: "" }, [BOSS]], [{ kind: "agent.message", attempt: 1, text: "x" }, [BOSS]], [{ kind: "agent.stop", attempt: 1, note: "" }, [BOSS]],
    [{ kind: "cap.set", dayUsd: 1 }, [BOSS]], [{ kind: "autonomy.set", checkpoint: "plan", mode: "ask" }, [BOSS]],
  ]
  const everyone: Principal[] = ["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"].map(role => `agent:${role}-1` as const)
  for (const [action, allowed] of actions) for (const actor of everyone.filter(one => !allowed.includes(one))) {
    const before = w.store.cursor(), result = await w.kernel.run(action, actor)
    expect([action.kind, actor, result.ok, /may (not )?do this/.test(result.note)]).toEqual([action.kind, actor, false, true])
    expect(w.store.cursor()).toBe(before)
  }
  for (const actor of ["person:", "person", "agent:", "agent:boss-1", "agent:orchestrator-1 person:ana", "", "root", "forge:ana", "service:learning", "machine:mac"]) expect((await w.kernel.run({ kind: "pause" }, actor as Principal)).note).toContain("not known")
  expect(engineState(w.store, w.flow).state).toBe("running")
})

test("unknown commands are refused, and every command is on record with who gave it", async () => {
  const w = world()
  for (const action of [{ kind: "shell" }, { kind: "goal.extend", goal: "G1", budgetUsd: 999 }, { kind: "contract.freeze" }, { kind: "toString" }, {}, null]) expect((await w.kernel.run(action as never, PERSON)).note).toContain("no command")
  await w.kernel.run({ kind: "goal.create", title: "", body: "", budgetUsd: 1, origin: null }, BOSS)
  await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 1, origin: null }, BOSS)
  expect(w.store.commands(0).slice(-2)).toMatchObject([{ actor: BOSS, kind: "goal.create", ok: false }, { actor: BOSS, kind: "goal.create", ok: true }])
})

test("a goal needs a title and a real budget", async () => {
  const w = world()
  for (const budgetUsd of [0, -1, NaN, Infinity, "5"]) expect((await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: budgetUsd as number, origin: null }, PERSON)).ok).toBe(false)
  expect(w.store.goals()).toHaveLength(0)
})

// ── What needs a person ──────────────────────────────────────────────────────

test("raising the daily limit needs a person; lowering it does not", async () => {
  const w = world()
  const raise = await w.kernel.run({ kind: "cap.set", dayUsd: 80 }, BOSS)
  expect(raise).toMatchObject({ ok: false, needsPerson: true })
  expect(w.flow.capUsd()).toBe(20)
  expect(open(w)[0]).toMatchObject({ class: "spend_limit", id: raise.id })
  expect(open(w)[0]!.advice.length).toBeGreaterThan(20)
  await w.kernel.run({ kind: "cap.set", dayUsd: 900 }, "system")
  expect(open(w)).toHaveLength(1)
  expect((await answer(w, "yes")).ok).toBe(true)
  expect(w.flow.capUsd()).toBe(80)
  expect(w.store.decisions(0).at(-1)).toMatchObject({ class: "spend_limit", by: PERSON })
  expect((await w.kernel.run({ kind: "cap.set", dayUsd: 10 }, BOSS)).ok).toBe(true)
  for (const dayUsd of [-1, NaN, Infinity]) expect((await w.kernel.run({ kind: "cap.set", dayUsd }, PERSON)).ok).toBe(false)
})

test("an agent cannot stop everything by lowering the limit below what is spent", async () => {
  const w = world(), { goal, tasks } = await w.running()
  w.store.spend(w.store.addAttempt({ goal, task: tasks[0]!, stage: "code", role: "coder", seat: "coder-1", route: routeOf() }), { fresh: 0, cached: 0, output: 0, usd: 5, billing: "metered" })
  expect(await w.kernel.run({ kind: "cap.set", dayUsd: 4 }, BOSS)).toMatchObject({ ok: false, needsPerson: false })
  expect((await w.kernel.run({ kind: "cap.set", dayUsd: 4 }, PERSON)).ok).toBe(true)
  expect(engineState(w.store, w.flow).reason).toContain("Today's limit of $4 is used up")
})

test("removing an approval step needs a person; adding one does not", async () => {
  const w = world({ profile: profileOf(asks) })
  expect(await w.kernel.run({ kind: "autonomy.set", checkpoint: "merge", mode: "auto" }, BOSS)).toMatchObject({ ok: false, needsPerson: true })
  expect(open(w)[0]!.class).toBe("security_lowered")
  expect(w.flow.mode("merge")).toBe("ask")
  await answer(w, "no")
  expect(w.flow.mode("merge")).toBe("ask")
  expect((await w.kernel.run({ kind: "autonomy.set", checkpoint: "merge", mode: "auto" }, PERSON)).ok).toBe(true)
  expect(w.flow.mode("merge")).toBe("auto")
  expect((await w.kernel.run({ kind: "autonomy.set", checkpoint: "merge", mode: "ask" }, BOSS)).ok).toBe(true)
  expect(w.flow.mode("merge")).toBe("ask")
  expect((await w.kernel.run({ kind: "autonomy.set", checkpoint: "deploy", mode: "auto" } as never, PERSON)).ok).toBe(false)
})

test("the plan checkpoint asks a person once, with advice, and the answer starts the work", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await w.goal()
  await w.add(goal)
  const first = await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "system"), second = await w.kernel.run({ kind: "plan.approve", goal, note: "" }, BOSS)
  expect(first).toMatchObject({ ok: false, needsPerson: true })
  expect(second.id).toBe(first.id)
  expect(open(w)).toHaveLength(1)
  expect(open(w)[0]!.advice).toStartWith("Approve it if")
  expect(w.store.goal(goal)!.state).toBe("planned")
  expect((await w.add(goal)).note).toContain("waits for approval")
  expect((await answer(w, "yes")).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(open(w)).toHaveLength(0)
})

test("a plan that is sent back loses its tasks and keeps its contract and the note", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await w.goal()
  await w.add(goal)
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "system")
  await answer(w, "no", "Smaller steps, please.")
  expect(w.store.goal(goal)).toMatchObject({ state: "contract", reason: "The plan was sent back: Smaller steps, please." })
  expect(w.store.tasks(goal)[0]!.status).toBe("canceled")
  expect(w.store.contract(goal)!.version).toBe(1)
})

test("only a person answers, only with an option that exists, and only once", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await w.goal()
  await w.add(goal)
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "system")
  const id = open(w)[0]!.id
  for (const actor of [BOSS, "system"] as const) expect((await answer(w, "yes", "", id, actor)).ok).toBe(false)
  expect((await answer(w, "maybe", "", id)).note).toContain("Choose one of: yes, no")
  expect((await answer(w, "constructor", "", id)).note).toContain("Choose one of")
  expect((await answer(w, null, "Looks fine", id)).note).toContain("Choose one of")
  expect(w.store.goal(goal)!.state).toBe("planned")
  expect((await answer(w, "yes", "", id)).ok).toBe(true)
  expect((await answer(w, "yes", "", id)).note).toContain("already answered")
  expect((await answer(w, "yes", "", "Q99")).note).toContain("no question")
})

test("an answer that no longer fits changes nothing and leaves the question open", async () => {
  const w = world({ profile: profileOf(asks) }), goal = await w.goal(["VAL-1", "VAL-2"])
  await w.add(goal, { fulfils: ["VAL-1", "VAL-2"] })
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "system")
  w.store.setTask("T1", { spec: spec({ fulfils: ["VAL-1"] }) }, "edited")
  const result = await answer(w, "yes")
  expect(result.ok).toBe(false)
  expect(result.note).toContain("VAL-2")
  expect(open(w)).toHaveLength(1)
  expect(w.store.goal(goal)!.state).toBe("planned")
})

test("agents reach a person only about subjects that belong to a person", async () => {
  const w = world(), { tasks } = await w.running(), task = tasks[0]!
  const question = { task, goal: null, question: "May we store email addresses?", advice: "No, leave them out.", options: [{ key: "a", label: "No", leadsTo: "Safer." }, { key: "b", label: "Yes", leadsTo: "More data." }] }
  for (const about of ["engineering", "sensitive_path", "scope", "dependency", "task_budget", "operations"] as const) expect(w.kernel.ask({ ...question, class: about }, "agent:coder-1")).toMatchObject({ ok: false, needsPerson: false })
  expect(open(w)).toHaveLength(0)
  expect(w.kernel.ask({ ...question, class: "data_policy", advice: "" }, "agent:coder-1").note).toContain("your own advice")
  expect(w.kernel.ask({ ...question, class: "data_policy", options: [question.options[0]!, question.options[0]!] }, "agent:coder-1").note).toContain("different key")
  expect(w.kernel.ask({ ...question, class: "data_policy", task: "T99" }, "agent:coder-1").note).toContain("must belong")
  const lease = w.journal.begin(w.start(task))
  expect(w.kernel.ask({ ...question, class: "data_policy" }, "agent:coder-1").needsPerson).toBe(true)
  expect(w.kernel.ask({ ...question, class: "data_policy", question: "May we store email addresses" }, "agent:coder-1").id).toBe(open(w)[0]!.id)
  expect(w.flow.blocked().get(task)).toContain("Waiting for a person")
  // Finishing the code does not make an open question of the agent disappear.
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect(open(w)).toHaveLength(1)
  expect(() => w.step(task)).toThrow("may not start")
  await answer(w, "a", "Never store them.")
  expect(w.store.question("Q1")!.answer).toBe("No. Never store them.")
  expect(w.store.decisions(0).at(-1)).toMatchObject({ class: "data_policy", by: PERSON })
  expect(w.flow.blocked().size).toBe(0)
})

// ── Changes ──────────────────────────────────────────────────────────────────

const guarded = (autonomy: string) => world({ profile: profileOf(`${autonomy}\npaths: { sensitive: [src/auth/**], promises: [docs/promises.md] }`) })
const allAuto = "autonomy: { plan: auto, change: auto, merge: auto }"

test("a change to a promise needs a person at every autonomy level", async () => {
  const w = guarded(allAuto), { tasks: [task] } = await w.running([{ paths: ["docs/**", "src/list.ts"] }])
  for (let n = 0; n < 2; n++) w.step(task!)
  w.step(task!, { kind: "ok" })
  expect(w.store.task(task!)!.stage).toBe("merge")
  // The coder's step changed docs/** and src/list.ts by glob name; make it a real promise file.
  w.store.setChange(task!, "code", 1, patchOf(["docs/Promises.md"]), "c0")
  w.flow.proceed(task!)
  expect(open(w)[0]).toMatchObject({ class: "promise", task })
  expect(w.flow.blocked().has(task!)).toBe(true)
  expect(await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, "system")).toMatchObject({ ok: false, needsPerson: true })
  expect(await w.kernel.run({ kind: "merge.approve", task: task!, note: "" }, BOSS)).toMatchObject({ ok: false, needsPerson: true })
  expect((await w.kernel.run({ kind: "merge.approve", task: task!, note: "" }, PERSON)).note).toContain("first needs approval of the change")
  expect((await answer(w, "yes")).ok).toBe(true)
  expect(w.store.change(task!, "code")).toMatchObject({ approved: PERSON, cleared: "system" })
  expect(w.store.decisions(0).at(-1)).toMatchObject({ class: "promise", by: PERSON })
  expect(w.flow.blocked().size).toBe(0)
})

test("a sensitive path needs the signer, never a person", async () => {
  const w = guarded(asks), { tasks: [task] } = await w.running([{ paths: ["src/auth/login.ts"] }])
  w.until(task!, "sign")
  expect(open(w)).toHaveLength(0)
  expect(w.store.task(task!)!.reason).toContain("signer")
  for (const actor of [PERSON, "system"] as const) for (const kind of ["change.approve", "merge.approve"] as const) {
    const result = await w.kernel.run({ kind, task: task!, note: "" }, actor)
    expect(result).toMatchObject({ ok: false, needsPerson: false })
    expect(result.note).toContain("not a person's decision")
  }
  // A signer without the lease on this very task is nobody.
  expect((await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, "agent:signer-1")).note).toContain("not the signer")
  const lease = w.journal.begin(w.start(task!))
  expect((await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, "agent:signer-2")).ok).toBe(false)
  expect((await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, "agent:signer-1")).ok).toBe(true)
  w.journal.settle(lease, { kind: "ok", note: "Safe." })
  expect(w.store.change(task!, "code")!.signed).toBe("agent:signer-1")
  expect(w.store.decisions(0).some(decision => decision.class === "sensitive_path" && decision.by === "agent:signer-1")).toBe(true)
  expect(open(w)[0]!.class).toBe("direction")
})

test("approvals belong to one exact change: a new one starts without any", async () => {
  const w = guarded(asks), { tasks: [task] } = await w.running([{ paths: ["src/auth/login.ts"] }])
  w.until(task!, "merge")
  await answer(w, "yes")
  expect(open(w)[0]!.class).toBe("release")
  await answer(w, "yes")
  expect(w.store.change(task!, "code")).toMatchObject({ signed: "agent:signer-1", approved: PERSON, cleared: PERSON })
  w.step(task!, { kind: "refused", reason: "gate", detail: "The full check fails." })
  expect(w.store.task(task!)!.stage).toBe("code")
  w.step(task!, { kind: "ok", patch: patchOf(["src/auth/login.ts"], 9), base: "c0" })
  expect(w.store.change(task!, "code")).toMatchObject({ signed: null, approved: null, cleared: null })
  w.until(task!, "sign")
})

test("a person can send a change back with a note", async () => {
  const w = world({ profile: profileOf(asks) }), { tasks: [task] } = await w.running()
  w.until(task!, "merge")
  expect(await answer(w, "no", "Use the word list, not table.")).toMatchObject({ ok: true })
  expect(w.store.task(task!)).toMatchObject({ stage: "code", tries: 1 })
  expect(w.store.task(task!)!.reason).toContain("Use the word list")
  expect(w.store.messagesOn(task!)).toMatchObject([{ from: PERSON, body: "Use the word list, not table." }])
  expect(open(w)).toHaveLength(0)
})

test("changing the autonomy level looks again at work that waits", async () => {
  const w = world({ profile: profileOf(asks) }), { tasks: [task] } = await w.running(), goal = await w.goal()
  await w.add(goal)
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "system")
  w.until(task!, "merge")
  expect(open(w)).toHaveLength(2)
  for (const checkpoint of ["plan", "change", "merge"] as const) await w.kernel.run({ kind: "autonomy.set", checkpoint, mode: "auto" }, PERSON)
  expect(open(w)).toHaveLength(0)
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(w.store.change(task!, "code")!.cleared).toBe("system")
  await w.kernel.run({ kind: "autonomy.set", checkpoint: "merge", mode: "ask" }, BOSS)
  expect(w.store.change(task!, "code")!.cleared).toBeNull()
  expect(open(w)[0]!.class).toBe("release")
})

// ── Scope ────────────────────────────────────────────────────────────────────

test("growth past the limit pauses the goal with one question, and the work waits inside it", async () => {
  const w = world(), { goal } = await w.running([{}, { paths: ["src/b.ts"] }])
  expect((await w.add(goal, {}, BOSS)).ok).toBe(true)
  const beyond = await w.add(goal, { title: "One too many" }, BOSS)
  expect(beyond).toMatchObject({ ok: false, needsPerson: true })
  expect(w.store.goal(goal)!.state).toBe("paused")
  expect((await w.add(goal, {}, BOSS)).note).toContain("is paused")
  expect(open(w)).toHaveLength(1)
  expect(open(w)[0]).toMatchObject({ class: "direction", goal })
  expect(w.flow.blocked().size).toBe(3)
  expect((await answer(w, "grow")).ok).toBe(true)
  expect(w.store.goal(goal)).toMatchObject({ state: "running", planned: 4 })
  expect(w.store.tasks(goal).at(-1)!.spec.title).toBe("One too many")
  // The allowance starts again from the new size.
  for (let n = 0; n < 2; n++) expect((await w.add(goal, {}, BOSS)).ok).toBe(true)
  expect((await w.add(goal, {}, BOSS)).needsPerson).toBe(true)
})

test("a person can finish the plan without growth", async () => {
  const w = world(), { goal } = await w.running([{}])
  await w.add(goal, {}, BOSS)
  await w.add(goal, {}, BOSS)
  await answer(w, "keep")
  expect(w.store.goal(goal)).toMatchObject({ state: "running", closed: true })
  expect((await w.add(goal, {}, BOSS)).note).toContain("nothing more is added")
  expect(open(w)).toHaveLength(0)
})

test("the same behaviour is not repaired for ever", async () => {
  const w = world({ profile: profileOf(`${allAuto}\nlimits: { fixRounds: 2, scopeGrowth: 10 }`) }), { goal, tasks } = await w.running([{}])
  const fix = () => w.add(goal, { kind: "fix", fixOf: tasks[0]! }, BOSS)
  expect([(await fix()).ok, (await fix()).ok]).toEqual([true, true])
  expect((await fix()).note).toContain("repaired 2 times already")
})

test("a split replaces a task in one step and never leaves a behaviour without a task", async () => {
  const w = world(), { goal, tasks } = await w.running([{ fulfils: ["VAL-1", "VAL-2"] }, { fulfils: ["VAL-1"], depends: ["T1"] }], ["VAL-1", "VAL-2"])
  const [old, after] = tasks as [string, string], part = w.store.newTaskId(), why = { summary: "Split", why: "Too large", task: old }
  const change = { update: [{ id: after, spec: spec({ depends: [part] }) }], add: [{ id: part, spec: spec({ fulfils: ["VAL-1"] }) }], cancel: [old] }
  expect(w.kernel.reshape(goal, change, why, "agent:rescuer-1").note).toContain("No task would be left for VAL-2")
  expect(w.store.task(old)!.status).toBe("todo")
  change.add[0]!.spec.fulfils = ["VAL-2"]
  expect(w.kernel.reshape(goal, change, why, "agent:rescuer-1").ok).toBe(true)
  expect([w.store.task(old)!.status, w.store.task(after)!.spec.depends]).toEqual(["canceled", [part]])
  expect(w.store.decisions(0).at(-1)).toMatchObject({ class: "scope", by: "agent:rescuer-1", task: old })
  w.journal.begin(w.start(part))
  expect(w.kernel.reshape(goal, { update: [], add: [], cancel: [part] }, why, BOSS).note).toContain("being worked on")
  expect(w.kernel.reshape(goal, { update: [], add: [], cancel: [part] }, why, "agent:coder-1").ok).toBe(false)
})

test("work approved for the old task does not count after the task changed", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: ask }") }), { goal, tasks: [task] } = await w.running()
  w.until(task!, "merge")
  await answer(w, "yes")
  expect(w.flow.blocked().size).toBe(0)
  const change = { update: [{ id: task!, spec: spec({ goal: "Show a different list." }) }], add: [], cancel: [] }
  expect(w.kernel.reshape(goal, change, { summary: "Changed", why: "It was unclear", task: task! }, BOSS).ok).toBe(true)
  expect(w.store.task(task!)).toMatchObject({ stage: "tests", tries: 0, status: "in_progress" })
  w.until(task!, "merge")
  expect(w.store.change(task!, "code")!.cleared).toBeNull()
  // Changing a task is also how an agent gets one going that was set aside.
  w.store.setTask(task!, { parked: true, stage: "rescue", rescues: 2 }, "aside")
  expect((await w.kernel.run({ kind: "task.retry", task: task!, note: "" }, BOSS)).ok).toBe(false)
  expect(w.kernel.reshape(goal, change, { summary: "Changed", why: "w", task: task! }, BOSS).ok).toBe(true)
  expect(w.store.task(task!)).toMatchObject({ parked: false, rescues: 0, stage: "code" })
})

// ── Canceling, stopping, talking ─────────────────────────────────────────────

test("canceling a task stops its agent at once and drops whatever the agent still sends", async () => {
  const w = world(), { tasks } = await w.running([{}, { paths: ["src/b.ts"] }]), task = tasks[0]!, lease = w.journal.begin(w.start(task))
  expect((await w.kernel.run({ kind: "task.cancel", task, note: "Not needed" }, BOSS)).ok).toBe(true)
  expect(w.stopped).toHaveLength(1)
  expect(w.store.attempt(lease.attempt!)!.outcome).toBe("stopped")
  expect(w.journal.holds(lease)).toBe(false)
  expect(() => w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })).toThrow("does not count")
  expect(w.store.task(task)).toMatchObject({ status: "canceled", reason: "Not needed" })
  expect((await w.kernel.run({ kind: "task.cancel", task: tasks[1]!, note: "" }, BOSS)).note).toContain("No task would be left for VAL-1")
  expect((await w.kernel.run({ kind: "task.cancel", task: tasks[1]!, note: "" }, PERSON)).ok).toBe(true)
  expect(w.store.goal("G1")!.state).toBe("paused")
})

test("nothing is canceled in the middle of moving the branch", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running()
  w.until(task!, "merge")
  const lease = w.journal.begin(w.start(task!))
  w.journal.intent(lease, "land")
  for (const action of [{ kind: "task.cancel", task: task!, note: "" }, { kind: "goal.cancel", goal, note: "" }] as const) expect((await w.kernel.run(action, PERSON)).note).toContain("being merged right now")
  w.journal.settle(lease, { kind: "ok", commit: "abc" })
  expect(w.store.task(task!)!.status).toBe("done")
})

test("an agent can only suggest canceling a goal; a person's cancel stops all its work", async () => {
  const w = world(), { goal, tasks } = await w.running([{}, { paths: ["src/b.ts"] }])
  w.journal.begin(w.start(tasks[0]!))
  expect(await w.kernel.run({ kind: "goal.cancel", goal, note: "It is pointless." }, BOSS)).toMatchObject({ ok: false, needsPerson: true })
  expect(open(w)[0]!.advice).toBe("It is pointless.")
  expect((await answer(w, "yes")).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("canceled")
  expect(w.store.tasks(goal).map(task => task.status)).toEqual(["canceled", "canceled"])
  expect([w.store.leases().length, w.store.running().length, open(w).length, w.stopped.length]).toEqual([0, 0, 0, 1])
})

test("a message reaches the running agent and is kept; one that cannot be delivered is not", async () => {
  const w = world(), { tasks } = await w.running(), lease = w.journal.begin(w.start(tasks[0]!)), attempt = lease.attempt!
  expect((await w.kernel.run({ kind: "agent.message", attempt, text: "Use the list view." }, PERSON)).ok).toBe(true)
  expect(w.sent).toEqual([{ attempt, text: "Use the list view." }])
  expect(w.store.messages(0)).toMatchObject([{ from: PERSON, to: ["agent:coder-1"], task: tasks[0]!, body: "Use the list view." }])
  w.sessions.fail = "this agent cannot be steered"
  expect((await w.kernel.run({ kind: "agent.message", attempt, text: "x" }, PERSON)).note).toContain("cannot be steered")
  expect(w.store.messages(0)).toHaveLength(1)
  expect((await w.kernel.run({ kind: "agent.message", attempt: 99, text: "x" }, PERSON)).note).toContain("not running")
})

test("stopping an agent returns its work to the queue", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!))
  expect((await w.kernel.run({ kind: "agent.stop", attempt: lease.attempt!, note: "Wrong way" }, BOSS)).ok).toBe(true)
  expect(w.stopped[0]).toMatchObject({ attempt: lease.attempt! })
  expect(w.store.task(task!)).toMatchObject({ stage: "code", tries: 0, held: null })
  expect((await w.kernel.run({ kind: "agent.stop", attempt: lease.attempt!, note: "" }, BOSS)).ok).toBe(false)
  w.step(task!)
  expect(w.store.task(task!)!.stage).toBe("check")
})

test("moving a task changes its place in the queue", async () => {
  const w = world(), { tasks } = await w.running([{}, { paths: ["src/b.ts"] }])
  expect((await w.kernel.run({ kind: "task.move", task: tasks[1]!, position: 0.5 }, BOSS)).ok).toBe(true)
  expect(w.store.tasks().map(task => task.id)).toEqual([tasks[1]!, tasks[0]!])
  expect((await w.kernel.run({ kind: "task.move", task: tasks[1]!, position: NaN }, BOSS)).ok).toBe(false)
})

// ── The whole engine ─────────────────────────────────────────────────────────

test("only four things stop everything, each with a reason and a way on", async () => {
  const w = world(), state = () => engineState(w.store, w.flow), { goal, tasks } = await w.running()
  expect(state()).toEqual({ state: "running", reason: "" })
  await w.kernel.run({ kind: "pause" }, PERSON)
  expect(state()).toEqual({ state: "paused", reason: "Paused by ana. Resume to continue." })
  await w.kernel.run({ kind: "resume" }, PERSON)
  w.kernel.halt("credentials", "No model gateway has a key.")
  expect(state()).toEqual({ state: "stopped", reason: "No model gateway has a key. Once that is put right, work goes on by itself." })
  w.kernel.recovered("credentials")
  expect(state().state).toBe("running")
  w.kernel.halt("integrity", "The branch was moved by someone else.")
  w.kernel.recovered("credentials")
  expect(state().reason).toContain("Check it, then resume")
  await w.kernel.run({ kind: "resume" }, PERSON)
  expect(state().state).toBe("running")
  const attempt = w.store.addAttempt({ goal, task: tasks[0]!, stage: "code", role: "coder", seat: "coder-1", route: routeOf() })
  w.store.spend(attempt, { fresh: 0, cached: 0, output: 0, usd: 20, billing: "metered" })
  expect(state().reason).toContain("Work goes on after midnight")
  expect((await w.kernel.run({ kind: "resume" }, PERSON)).note).toContain("limit is used up")
  await w.kernel.run({ kind: "cap.set", dayUsd: 30 }, PERSON)
  expect(state().state).toBe("running")
  await w.kernel.run({ kind: "cap.set", dayUsd: 20 }, PERSON)
  w.clock.now += 24 * 3600_000
  expect(state().state).toBe("running")
  expect(snapshot(w.store, w.flow, w.profile)).toMatchObject({ name: "Example", state: "running", spend: { today: 0, cap: 20, total: 20 }, cursor: w.store.cursor() })
})

test("the same pointer gives the same goal, whoever asks and however often", async () => {
  const w = world(), make = (ref: string, title = "Repair the list") => w.kernel.run({ kind: "goal.create", title, body: "", budgetUsd: 5, origin: { kind: "signal", ref } }, PERSON)
  expect((await make("improvement:1:1")).id).toBe("G1")
  expect(await make("improvement:1:1", "Something else")).toMatchObject({ ok: true, id: "G1" })
  expect((await make("improvement:1:2")).id).toBe("G2")
  // The same words under another kind are another pointer, and a goal without one is always new.
  expect((await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 5, origin: { kind: "event", ref: "improvement:1:1" } }, PERSON)).id).toBe("G3")
  for (const id of ["G4", "G5"]) expect((await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 5, origin: null }, PERSON)).id).toBe(id)
  // Also when it is over: whoever asks again wants to know what became of it.
  await w.kernel.run({ kind: "goal.cancel", goal: "G1", note: "" }, PERSON)
  expect((await make("improvement:1:1")).id).toBe("G1")
  expect(w.store.goals().map(goal => goal.title)).toEqual(["Repair the list", "Repair the list", "A", "A", "A"])
})

test("improvements that begin by themselves may make a small goal, one at a time and three a day, and nothing else", async () => {
  const w = world({ profile: profileOf("budgets: { dayUsd: 40 }\nautonomy: { plan: auto, change: auto, merge: auto }") }), SELF = "service:improvements" as const
  const make = (n: number, over: object = {}) => w.kernel.run({ kind: "goal.create", title: "Repair", body: "", budgetUsd: 10, origin: { kind: "signal", ref: `improvement:${n}:1` }, ...over }, SELF)
  expect((await make(1, { origin: null })).note).toContain("which one it is")
  expect((await make(1, { origin: { kind: "event", ref: "x" } })).note).toContain("which one it is")
  expect((await make(1, { budgetUsd: 10.01 })).note).toBe("An improvement that begins by itself may cost at most $10.")
  expect(await make(1)).toMatchObject({ ok: true, id: "G1" })
  expect(w.store.goal("G1")!.by).toBe(SELF)
  expect((await make(2)).note).toBe("G1 began by itself and is not finished yet.")
  // It did not hear the first answer. That is no second one.
  expect(await make(1)).toMatchObject({ ok: true, id: "G1" })
  for (const n of [2, 3]) { await w.kernel.run({ kind: "goal.cancel", goal: `G${n - 1}`, note: "" }, PERSON); expect((await make(n)).id).toBe(`G${n}`) }
  await w.kernel.run({ kind: "goal.cancel", goal: "G3", note: "" }, PERSON)
  expect((await make(4)).note).toContain("in the last day")
  w.clock.now += 25 * 3_600_000
  expect((await make(4)).id).toBe("G4")

  const others: EngineAction[] = [
    { kind: "pause" }, { kind: "resume" }, { kind: "goal.cancel", goal: "G4", note: "" }, { kind: "plan.approve", goal: "G4", note: "" }, { kind: "cap.set", dayUsd: 1000 },
    { kind: "autonomy.set", checkpoint: "merge", mode: "auto" }, { kind: "question.answer", question: "Q1", option: "yes", text: "" }, { kind: "task.create", goal: "G4", spec: spec() }, { kind: "merge.approve", task: "T1", note: "" },
  ]
  for (const action of others) expect(await w.kernel.run(action, SELF)).toMatchObject({ ok: false })
  // Nobody else gets in under a name that looks like it.
  for (const name of ["service:improvement", "service:improvements ", "service:learning"] as const) expect((await w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 1, origin: { kind: "signal", ref: "z" } }, name)).ok).toBe(false)
})
