import { afterEach, expect, test } from "bun:test"
import { existsSync, lstatSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { EngineEvent, EngineSnapshot } from "../../src/contract"
import { serve, type Served } from "../../src/serve"
import { systemClock } from "../../src/tools/clock"
import { contentOf, world, type World } from "./support"

let w: World, served: Served | null = null
afterEach(async () => { await served?.stop(); served = null; await w.close() })
const start = async (): Promise<string> => { w = await world(); const socket = join(w.state, "engine.sock"); served = await serve(w.engine, { socket, clock: systemClock() }); return socket }
const call = (path: string, init: RequestInit = {}) => fetch(`http://engine${path}`, { ...init, unix: join(w.state, "engine.sock") })
const get = async (path: string): Promise<any> => { const answer = await call(path); expect(answer.status).toBe(200); return answer.json() }
const act = (body: unknown) => call("/actions", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) })

test("only the owner can open the socket, and it goes away again", async () => {
  const socket = await start()
  expect(statSync(socket).mode & 0o777).toBe(0o600)
  expect(statSync(w.state).mode & 0o777).toBe(0o700)
  await served!.stop(); served = null
  expect(existsSync(socket)).toBe(false)
  writeFileSync(socket, "mine")
  await expect(serve(w.engine, { socket, clock: systemClock() })).rejects.toThrow("is not a socket")
  rmSync(socket)
  // A socket that a killed engine left behind is replaced.
  const killed = Bun.spawn([process.execPath, "-e", `Bun.serve({ unix: ${JSON.stringify(socket)}, fetch: () => new Response() }); console.log("up"); setInterval(() => {}, 1000)`], { stdout: "pipe" })
  await killed.stdout.getReader().read()
  killed.kill("SIGKILL")
  await killed.exited
  expect(lstatSync(socket).isSocket()).toBe(true)
  served = await serve(w.engine, { socket, clock: systemClock() })
  expect((await get("/snapshot")).state).toBe("running")
})

test("an engine that still answers is not cut off, and one that stops leaves the socket of a later one alone", async () => {
  const socket = await start(), first = served!
  await expect(serve(w.engine, { socket, clock: systemClock() })).rejects.toThrow("Another engine already answers")
  expect((await get("/snapshot")).state).toBe("running")
  // Somebody removed the file by hand, so a second one could start.
  rmSync(socket)
  served = await serve(w.engine, { socket, clock: systemClock() })
  await first.stop()
  expect((await get("/snapshot")).state).toBe("running")
})

test("a person makes a goal through it, follows it and reads all that belongs to a task", async () => {
  await start()
  const made = await (await act({ actor: "person:ana", action: { kind: "goal.create", title: "Greet people", body: "The program greets people by name.", budgetUsd: 20, origin: null } })).json() as { ok: boolean; id: string }
  expect(made).toMatchObject({ ok: true, id: "G1" })
  expect(await w.ended("G1")).toBe("done")

  const snapshot: EngineSnapshot = await get("/snapshot")
  expect(snapshot).toMatchObject({ name: "Greeter", state: "running", goals: [{ id: "G1", state: "done" }] })
  const { goal, contracts, validations } = await get("/goals/G1")
  expect([goal.id, contracts.length, validations.length]).toEqual(["G1", 1, 1])

  const detail = await get("/tasks/T1")
  expect(detail.task.status).toBe("done")
  expect(detail.attempts.map((attempt: { role: string }) => attempt.role)).toEqual(["tester", "coder", "reviewer"])
  expect(detail.handoffs.length).toBe(2)
  expect(detail.patches.tests.files[0].path).toBe("test/greet.test")
  expect(detail.patches.code.text).toContain(contentOf("src/greet.txt").split("\n")[0]!)
  expect(detail.messages[0]).toMatchObject({ from: "agent:planner-1", kind: "kickoff" })
  expect(detail.evidence.results.map((item: { result: string }) => item.result)).toEqual(["pass", "pass"])

  const [file] = detail.evidence.files, proof = await call(`/evidence/${detail.evidence.run}/${file.id}`)
  expect(proof.headers.get("content-disposition")).toBe("attachment")
  expect(new Bun.CryptoHasher("sha256").update(await proof.text()).digest("hex")).toBe(file.sha256)

  const attempts = await get("/attempts?after=0&limit=2"), again = await get(`/attempts?after=${attempts[1].id}&again=1&limit=1`)
  expect(attempts.map((attempt: { id: number }) => attempt.id)).toEqual([1, 2])
  expect(again.map((attempt: { id: number }) => attempt.id)).toEqual([1, 3])
  const coder = detail.attempts[1].id, one = await get(`/attempts/${coder}`)
  expect(one.handoff.derived).toBe(false)
  expect(one.tools.map((tool: { tool: string }) => tool.tool)).toEqual(["write", "run", "finish"])
  const messages = await get("/messages?after=0")
  expect(await get(`/messages?after=${messages[0].id}`)).toEqual(messages.slice(1))
  expect((await get("/decisions")).length).toBeGreaterThan(0)
  expect((await get("/usage")).length).toBeGreaterThan(0)
  expect(await get(`/events?after=${snapshot.cursor}`)).toEqual([])
}, 20_000)

test("proof is only given out from its own folder", async () => {
  await start()
  await act({ actor: "person:ana", action: { kind: "goal.create", title: "Greet people", body: "Greets.", budgetUsd: 20, origin: null } })
  await w.ended("G1")
  const run = w.engine.read.validations("G1")[0]!, folder = join(w.engine.evidence, run.id), name = readdirSync(folder)[0]!
  const item = run.evidence.find(file => file.file === name)!
  rmSync(join(folder, name)); symlinkSync(join(w.state, "engine.db"), join(folder, name))
  expect(lstatSync(join(folder, name)).isSymbolicLink()).toBe(true)
  expect((await call(`/evidence/${run.id}/${item.id}`)).status).toBe(404)
  for (const path of [`/evidence/${run.id}/..%2F..%2Fengine.db`, "/evidence/..%2f../engine.db", `/evidence/${run.id}/nothing`]) expect((await call(path)).status).toBe(404)
}, 20_000)

test("a change needs a person's name and goes through the kernel", async () => {
  await start()
  for (const actor of ["agent:orchestrator-1", "system", "service:x", "person:", 7, undefined]) expect((await act({ actor, action: { kind: "pause" } })).status).toBe(400)
  expect((await act("{")).status).toBe(400)
  expect((await act({ actor: "person:ana" })).status).toBe(400)
  expect(await (await act({ actor: "person:ana", action: { kind: "shell.run", command: "ls" } })).json()).toMatchObject({ ok: false })
  expect(await (await act({ actor: "person:ana", action: { kind: "goal.create", title: 7 } })).json()).toMatchObject({ ok: false })
  expect(w.engine.snapshot().state).toBe("running")
  expect(await (await act({ actor: "person:ana", action: { kind: "pause" } })).json()).toMatchObject({ ok: true })
  expect(w.engine.snapshot().state).toBe("paused")
  expect((await call("/snapshot", { method: "DELETE" })).status).toBe(405)
  expect((await call("/tasks", { method: "POST", body: "{}" })).status).toBe(405)
  for (const path of ["/", "/nothing", "/tasks/T99", "/tasks/x", "/goals/T1", "/attempts/x", "/attempts/99", "/snapshot/1/2/3"]) expect((await call(path)).status).toBe(404)
  expect((await call("/events?after=-1")).status).toBe(400)
  expect((await call("/events?after=x")).status).toBe(400)
})

test("the stream starts after the cursor and brings each event once", async () => {
  await start()
  const cursor = w.engine.snapshot().cursor, answer = await call(`/stream?after=${cursor}`), reader = answer.body!.getReader(), seen: EngineEvent[] = []
  expect(answer.headers.get("content-type")).toBe("text/event-stream")
  await act({ actor: "person:ana", action: { kind: "pause" } })
  await act({ actor: "person:ana", action: { kind: "resume" } })
  let text = ""
  while (seen.length < 2) {
    text += new TextDecoder().decode((await reader.read()).value)
    seen.splice(0, seen.length, ...[...text.matchAll(/^data: (.*)$/gm)].map(match => JSON.parse(match[1]!)))
  }
  await reader.cancel()
  expect(seen).toEqual(w.engine.read.events(cursor))
})

test("a stream on which nothing happens stays open for longer than a server waits on a silent connection by itself", async () => {
  w = await world()
  // Nothing is ever due, so not even the sign of life is said: only the server itself can end this.
  const socket = join(w.state, "engine.sock"), clock = { now: () => Date.now(), after: () => () => {} }
  served = await serve(w.engine, { socket, clock })
  const reader = (await call("/stream?after=0")).body!.getReader()
  for (const end = Date.now() + 14_000; Date.now() < end; ) {
    const read = await Promise.race([reader.read().then(({ done }) => (done ? "closed" : "said"), () => "cut"), Bun.sleep(end - Date.now()).then(() => "open")])
    expect(read).not.toBe("closed")
    expect(read).not.toBe("cut")
    if (read === "open") break
  }
  await reader.cancel()
}, 30_000)
