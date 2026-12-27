// What somebody changes by hand while the factory works, over the whole way: the call, the engine, and what is read after it.
// Each action once allowed, once refused, twice with the same key, and with a sight that is out of date.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { ASSERTIONS, contentOf, GOOD } from "../../engine/test/engine/support"
import type { Answer, Caller, Options } from "../contract"
import { fault, operation, type Input, type Name, type Output } from "../operations"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, open = (): void => {}, agent: Caller, other: Caller
/** The first coder of a task waits here, so that there is work going on. */
const gate = new Promise<void>(done => { open = done }), P = { project: GREETER } as const
beforeAll(async () => {
  s = await startStand({ engine: { cast: { async coder(seat) { await gate; await GOOD.coder(seat) } } } })
  agent = (await s.programOf("owner")).caller; other = (await s.programOf("member")).caller
}, 60_000)
afterAll(async () => { open(); await s.stop() })

const call = (name: Name, input: object, { by = s.caller("owner"), ...options }: Options & { by?: Caller } = {}): Promise<Answer> => s.api.call(by, name, { ...P, ...input }, { key: crypto.randomUUID(), ...options })
/** Done, with a yes where one is asked for. The shape is held against the catalogue. */
async function done<N extends Name>(name: N, input: Omit<Input<N>, "project">, options: Options & { by?: Caller } = {}): Promise<Output<N>> {
  const answer = await call(name, input, options)
  let data: unknown
  // Asked again with the same key it is the same request, and that has its answer already.
  if (answer.got === "ask") { const { result } = answer.ask.state === "open" ? await s.settle(answer.ask.code) : answer.ask, wrong = (result as { problem?: { detail: string } } | null)?.problem; if (wrong) throw new Error(`${name}: ${wrong.detail}`); data = result }
  else if (answer.got === "data") data = answer.data
  else throw new Error(`${name}: ${answer.got === "problem" ? `${answer.problem.code} ${answer.problem.at ?? ""} ${answer.problem.detail}` : answer.got}`)
  const wrong = fault(operation(name).out, data)
  if (wrong) throw new Error(`${name} at ${wrong.at}: ${wrong.says}`)
  return data as Output<N>
}
/** What came instead of the thing: a problem, or that a person is asked. */
const got = async (name: Name, input: object, options: Options & { by?: Caller } = {}): Promise<{ got: string; code?: string; detail?: string; at?: string | null; does?: string }> => {
  const answer = await call(name, input, options)
  return answer.got === "problem" ? { got: "problem", code: answer.problem.code, detail: answer.problem.detail, at: answer.problem.at ?? null } : answer.got === "ask" ? { got: "ask", does: answer.ask.does.join("\n") } : { got: answer.got }
}
const read = (): NonNullable<Inner["world"]>["engine"]["read"] => s.world!.engine.read
const goalOf = async (goal: string): Promise<Output<"goals.get">["goal"]> => (await done("goals.get", { goal })).goal, taskOf = async (task: string): Promise<Output<"tasks.get">> => done("tasks.get", { task })
const events = (): number => read().events(0, 10_000).length

let goal = "", second = ""
describe("a goal at work", () => {
  test("begins, and a coder is at work", async () => {
    goal = (await done("goals.create", { title: "Greet people", text: "By name.", budgetUsd: 20 })).id
    await s.world!.until("coders are at work", () => read().leases().some(({ stage }) => stage === "code"))
  }, 30_000)
  test("gets another title without a yes, and more money only with one. An old sight is refused", async () => {
    const { version } = await goalOf(goal)
    expect(await got("goals.change", { goal, title: "Greet everybody" })).toMatchObject({ code: "if-needed" })
    const changed = await done("goals.change", { goal, title: "Greet everybody" }, { if: version })
    expect(changed).toMatchObject({ title: "Greet everybody", text: "By name.", budget: 20 })
    expect(await got("goals.change", { goal, title: "Greet nobody" }, { if: version })).toMatchObject({ code: "changed" })
    // Work that goes on in the meantime changes nothing for somebody who writes.
    const by = agent, more = await call("goals.change", { goal, budgetUsd: 25 }, { by, if: changed.version })
    expect(more).toMatchObject({ got: "ask", ask: { does: expect.arrayContaining([expect.stringContaining("It may cost $25")]) } })
    expect((await goalOf(goal)).budget).toBe(20)
    if (more.got === "ask") await s.settle(more.ask.code)
    expect((await goalOf(goal)).budget).toBe(25)
    expect(read().goal(goal)!.budgetUsd).toBe(25)
  }, 30_000)
  test("changes its place, and the same key does it once", async () => {
    second = (await done("goals.create", { title: "Say when we are open", text: "In a line.", budgetUsd: 3 }, { by: agent })).id
    const key = crypto.randomUUID()
    expect((await done("goals.move", { goal: second, position: 1 }, { by: agent, key })).place).toBe(1)
    const before = events()
    expect((await done("goals.move", { goal: second, position: 1 }, { by: agent, key })).place).toBe(1)
    expect(events()).toBe(before)
    expect((await goalOf(goal)).place).toBe(2)
    expect(await got("goals.move", { goal: "G99", position: 1 })).toMatchObject({ code: "not-found" })
  }, 30_000)
  test("a program may hold it. What a person holds goes on when a person says so", async () => {
    expect((await done("goals.pause", { goal: second, note: "I wait for the hours." }, { by: agent })).held).toMatchObject({ why: "I wait for the hours." })
    expect((await done("goals.resume", { goal: second }, { by: agent })).held).toBeNull()
    await done("goals.pause", { goal: second, note: "Not before Monday." }, { by: s.caller("member") })
    const { waiting } = await done("projects.status", {}), waits = waiting.find(item => item.id === second)
    expect(waits).toMatchObject({ kind: "approval", do: expect.stringContaining(`goals:resume ${second}`) })
    expect(waits!.says).toContain("Not before Monday.")
    expect(await got("goals.resume", { goal: second }, { by: agent })).toMatchObject({ got: "ask", does: expect.stringContaining("Not before Monday.") })
    expect((await goalOf(second)).held).not.toBeNull()
    // A person needs no proof for that.
    expect((await done("goals.resume", { goal: second }, { by: s.caller("member") })).held).toBeNull()
  }, 30_000)
  test("a try says what would become of it, by the engine's own word, and changes nothing", async () => {
    const before = events(), { version } = await goalOf(goal)
    const trial = async (name: Name, input: object, by = agent): Promise<{ possible: boolean; asks: boolean; words: string }> => { const answer = await call(name, input, { by, try: true, ...(operation(name).guard ? { if: version } : {}) }); if (answer.got !== "try") throw new Error(JSON.stringify(answer)); return { possible: answer.trial.possible, asks: answer.trial.asks, words: [...answer.trial.would, answer.trial.problem?.detail ?? ""].join(" ") } }
    expect(await trial("goals.pause", { goal })).toMatchObject({ possible: true, asks: false, words: expect.stringContaining("nothing new begins") })
    expect(await trial("goals.finish", { goal })).toMatchObject({ possible: true, asks: true, words: expect.stringContaining("This was agreed and is not proven") })
    expect((await trial("tasks.depend", { task: "T1", on: ["T1"] })).possible).toBe(false)
    expect((await trial("changes.undo", { change: "T1" }, s.caller("owner"))).possible).toBe(false)
    expect(events()).toBe(before)
  }, 30_000)
})

describe("what was agreed", () => {
  const bye = ASSERTIONS.filter(({ id }) => id.includes("BYE")), forApi = (list: typeof ASSERTIONS) => list.map(({ id, title, behaviour, surface, requires }) => ({ id, title, behaviour, surface, requires }))
  test("a program proposes, the owner sees every line, and only a person agrees", async () => {
    const other = forApi(ASSERTIONS).map((item, i) => (i === 0 ? { ...item, title: "Says it loudly" } : item)), key = crypto.randomUUID()
    const proposed = await done("contracts.propose", { goal, assertions: other, note: "People do not hear it." }, { by: agent, key })
    expect(proposed).toMatchObject({ version: 2, frozen: null })
    expect((await done("contracts.propose", { goal, assertions: other, note: "People do not hear it." }, { by: agent, key })).digest).toBe(proposed.digest)
    expect((await done("contracts.get", { goal })).version).toBe(1)
    expect((await goalOf(goal)).proposed).toMatchObject({ seen: proposed.digest, note: "People do not hear it." })
    expect((await done("projects.status", {})).waiting.find(item => item.id === goal)).toMatchObject({ kind: "approval", says: expect.stringContaining("proposes another list") })
    const { does } = await got("contracts.agree", { goal, seen: proposed.digest }, { by: agent })
    for (const words of ["Changed, ", "Says it loudly", "Work on what changed is made again"]) expect(does).toContain(words)
    // Somebody proposes something else: what was shown before is not what counts any more.
    const later = await done("contracts.propose", { goal, assertions: forApi(ASSERTIONS).slice(bye.length) }, { by: s.caller("member") })
    expect(await got("contracts.agree", { goal, seen: proposed.digest })).toMatchObject({ code: "changed", at: "seen" })
    expect(later.version).toBe(2)
    expect((await done("contracts.list", { goal })).items.map(({ version, frozen }) => [version, frozen === null])).toEqual([[2, true], [1, false]])
    // Proposing what counts already takes it back.
    await done("contracts.propose", { goal, assertions: forApi(ASSERTIONS) }, { by: agent })
    expect((await goalOf(goal)).proposed).toBeNull()
    // Whatever would be another one stands there, also when only the place where it is tried changes. What stays is only counted.
    const moved = forApi(ASSERTIONS).map((item, i) => (i === 0 ? { ...item, surface: "web" as const, requires: ["screenshot"] } : item)), shown = await call("contracts.propose", { goal, assertions: moved }, { by: agent, try: true }), words = shown.got === "try" ? shown.trial.would : []
    expect(words).toHaveLength(3)
    for (const part of [`Changed, ${moved[0]!.id}`, "a page in a browser", "screenshot", "Three points stay as they are."]) expect(words.join(" ")).toContain(part)
    const long = forApi(ASSERTIONS).map((item, i) => (i === 1 ? { ...item, title: `${"x".repeat(180)} TITLEEND`, behaviour: `${"x".repeat(1_500)} BEHAVIOUREND` } : item)), told = await call("contracts.propose", { goal, assertions: long }, { by: agent, try: true })
    for (const part of ["TITLEEND", "BEHAVIOUREND"]) expect(told.got === "try" && told.trial.possible ? told.trial.would.join(" ") : JSON.stringify(told)).toContain(part)
    const last = await done("contracts.propose", { goal, assertions: other }, { by: agent })
    expect(await done("contracts.agree", { goal, seen: last.digest })).toMatchObject({ version: 2, frozen: expect.any(Number) })
    expect(read().contract(goal)!.version).toBe(2)
  }, 30_000)
})

describe("tasks", () => {
  let task = "", waits = ""
  const spec = (key: string) => ({ title: `Teach the program to ${key}`, goal: `Write src/${key}.txt.`, accept: ["It is there."], paths: [`src/${key}.txt`], testPaths: [`test/${key}.test`], kind: "chore" as const })
  test("one is changed while an agent has it, and the agent stops", async () => {
    task = (await done("tasks.create", { goal, spec: spec("wave") }, { by: agent })).id; waits = (await done("tasks.create", { goal, spec: { ...spec("nod"), depends: [task] } }, { by: agent })).id
    const { task: { version }, spec: was } = await taskOf(task)
    expect(was.check).toBe("test")
    await done("tasks.change", { task, spec: { ...spec("wave"), accept: ["It is there.", "It has a hand in it."] } }, { by: agent, if: version })
    expect((await taskOf(task)).spec).toMatchObject({ accept: ["It is there.", "It has a hand in it."], check: "test" })
    expect(await got("tasks.change", { task, spec: spec("shout") }, { by: agent, if: version })).toMatchObject({ code: "changed" })
    // Whoever reads what would happen reads every part that would be another one, to its end.
    const { task: { version: latest } } = await taskOf(task), far = (mark: string): string => `${"x".repeat(150)}${mark}`
    const told = await call("tasks.change", { task, spec: { title: far("TITLEEND"), goal: far("GOALEND"), accept: ["It is there.", far("ACCEPTEND")], paths: [`src/${far("PATHEND")}`], testPaths: [`test/${far("TESTEND")}`], read: [`src/${far("READEND")}`], difficulty: 3 } }, { by: agent, if: latest, try: true })
    for (const part of ["TITLEEND", "GOALEND", "ACCEPTEND", "PATHEND", "TESTEND", "READEND", "from 1 to 3: \"3\""]) expect(told.got === "try" && told.trial.possible ? told.trial.would.join(" ") : JSON.stringify(told)).toContain(part)
    // Left out is left as it is, and what is agreed is taken from nobody.
    const [first] = read().tasks(goal), { task: { version: now }, spec: whole } = await taskOf(first!.id)
    expect(await got("tasks.change", { task: first!.id, spec: { ...whole, fulfils: [] } }, { by: agent, if: now })).toMatchObject({ got: "problem" })
  }, 30_000)
  test("one is told what to wait for, and never for itself", async () => {
    expect(await got("tasks.depend", { task, on: [waits] }, { by: agent })).toMatchObject({ got: "problem", code: expect.stringMatching(/refused|not-now|wrong/) })
    await done("tasks.depend", { task: waits, on: [] }, { by: agent })
    expect(read().task(waits)!.spec.depends).toEqual([])
    await done("tasks.depend", { task: waits, on: [task] }, { by: agent })
    expect(read().task(waits)!.spec.depends).toEqual([task])
  }, 30_000)
  test("one becomes two, and what waited for it waits for both", async () => {
    const key = crypto.randomUUID(), into = [spec("wave"), { ...spec("smile"), depends: ["#1"] }], { items } = await done("tasks.split", { task, into }, { by: agent, key })
    expect(items.map(({ title }) => title)).toEqual(["Teach the program to wave", "Teach the program to smile"])
    expect((await done("tasks.split", { task, into }, { by: agent, key })).items.map(({ id }) => id)).toEqual(items.map(({ id }) => id))
    expect(read().task(items[1]!.id)!.spec.depends).toEqual([items[0]!.id])
    expect(read().task(waits)!.spec.depends.toSorted()).toEqual(items.map(({ id }) => id).toSorted())
    expect(read().task(task)!.status).toBe("canceled")
    expect(await got("tasks.split", { task, into }, { by: agent })).toMatchObject({ got: "problem" })
    // So many that the goal outgrows its plan: a person is asked, and until then the work goes on as it was.
    const many = ["a", "b", "c", "d", "e"].map(spec), { does } = await got("tasks.split", { task: waits, into: many }, { by: agent })
    expect(does).toContain("A person chooses whether it grows.")
    expect([read().goal(goal)!.state, read().task(waits)!.status]).toEqual(["running", "todo"])
  }, 30_000)
  test("a model that the project does not name writes nothing", async () => {
    expect(await got("tasks.assign", { task: waits, pick: { program: "acme", provider: null, model: "acme-9", effort: "" } }, { by: agent })).toMatchObject({ got: "problem" })
    expect(await done("tasks.assign", { task: waits, pick: null }, { by: agent })).toMatchObject({ id: waits })
    for (const { id } of read().tasks(goal)) if (id === waits || read().task(id)!.spec.title.match(/wave|smile/)) if (read().task(id)!.status !== "canceled") await done("tasks.cancel", { task: id })
  }, 30_000)
})

describe("a piece that somebody takes", () => {
  const patchOf = (path: string, lines: string): string => `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.trimEnd().split("\n").length} @@\n${lines.trimEnd().split("\n").map(line => `+${line}`).join("\n")}\n`
  test("is theirs alone, comes back as a patch, and is judged like the rest", async () => {
    const [first] = read().tasks(goal), piece = first!.id, key = crypto.randomUUID(), owner = s.as("owner"), before = await done("work.take", { piece, hours: 1, note: "I do this one." }, { key })
    expect(before).toMatchObject({ piece, branch: `daychain-${piece}` })
    expect(before.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(before.text).toContain("It is right when:")
    expect(before.ends).toBeGreaterThan(Date.now() + 3_000_000)
    expect((await done("work.take", { piece, hours: 1, note: "I do this one." }, { key })).ends).toBe(before.ends)
    expect((await taskOf(piece)).task.taken).toMatchObject({ branch: before.branch, by: { name: "Anna" } })
    expect(await got("work.take", { piece }, { by: other })).toMatchObject({ code: "refused", detail: expect.stringContaining("Anna") })
    expect(await got("work.return", { piece }, { by: other })).toMatchObject({ got: "problem" })
    const { file } = await owner.send({ name: "changes.patch", for: "handover" }, new Blob([patchOf("src/greet.txt", contentOf("src/greet.txt"))])), back = await done("work.return", { piece, file, commit: before.commit, text: "Done at my desk." })
    expect(back.says).toContain("checked and reviewed")
    expect((await taskOf(piece)).task.taken).toBeNull()
    expect((await done("work.return", { piece })).says).toContain("already")
    const { file: again } = await owner.send({ name: "changes.patch", for: "handover" }, new Blob([patchOf("src/greet.txt", "x = 1\n")]))
    expect(await got("work.return", { piece, file: again })).toMatchObject({ code: "refused", detail: expect.stringContaining("Take it again first") })
  }, 30_000)
  test("what a branch has is where a goal begins, and what is no patch is refused", async () => {
    const { bench } = s.world!, { file } = await s.as("owner").send({ name: "notes.patch", for: "handover" }, new Blob(["Just some words."]))
    expect(await got("work.hand_over", { title: "Half", text: "Half done.", file, budgetUsd: 3 })).toMatchObject({ code: "wrong", at: "file" })
    expect(await got("work.hand_over", { title: "Half", text: "Half done.", branch: "nowhere", budgetUsd: 3 })).toMatchObject({ got: "problem", detail: expect.stringContaining("no branch") })
    bench.git("checkout", "-q", "-b", "half", "agents"); bench.commit("half", { "src/half.txt": "half = 1\n" }); bench.git("checkout", "-q", "main")
    const key = crypto.randomUUID(), input = { title: "Half", text: "Half done.", branch: "half", budgetUsd: 3 }, made = await done("work.hand_over", input, { by: agent, key })
    expect((await done("work.hand_over", input, { by: agent, key })).goal).toBe(made.goal)
    expect(read().begun(made.goal)!.patch.files.map(({ path }) => path)).toEqual(["src/half.txt"])
    // It is the program's own, so it may take it back without anybody.
    expect((await done("goals.cancel", { goal: made.goal }, { by: agent })).state).toBe("canceled")
  }, 30_000)
})

test("the service ends between passing a call on and writing it down, and there is one goal", async () => {
  const key = crypto.randomUUID(), input = { title: "Only once", text: "", budgetUsd: 2 }, made = await done("goals.create", input, { by: agent, key }), all = read().goals().length
  // As the row stands when the service was killed after the engine had answered.
  const { Database } = await import("bun:sqlite"), file = new Database(`${s.home}/service/api.db`)
  expect(file.query("UPDATE key SET state = 'running', status = NULL, answer = NULL, run = 'an earlier one' WHERE key = ?").run(key).changes).toBe(1)
  file.close()
  expect((await done("goals.create", input, { by: agent, key })).id).toBe(made.id)
  expect(read().goals()).toHaveLength(all)
  await s.world!.until("it is planned", () => read().goal(made.id)!.state === "running")
  expect(await got("goals.finish", { goal: made.id }, { if: made.version })).toMatchObject({ code: "changed" })
  await done("goals.finish", { goal: made.id }, { if: (await goalOf(made.id)).version })
  expect((await goalOf(made.id)).state).toBe("done_with_exceptions")
}, 30_000)

describe("a change", () => {
  test("goes back with every open remark, and what came later counts", async () => {
    const [, bye] = read().tasks(goal), change = bye!.id
    open()
    await s.world!.until("there is a change", () => read().change(change, "code") !== null)
    const found = async () => (await done("changes.list", { limit: 50 })).items.find(item => item.id === change)!
    const { seen } = await found()
    await done("comments.add", { change, text: "The name is missing.", file: "src/bye.txt", line: 1 })
    expect(await got("changes.send_back", { change, seen: "0".repeat(64), text: "Make it friendlier." })).toMatchObject({ code: "changed" })
    const answer = await call("changes.send_back", { change, seen, text: "Make it friendlier." }, { try: true }), words = answer.got === "try" ? answer.trial.would.join(" ") : ""
    for (const part of ["Make it friendlier.", "one remark on the change that is still open"]) expect(words).toContain(part)
    const key = crypto.randomUUID()
    await done("changes.send_back", { change, seen, text: "Make it friendlier.", notes: [{ file: "src/bye.txt", line: 2, text: "Say goodbye twice." }] }, { key })
    await done("changes.send_back", { change, seen, text: "Make it friendlier.", notes: [{ file: "src/bye.txt", line: 2, text: "Say goodbye twice." }] }, { key })
    // The words with which the work before was refused are what its maker reads. They stand there once.
    const handed = JSON.stringify(read().attemptsOf(change).filter(({ outcome }) => outcome === "refused"))
    for (const part of ["Make it friendlier.", "The name is missing.", "Say goodbye twice."]) expect(handed.split(part)).toHaveLength(2)
    expect((await done("comments.list", { change })).items.every(({ settled }) => settled)).toBe(true)
  }, 40_000)
  test("that was merged is taken out again by a goal of its own, once", async () => {
    const [greet] = read().tasks(goal)
    await s.world!.until("it is merged", () => read().task(greet!.id)!.status === "done")
    expect(await got("changes.undo", { change: greet!.id }, { by: agent })).toMatchObject({ code: "not-allowed" })
    const key = crypto.randomUUID(), undoes = await done("changes.undo", { change: greet!.id, note: "Nobody liked it." }, { key })
    expect(undoes).toMatchObject({ title: "Take back: Teach the program to greet", state: "running" })
    expect((await done("changes.undo", { change: greet!.id, note: "Nobody liked it." }, { key })).id).toBe(undoes.id)
    // Another call for the same change is told of the same goal.
    expect((await done("changes.undo", { change: greet!.id })).id).toBe(undoes.id)
  }, 40_000)
})

test("the example that the service keeps itself says that it cannot do these", async () => {
  expect(await got("goals.pause", { project: DEMO, goal: "G1" })).toMatchObject({ got: "problem", code: expect.stringMatching(/not-built|refused/) })
})
