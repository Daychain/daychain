// What breaks around the service, and what it then does: it says so in the list of what is wrong, goes on with everything else, and works again when
// the cause is gone.

import { afterAll, afterEach, expect, test } from "bun:test"
import { chmodSync, existsSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Database } from "bun:sqlite"
import { openAnswers } from "../src/doors/answers"
import { dockerImages } from "../src/engines/images"
import { steady } from "../src/steady"
import { openStore } from "../src/store"
import { removeTempDirs, tempDir } from "./helpers"
import { answers, git, type Harness, harness, product, running, until } from "./service.harness"

const open: Harness[] = []
const made = (...given: Parameters<typeof harness>): Harness => { const it = harness(...given); open.push(it); return it }
afterEach(async () => { for (const it of open.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)

const troubles = (it: Harness) => it.service.troubles.list()
const shown = async (it: Harness, id: string) => (await it.get("/api/workstreams")).find((row: any) => row.id === id)
const listed = async (it: Harness, id: string) => (await it.call("projects.list", { limit: 50 })).items.find(row => row.id === id)!

test("a record that cannot be written is said once, shows no old state as if it were now, and is over when it can be written", async () => {
  const it = made({ syncEveryMs: 20 }), id = await running(it)
  await until(async () => (await shown(it, id))?.state === "running", "The project")
  it.service.store.sql.one("PRAGMA query_only=1")
  await until(() => troubles(it).some(({ id }) => id === "record"), "The trouble")
  expect(troubles(it)).toMatchObject([{ kind: "record", project: null, what: "The record of this factory cannot be written: its file must not be written.", fixes: "person" }])
  // Whoever is signed in still gets in, and is told what is not known.
  expect(await shown(it, id)).toMatchObject({ state: "unreachable", reason: "What it does now is not known, because the record of this factory cannot be written.", working: 0 })
  expect(await it.get("/api/health")).toMatchObject({ ok: true, record: false })
  await Bun.sleep(200)
  expect(it.service.log.read({ limit: 200, find: "cannot be followed" }).items).toHaveLength(1)
  it.service.store.sql.one("PRAGMA query_only=0")
  await until(() => !troubles(it).length, "The end of the trouble")
  expect((await shown(it, id)).state).toBe("running")
  expect(await it.get("/api/health")).not.toHaveProperty("record")
})

test("one answer that cannot be brought keeps no other back, and a fault in it is told once", async () => {
  const store = openStore(":memory:"), told: string[] = [], brought: string[] = []
  const work = { answer: async (item: { id: string }) => { brought.push(item.id); return { ok: true, note: "", answered: "continued" as const } } }
  const inside = { o: { work, log: { add: (_level: string, _part: string, line: string) => told.push(line) } }, store, bus: { publish: () => 0 }, people: {}, now: () => 10_000 } as any, all = openAnswers(inside)
  for (const id of ["a", "b"]) {
    store.upsertAttention({ id, workstream: "shop", kind: "question", class: "promise", task: null, title: id, body: "", options: [], opened: 1, resolved: null, resolvedBy: null, answer: null })
    store.resolveAttention(id, "Anna", "yes", id === "a" ? 5 : 6)
    store.sql.run("UPDATE attention SET answered='saved', reply=? WHERE id=?", id === "a" ? "{ cut off" : JSON.stringify({ option: null, text: "yes", as: "person:anna" }), id)
  }
  await all.bring()
  await all.bring()
  expect(brought).toEqual(["b"])
  expect(told).toHaveLength(1)
  expect(told[0]).toContain("could not all be brought")
  store.sql.run("UPDATE attention SET reply=NULL WHERE id='a'")
  await all.bring()
  expect(told[1]).toContain("it works again")
  all.close()
  store.close()
})

test("work that is done again and again survives its own faults, and also whoever it tells of them", async () => {
  const told: string[] = [], quietly = steady({ says: "The look", tell: (level, line) => { told.push(`${level} ${line}`); throw new Error("nobody hears") } })
  for (const why of ["a", "a", "b", ""]) expect(await quietly(() => { if (why) throw new Error(why) })).toBe(why === "")
  expect(told).toEqual(["error The look: a", "error The look: b", "info The look: that is over, it works again."])
})

test("what nobody caught is said in one line, and the process ends in good order", async () => {
  const file = join(tempDir(), "falls.ts")
  writeFileSync(file, `
    import { lastResort } from ${JSON.stringify(join(import.meta.dir, "../src/steady.ts"))}
    lastResort(process, { tell: line => console.log(line), end: async () => { await Bun.sleep(50); console.log("put away"); process.exit(1) } })
    setTimeout(() => { throw new Error("one") }, 5)
    setTimeout(() => void Promise.reject(new Error("two")), 20)
    setInterval(() => {}, 1000)
  `)
  const child = Bun.spawnSync([process.execPath, file], { timeout: 10_000 }), lines = child.stdout.toString().trim().split("\n")
  expect(child.exitCode).toBe(1)
  expect(lines).toHaveLength(3)
  expect(lines[0]).toContain("Something broke that nobody caught, so the service ends and has to be started again: one")
  expect(lines[2]).toBe("put away")
})

test("an engine that answers in an unknown form is said to do so, and the other projects go on", async () => {
  const it = made({ syncEveryMs: 20 }), id = await running(it), other = await running(it, "Blog"), { pid } = it.service.engines.view(id)!
  it.does(id, "strange")
  await until(() => troubles(it).length, "The trouble")
  expect(troubles(it)).toMatchObject([{ id: `engine:${id}`, kind: "engine-silent", what: "The engine of Garden shop: It answers in a way this service does not know: the list of holds is missing." }])
  await until(async () => (await shown(it, id)).state === "unreachable", "The state")
  expect((await listed(it, id)).state).toBe("unreachable")
  await Bun.sleep(1_800)
  expect(it.service.engines.view(id)!.pid).toBe(pid)
  expect(it.service.engines.view(other)!.is).toBe("up")
  it.does(id, "")
  await until(() => !troubles(it).length, "The end of the trouble")
})

test("factory files that cannot be read stop no other project, and their own engine goes on", async () => {
  const it = made({ syncEveryMs: 20 }), id = await running(it), other = await running(it, "Blog"), file = join(it.service.projects.row(id).tree!, "factory.yaml")
  const { pid } = it.service.engines.view(id)!
  chmodSync(file, 0o000)
  try {
    await it.service.projects.refresh()
    expect(troubles(it)).toMatchObject([{ id: `files:${id}`, project: id, fixes: "person" }])
    expect(troubles(it)[0]!.what).toStartWith("The factory files of Garden shop cannot be read.")
    expect([id, other].map(id => it.service.engines.view(id)?.is)).toEqual(["up", "up"])
    expect(it.service.engines.view(id)!.pid).toBe(pid)
    // Also when the service starts with it. The looks go on, so that it comes back by itself.
    await it.again()
    await it.up(other)
    expect(it.service.engines.view(id)).toBeNull()
    await until(async () => (await shown(it, id))?.reason === "Its factory files cannot be read.", "The reason")
  } finally { chmodSync(file, 0o644) }
  await it.service.projects.refresh()
  await it.up(id)
  expect(troubles(it)).toEqual([])
})

test("a set-up that was cut off is finished when all its files are there, and taken back when they are not", async () => {
  const it = made(), { project: id } = await it.done(await it.call("projects.create", { name: "Garden shop", starter: "web" }))
  await it.call("projects.setup", answers(id))
  const { folder, tree } = it.service.projects.row(id), cut = (said: object): void => {
    const db = new Database(join(it.home, "service.db"))
    db.query("UPDATE project SET state='new', tree=NULL, part=NULL, said=? WHERE id=?").run(JSON.stringify(said), id)
    db.close()
  }
  const files = git(folder!, "ls-files").split("\n")
  await it.service.stop()
  cut({ start: "node server.js", began: files })
  await it.again()
  expect(it.service.projects.row(id)).toMatchObject({ state: "set", tree, said: { start: "node server.js" } })
  expect((await listed(it, id)).state).toBe("stopped")

  // The last file never arrived, and a person has put one of their own there since.
  await it.service.stop()
  cut({ began: files })
  rmSync(tree!, { recursive: true })
  rmSync(join(folder!, ".git"), { recursive: true })
  git(folder!, "init", "--quiet", "--initial-branch=main")
  await it.again()
  expect(files.filter(file => existsSync(join(folder!, file)))).toEqual([])
  expect(it.service.projects.row(id)).toMatchObject({ state: "new", said: {} })
  await it.call("projects.setup", answers(id))
  expect(it.service.projects.row(id).state).toBe("set")
  expect(existsSync(join(tree!, "factory.yaml"))).toBe(true)
})

test("nobody is shown at work when the engine is gone, and it is at work again when the engine is", async () => {
  const it = made({ syncEveryMs: 20 }), id = await running(it)
  it.does(id, "tries")
  await until(async () => (await shown(it, id)).working === 1, "The step")
  // It ends, and cannot start again.
  it.does(id, "tries wrong")
  process.kill(it.service.engines.view(id)!.pid!, "SIGKILL")
  await until(() => it.service.engines.view(id)!.is === "stuck", "The end")
  await until(async () => (await shown(it, id)).working === 0, "The rest")
  const one = await it.get(`/api/workstreams/${id}`)
  expect(one.workstream.state).toBe("stopped")
  expect(one.agents).toMatchObject([{ state: "idle", activity: "It was cut off when its engine stopped, and is taken up again when the engine runs." }])
  expect((await listed(it, id)).working).toBe(0)
  const port = it.api.given!.projects().find(port => port.id === id)!, signal = AbortSignal.timeout(5_000)
  expect((await port.read("attempts.list", { project: id, limit: 5 }, signal)).items).toMatchObject([{ outcome: "stopped", reason: "Cut off when its engine stopped." }])
  expect((await port.read("attempts.list", { project: id, limit: 5, outcome: "running" }, signal)).items).toEqual([])
  it.does(id, "tries")
  await it.service.engines.again(id)
  await until(async () => (await shown(it, id)).working === 1, "The step after it")
})

test("a project with an open goal never says that there is nothing to do", async () => {
  const it = made({ syncEveryMs: 20 }), id = await running(it)
  await until(async () => (await shown(it, id))?.state === "running", "The project")
  expect((await shown(it, id)).reason).toBe("There is nothing to do. Give it a goal.")
  it.does(id, "goal")
  const says = "1 goal is open, and nothing runs at the moment."
  await until(async () => (await shown(it, id)).reason === says, "The other sentence")
  expect((await listed(it, id)).reason).toBe("One goal is open, and nothing runs at the moment.")
})

test("a factory of its own says that its project is away, and goes on when it is back", async () => {
  const it = made({ syncEveryMs: 20 }), folder = product(join(it.root, "shop")), factory = join(it.root, "factory")
  const { project: first } = await it.done(await it.call("projects.create", { name: "First", starter: "web" }))
  await it.call("projects.setup", answers(first))
  // The files of a factory inside a project, moved to a repository of their own.
  renameSync(it.service.projects.row(first).tree!, factory)
  git(factory, "init", "--quiet", "--initial-branch=main")
  git(factory, "add", "--all")
  git(factory, "commit", "--quiet", "-m", "Begin")
  const { project: id } = await it.done(await it.call("projects.create", { name: "Shop", from: "folder" }))
  await it.call("projects.place", { project: id, folder: factory })
  await it.call("projects.place", { project: id, folder })
  const { digest } = await it.call("approvals.get", { project: id })
  await it.call("approvals.give", { project: id, seen: digest! })
  await it.up(id)
  const place = realpathSync(folder)
  renameSync(folder, `${folder}-away`)
  await it.service.projects.refresh()
  expect(troubles(it).filter(({ project }) => project === id)).toMatchObject([{ id: `folder:${id}`, what: `The folder of Shop is not there any more: ${place}` }])
  await until(() => it.service.engines.view(id) === null, "The end of its engine")
  expect(await listed(it, id)).toMatchObject({ state: "stopped", reason: "Its folder is not there." })
  renameSync(`${folder}-away`, folder)
  await it.service.projects.refresh()
  await it.up(id)
  expect(troubles(it).filter(({ project }) => project === id)).toEqual([])
})

test("Docker that takes a call and never answers holds nothing up for long, and is said", async () => {
  const folder = tempDir(), docker = join(folder, "docker")
  writeFileSync(docker, "#!/bin/sh\nexec sleep 60\n")
  chmodSync(docker, 0o755)
  const images = dockerImages({ env: () => ({ PATH: "/usr/bin:/bin" }), command: docker, answerMs: 200 }), before = performance.now()
  expect(await images.has("node:26")).toBeNull()
  const end = new AbortController(), patient = dockerImages({ env: () => ({ PATH: "/usr/bin:/bin" }), command: docker })
  setTimeout(() => end.abort(), 100)
  expect(await patient.has("node:26", end.signal)).toBeNull()
  expect(performance.now() - before).toBeLessThan(3_000)

  const it = made()
  it.images.picture.docker = false
  const id = await running(it)
  expect(it.said(id).filter(line => line.start)).toHaveLength(1)
  expect(it.service.log.read({ limit: 100, find: "Docker does not answer" }).items.length).toBeGreaterThan(0)
})

test("the way in for programs closes its streams before the connections are cut", async () => {
  let to: ReadableStreamDefaultController<Uint8Array> | null = null
  const says = (text: string) => new TextEncoder().encode(text)
  const it = made({ createApi: () => ({
    fetch: async (request: Request) => (new URL(request.url).pathname === "/api/v1/stream" ? new Response(new ReadableStream<Uint8Array>({ start(given) { to = given; given.enqueue(says("begun\n")) } })) : null),
    call: () => Promise.reject(new Error("Not in this test.")), offered: () => [], async close() { to?.enqueue(says("bye\n")); to?.close() },
  }) as any })
  const answer = await fetch(`${it.service.url}/api/v1/stream`), text = answer.text()
  await until(() => to, "The stream")
  await it.service.stop()
  expect(await text).toBe("begun\nbye\n")
})

test("what is new at an engine is shown at once, and not only when the next round comes", async () => {
  const it = made({ syncEveryMs: 60_000 }), id = await running(it)
  await until(async () => (await shown(it, id))?.state === "running", "The project", 3_000)
  it.does(id, "tries")
  await until(async () => (await shown(it, id)).working === 1, "The step", 3_000)
})

test("a model that keeps failing is on the list also with an engine that cannot say it itself", async () => {
  const it = made(), id = await running(it)
  it.does(id, "tired")
  const found = await until(() => troubles(it).find(({ id: of }) => of === `model:${id}`), "The trouble")
  expect(found).toMatchObject({ project: id, kind: "model-sign-in", what: "Garden shop: Nobody is signed in to Codex.", fixes: "person" })
})
