// Every address for looking in, over the socket of a real engine whose models are scripted.

import { afterEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { TaskSpec } from "../../src/contract"
import { serve, type Served } from "../../src/serve"
import { systemClock } from "../../src/tools/clock"
import { ANA, finish, GOOD, rightCode, world, type World } from "../engine/support"

let w: World, served: Served | null = null
afterEach(async () => { await served?.stop(); served = null; await w.close() })
const start = async (o: Parameters<typeof world>[0]): Promise<void> => { w = await world(o); served = await serve(w.engine, { socket: join(w.state, "engine.sock"), clock: systemClock() }) }
const call = async (path: string): Promise<{ status: number; body: any }> => { const answer = await fetch(`http://engine${path}`, { unix: join(w.state, "engine.sock") }); return { status: answer.status, body: await answer.json() } }
const get = async (path: string): Promise<any> => { const { status, body } = await call(path); if (status !== 200) throw new Error(`${path}: ${status} ${JSON.stringify(body)}`); return body }
const said = async (path: string): Promise<[number, string]> => { const { status, body } = await call(path); return [status, body.error] }
/** Built from parts, so that this file holds nothing a scanner would stop at. */
const KEY = `ghp_${"a1B2c3D4e5".repeat(4)}`

test("everything can be asked while work goes on and afterwards, and what is not there or not possible is told apart", async () => {
  let go = (): void => {}, wait = 0
  const gate = new Promise<void>(done => { go = done }), uses = { since: 1, cpu: 1, memoryMb: 2 }
  const machines = async () => [...w.driver.left().map(id => ({ id, lease: readFileSync(join(w.bench.dir, "computers", id, "lease"), "utf8"), ...uses })), { id: "theirs", lease: "another.lease-1", ...uses }]
  await start({ options: { machines }, cast: { async coder(seat) {
    const [path, content] = rightCode(seat.spec_ as TaskSpec)
    // The first try is wrong, and the first of the other task has a key in it.
    if (seat.nth === 1) { await seat.call("write", { path, content: path === "src/greet.txt" ? "hello = no\n" : `${content}key = ${KEY}\n` }); return void await finish(seat, "Done.") }
    wait++; await gate; await GOOD.coder(seat)
  } } })
  const goal = await w.goal(), coders = () => w.engine.read.attempts(0).filter(attempt => attempt.role === "coder"), on = (path: string) => { const { id } = w.engine.read.tasks().find(task => task.spec.paths[0] === path)!; return coders().filter(attempt => attempt.task === id) }
  await w.until("both are tried again", () => wait === 2)
  const [wrong] = on("src/greet.txt"), [secret] = on("src/bye.txt")

  // Nobody waits while everybody works. A place in this list is a task and not a number.
  expect(await get("/waiting")).toEqual([])
  expect(await get("/waiting?after=T1&limit=1")).toEqual([])
  expect(await get("/waiting/T1")).toMatchObject({ id: "T1", waitsFor: [{ kind: "nothing", id: null }] })
  expect(await get(`/waiting/${goal}`)).toMatchObject({ id: goal, waitsFor: [{ kind: "task", id: "T1" }, { kind: "task", id: "T2" }] })
  expect(await said("/waiting/T99")).toEqual([404, "There is no such goal or task."])
  expect((await get("/computers")).map(({ id: _, ...of }: { id: string }) => of).toSorted((a: { task: string }, b: { task: string }) => (a.task < b.task ? -1 : 1)))
    .toEqual(["T1", "T2"].map(task => ({ ...uses, goal, task, stage: "code", attempt: w.engine.read.leaseOf(task)!.attempt })))

  // What was sent back can still be seen, unless there is a secret in it.
  expect(await get(`/attempts/${wrong!.id}/patch`)).toMatchObject({ task: wrong!.task, part: "code", patch: { files: [{ path: "src/greet.txt" }] } })
  expect(w.engine.read.attempt(secret!.id)!.outcome).toBe("refused")
  expect(await said(`/attempts/${secret!.id}/patch`)).toEqual([409, `Attempt ${secret!.id}, by the coder, has no change on record.`])
  expect(await said("/attempts/999/patch")).toEqual([404, "There is no attempt 999."])
  // It is known what somebody was told as soon as they begin.
  const now = on("src/greet.txt")[1]!, brief = await get(`/attempts/${now.id}/brief`)
  expect([now.outcome, brief.revision]).toEqual(["running", expect.stringMatching(/^[0-9a-f]{40}$/)])
  expect(brief.parts).toContainEqual({ kind: "task", name: now.task, version: expect.stringMatching(/^[0-9a-f]{12}$/), whole: true })
  expect(await said("/attempts/999/brief")).toEqual([404, "There is no attempt 999."])

  go()
  expect(await w.ended(goal)).toBe("done")
  const other = on("src/greet.txt")[1]!.id
  expect((await get(`/attempts/${other}/patch?against=${wrong!.id}`)).patch.text).toContain("-hello = no\n+hello = Hello, Ana")
  expect((await said(`/attempts/${other}/patch?against=${on("src/bye.txt")[1]!.id}`))[0]).toBe(409)
  expect(await get("/waiting/T1")).toMatchObject({ says: "T1 is merged." })
  expect((await get("/usage?by=task")).parts.map((part: { by: string }) => part.by).toSorted()).toEqual([goal, "T1", "T2"])
  // Without a way to divide it, it is the list of rows that it always was.
  expect((await get("/usage?after=0&limit=2")).length).toBe(2)
  expect(await get("/forecast")).toMatchObject({ goals: [], from: 2 })
  expect(await get("/outcomes")).toMatchObject({ merges: 2 })
  expect(await get("/breakers")).toEqual([])
  expect((await get("/skills")).length).toBeGreaterThan(0)
  expect(await get("/skills/loads")).toEqual([])
}, 40_000)

test("settled questions, the log of actions and notes come in parts", async () => {
  await start({ profile: "autonomy: { plan: ask, change: auto, merge: auto }" })
  const goal = await w.goal()
  await w.until("the plan waits", () => w.engine.read.goal(goal)!.state === "planned")
  const [question] = await get("/questions?state=open")
  expect(await get(`/questions/${question.id}`)).toEqual(question)
  expect(await w.engine.run({ kind: "question.answer", question: question.id, option: "yes", text: "" }, ANA)).toMatchObject({ ok: true })
  expect(await get("/questions?state=answered")).toMatchObject([{ id: question.id, answered: { by: ANA } }])
  expect(await get(`/questions?goal=${goal}&state=open`)).toEqual([])
  expect(await said("/questions/Q99")).toEqual([404, "There is no such question."])
  expect(await said("/questions?state=lost")).toEqual([400, '"state" is one of open, answered, withdrawn, settled.'])
  expect(await said("/questions?before=x")).toEqual([400, '"before" must be a whole number.'])

  const [last, before] = await get("/commands?limit=2")
  expect(last).toMatchObject({ kind: "question.answer", by: ANA, ok: true })
  expect(await get(`/commands?limit=1&before=${last.id}`)).toEqual([before])
  expect((await get("/commands?after=0&limit=1"))[0].kind).toBe("goal.create")

  const ids: string[] = []
  for (const [title, body] of [["Doors", "They squeak in winter."], ["Paint", "Only green is left."], ["Mice", "Somebody saw three."]] as const) ids.push((await w.engine.run({ kind: "memory.write", doc: { kind: "note", title, body, scope: [], evidence: [], supersedes: null } }, ANA)).id!)
  const first = await get("/memory?limit=2"), rest = await get(`/memory?limit=2&after=${first[1].id}`)
  expect([...first, ...rest].map((note: { id: string }) => note.id).toSorted()).toEqual(ids.toSorted())
  expect(await get("/memory?find=squeak&kind=note")).toMatchObject([{ id: ids[0] }])
  expect((await said("/memory?after=note-none"))[0]).toBe(404)
  expect(await get(`/memory/${ids[0]}`)).toMatchObject({ note: { title: "Doors" }, earlier: [] })
  expect(await said("/memory/none")).toEqual([404, "There is no such note."])
  expect(await said("/computers")).toEqual([409, "The computers of this engine cannot be listed."])
  expect(await said("/attempts/1/brief/more")).toEqual([404, "There is nothing at this address."])
  expect(await said("/skills/none")).toEqual([404, "There is nothing at this address."])
}, 40_000)
