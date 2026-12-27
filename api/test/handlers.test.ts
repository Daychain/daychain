// Every operation that the catalogue calls built is answered by a real service, and what comes back has the shape that the catalogue promises.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Answer, Handlers, Options } from "../contract"
import { all, fault, isBuilt, operation, sample, type Name } from "../operations"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, goal = ""
const chat = Object.fromEntries((["chats.list", "chats.create", "chats.get", "chats.send", "chats.stop", "proposals.list", "proposals.confirm", "proposals.dismiss"] as const).map(name => [name, { run: async () => sample(operation(name).out) }])) as unknown as NonNullable<Handlers> as never
beforeAll(async () => {
  s = await startStand({ engine: true, rest: true, chat })
  goal = (await s.as("owner").call("goals.create", { project: GREETER, title: "Greet people", text: "The program greets and says goodbye to people by name, and to strangers without one.", budgetUsd: 20 })).id
  await s.world!.ended(goal)
}, 60_000)
afterAll(() => s.stop())

const built = all.filter(([, it]) => it.at === "service" && isBuilt(it)).map(([name]) => name)
/** One call past HTTP as the owner. A problem, a shape that does not fit and an ask are faults, unless the test wants them. */
async function answer(name: Name, input: object, options: Options = {}): Promise<Answer> {
  const got = await s.api.call(s.caller("owner"), name, input, { ...(operation(name).repeat === "key" ? { key: crypto.randomUUID() } : {}), ...options })
  if (got.got === "problem") throw new Error(`${name}: ${got.problem.detail} (${got.problem.code}${got.problem.at ? ` at ${got.problem.at}` : ""})`)
  if (got.got === "data" || got.got === "job" || got.got === "file") {
    const data = got.got === "data" ? got.data : got.got === "job" ? got.job : got.fields, wrong = fault(got.got === "job" ? operation("jobs.get").out : operation(name).out, JSON.parse(JSON.stringify(data)))
    if (wrong) throw new Error(`${name} gave something else than the catalogue says, at ${wrong.at}: ${wrong.says}\n${JSON.stringify(data).slice(0, 1_500)}`)
  }
  return got
}
const data = async (name: Name, input: object, options?: Options): Promise<any> => { const got = await answer(name, input, options); if (got.got !== "data") throw new Error(`${name} gave ${got.got}.`); return got.data }

test("there is an answer for every operation that is built, and only for one more when the service brought it", () => {
  const owner = s.caller("owner"), offered = new Set([null, DEMO, GREETER].flatMap(project => s.api.offered(owner, project)))
  // Nothing that comes in over the port, so no page either, is offered to put a value of a secret in.
  expect(built.filter(name => !offered.has(name))).toEqual(["secrets.set"])
  expect([...offered].filter(name => !built.includes(name)).filter(name => !Object.hasOwn(s.people.handlers, name))).toEqual([])
})
test("one that is not built says so, with what it waits for", async () => {
  const open = all.filter(([name, it]) => it.at === "service" && !isBuilt(it) && !Object.hasOwn(s.people.handlers, name))
  // It gets shorter with everything that is built. It only must not be empty by mistake.
  expect(open.length).toBeGreaterThan(0)
  for (const [name] of open) {
    const got = await s.api.call(s.caller("owner"), name, sample(operation(name).in), { key: crypto.randomUUID() })
    expect([name, got.got === "problem" ? got.problem.code : got.got]).toEqual([name, "not-built"])
  }
})

describe("everything that can be read has its shape", () => {
  const ids: Record<string, any> = {}
  const G = { project: GREETER }, D = { project: DEMO }
  test("the factory and its projects", async () => {
    for (const name of ["factory.status", "factory.health", "factory.about", "factory.doctor", "projects.list", "me.get"] as const) await answer(name, {})
    for (const at of [G, D]) for (const name of ["projects.get", "projects.status"] as const) await answer(name, at)
    expect((await data("projects.list", {})).items.map((item: any) => item.id)).toEqual([DEMO, GREETER])
  })
  test("a goal with its contract, plan, tasks, attempts, agents and changes", async () => {
    expect((await data("goals.list", G)).items).toHaveLength(1)
    expect(await data("goals.get", { ...G, goal })).toMatchObject({ goal: { id: goal, project: GREETER, state: "done" } })
    const contract = await data("contracts.get", { ...G, goal })
    expect(contract.assertions[0]).toMatchObject({ id: "VAL-GREET-001", who: "You" })
    expect((await data("contracts.list", { ...G, goal })).items.length).toBeGreaterThan(0)
    expect((await data("plans.get", { ...G, goal })).tasks).toHaveLength(2)
    const tasks = (await data("tasks.list", { ...G, goal })).items
    expect(tasks.map((task: any) => task.status)).toEqual(["done", "done"])
    ids.task = tasks[0].id
    await answer("tasks.get", { ...G, task: ids.task })
    const attempts = (await data("attempts.list", { ...G, task: ids.task })).items
    expect(attempts.length).toBeGreaterThan(1)
    await answer("attempts.get", { ...G, attempt: attempts[0].id })
    const agents = (await data("agents.list", G)).items
    if (agents[0]) await answer("agents.get", { ...G, agent: agents[0].id })
    const changes = (await data("changes.list", G)).items
    expect(changes.length).toBeGreaterThan(0)
    await answer("changes.get", { ...G, change: changes[0].id })
    expect(JSON.stringify(await data("changes.diff", { ...G, change: changes[0].id }))).toContain("src/")
  })
  test("a remark stays on the change, with its line and who wrote it, until it is settled", async () => {
    const { items: [{ id: change }] } = await data("changes.list", G), { files } = await data("changes.get", { ...G, change }), first = await data("comments.add", { ...G, change, text: "Why this greeting?", file: files[0].path, line: 1 })
    expect(first).toMatchObject({ change, file: files[0].path, line: 1, body: "Why this greeting?", settled: false, told: null, by: { kind: "person" } })
    const second = await data("comments.add", { ...G, change, text: "Because people like it.", replyTo: first.id })
    expect((await data("comments.list", { ...G, change })).items).toEqual([first, second])
    expect(await data("comments.settle", { ...G, change, comment: first.id })).toEqual({ ...first, settled: true })
    expect((await data("comments.list", { ...G, change })).items.map((remark: any) => remark.settled)).toEqual([true, false])
    for (const [wrong, says] of [[{ file: "src/nowhere.txt" }, "does not touch"], [{ line: 3 }, "in which file"], [{ replyTo: "c_nobody" }, "no remark"]] as const) await expect(data("comments.add", { ...G, change, text: "x", ...wrong })).rejects.toThrow(says)
    await expect(data("comments.list", { ...G, change: "T999" })).rejects.toThrow("not-found")
  })
  test("what was proven, found, decided and said", async () => {
    const proof = (await data("proof.list", { ...G, goal })).items
    expect(proof.length).toBeGreaterThan(0)
    expect((await data("proof.verify", { ...G, run: proof[0].run, proof: proof[0].id })).ok ?? true).toBe(true)
    const file = await answer("proof.get", { ...G, run: proof[0].run, proof: proof[0].id })
    if (file.got !== "file") throw new Error("No file.")
    expect(await new Response(file.body).text()).toContain("asked for")
    await answer("validations.list", { ...G, goal })
    for (const name of ["findings.list", "decisions.list", "messages.list", "questions.list", "spending.get", "limits.get"] as const) await answer(name, G)
  })
  test("the demo project, which has questions and talk but no goals", async () => {
    for (const name of ["tasks.list", "agents.list", "changes.list", "questions.list", "messages.list", "decisions.list", "spending.get"] as const) ids[name] = (await data(name, D)).items
    await answer("tasks.get", { ...D, task: ids["tasks.list"][0].id })
    await answer("agents.get", { ...D, agent: ids["agents.list"][0].id })
    await answer("questions.get", { ...D, question: ids["questions.list"][0].id })
    const found = await answer("changes.get", { ...D, change: ids["changes.list"][0].id })
    expect(found.got).toBe("data")
    await answer("changes.diff", { ...D, change: ids["changes.list"][0].id })
  })
  test("people, programs, requests, the record, long work and the catalogue itself", async () => {
    await s.program()
    for (const name of ["programs.list", "asks.list", "proofs.list", "tokens.list", "records.list", "webhooks.list", "jobs.list", "chats.list", "proposals.list", "operations.find"] as const) await answer(name, {})
    await answer("operations.get", { name: "goals.create" })
    const program = (await data("programs.list", {})).items[0].id
    await answer("programs.get", { program })
    for (const form of ["openapi", undefined]) await answer("operations.export", form ? { form } : {})
    const { mark } = await data("records.list", {})
    if (mark) await answer("events.since", { mark: "ev_none" }).catch(error => expect(String(error)).toContain("gone"))
    const file = await answer("spending.export", { project: GREETER })
    if (file.got !== "file") throw new Error("No file.")
    expect((await new Response(file.body).text()).split("\n").length).toBeGreaterThan(1)
  })
})
