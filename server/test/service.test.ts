// The service as a whole: its settings, two of it on one folder, its private sockets, coming to rest, and what it gives to api/.

import { afterAll, afterEach, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import type { ApiOptions, Caller } from "../../api/contract"
import { createApi } from "../../api/src/index"
import { scriptedProvider } from "../../engine/src/harness/scripted"
import { systemClock } from "../../engine/src/tools/clock"
import { DOOR_HOST, HEADERS, PROTOCOL } from "../../shell/connect/contract/client-contract"
import { createToken } from "../src/auth"
import { loadConfig } from "../src/config"
import { ListenError, RunsAlready, startService } from "../src/service"
import { removeTempDirs } from "./helpers"
import { answers, git, type Harness, harness, person, product, program, refused, running, sayYes, until } from "./service.harness"

const all: Harness[] = []
const begin = (...o: Parameters<typeof harness>): Harness => { const it = harness(...o); all.push(it); return it }
afterEach(async () => { for (const it of all.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)

test("only one service works with a folder, also without a port, and one that comes too late changes nothing", async () => {
  const it = begin({ port: null }), options = { config: loadConfig({ DAYCHAIN_HOME: it.home }), bind: "127.0.0.1", appDir: it.home, version: "1", vault: false, env: it.env }
  expect(it.service.url).toBe("")
  expect(() => startService({ ...options, port: null })).toThrow(RunsAlready)
  expect(() => startService({ ...options, port: null })).toThrow(`runs already with ${it.home}`)
  const key = join(it.home, "service.key"), other = begin(), port = Number(new URL(other.service.url).port), before = readFileSync(key, "utf8")
  expect(() => startService({ ...options, port })).toThrow(ListenError)
  expect(readFileSync(key, "utf8")).toBe(before)
  await it.service.stop()
  const next = startService({ ...options, port: null })
  await next.stop()
})

test("what was written is in the files themselves as soon as it begins to end, for whoever copies the folder by hand", async () => {
  const it = begin({ port: null }), aside = join(it.home, "aside")
  createToken(it.service.store, { label: "A device", role: "owner", user: "Anna" }, Date.now())
  it.service.log.add("info", "service", "A line that has to be there.")
  // Whoever started it may not wait until the engines have put their work away, and end it before the files are closed.
  const ended = it.service.stop()
  mkdirSync(aside)
  for (const name of ["control.db", "service.db"]) copyFileSync(join(it.home, name), join(aside, name))
  const read = (name: string, sql: string): unknown => { const db = new Database(join(aside, name), { readwrite: true }); try { return db.query(sql).get() } finally { db.close() } }
  expect(read("control.db", "SELECT count(*) AS n FROM token WHERE label = 'A device'")).toEqual({ n: 1 })
  expect(read("service.db", "SELECT count(*) AS n FROM line WHERE line = 'A line that has to be there.'")).toEqual({ n: 1 })
  await ended
})

test("the private socket answers the app, and the settings say where it is", async () => {
  const it = begin({ port: null })
  await it.service.up
  const door = it.service.settings.now().door!
  expect([door, statSync(door).mode & 0o777]).toEqual([join(it.home, "door.sock"), 0o600])
  const health = await fetch(`http://${DOOR_HOST}/api/health`, { unix: door })
  expect(await health.json()).toMatchObject({ ok: true })
  expect((await fetch(`http://${DOOR_HOST}/api/v1/here`, { unix: door }).then(answer => answer.json()))).toEqual({ here: true })
  expect(it.service.settings.change({ door: null })).toEqual({ now: [], afterRestart: ["door"] })
  await it.service.stop()
  expect([existsSync(door), it.api.closed]).toEqual([false, 1])
})

test("settings change while it runs, an engine follows when no step runs, and mistakes are said", async () => {
  const it = begin(), id = await running(it), pid = it.service.engines.view(id)!.pid
  expect(await it.call("factory.settings", {})).toMatchObject({ zone: "UTC", address: null })
  expect(await it.call("factory.change_settings", { address: "https://factory.example.com", zone: "Asia/Tokyo" })).toEqual({ now: ["zone", "address"], afterRestart: [] })
  const from = (host: string) => fetch(`${it.service.url}/api/health`, { headers: { host } }).then(({ status }) => status)
  expect([await from("factory.example.com"), await from("other.example.com")]).toEqual([200, 403])
  await until(() => it.service.engines.view(id)?.is === "up" && it.service.engines.view(id)!.pid !== pid)
  expect(it.said(id).findLast(line => line.start).start.join(" ")).toContain("--zone Asia/Tokyo")
  expect((await refused(it.call("factory.change_settings", { zone: "Nowhere" }))).message).toStartWith('"zone" must be a time zone')
  expect(await it.call("factory.change_settings", { port: 4455 })).toEqual({ now: [], afterRestart: ["port"] })
  expect(JSON.parse(readFileSync(join(it.home, "config.json"), "utf8"))).toEqual({ address: "https://factory.example.com", zone: "Asia/Tokyo", port: 4455 })
  // Where it listens and by which names, so that nobody has to open config.json for it.
  expect(await it.call("factory.change_settings", { bind: "0.0.0.0", hosts: ["Laptop.example.net"], localSignIn: false })).toEqual({ now: ["hosts", "localSignIn"], afterRestart: ["bind"] })
  expect(await it.call("factory.settings", {})).toMatchObject({ bind: "0.0.0.0", hosts: ["laptop.example.net"], localSignIn: false })
  expect((await refused(it.call("factory.change_settings", { hosts: ["laptop.example.net:80"] }))).code).toBe("wrong")
})

test("an engine that stops is one line in the list, with its beginning and its end", async () => {
  const it = begin(), id = await running(it)
  it.does(id, "wrong")
  process.kill(it.service.engines.view(id)!.pid!, "SIGKILL")
  const trouble = await until(async () => (await it.call("trouble.list", {})).items.find(({ what }) => what.includes("name a model")))
  expect(trouble).toMatchObject({ id: "engine:garden-shop", fixes: "person" })
  await until(async () => (await it.get("/api/workstreams"))[0].state === "stopped")
  expect((await it.get("/api/workstreams"))[0].reason).toContain("name a model that is not here")
  it.does(id, "")
  expect((await refused(it.call("factory.restart", { part: "engine other" }))).message).toBe('There is no part "engine other" that can be started again. There are: engine garden-shop.')
  expect(await it.done(await it.call("factory.restart", { part: "engine garden-shop" }))).toEqual({ part: "engine garden-shop" })
  // Also as the doctor writes it.
  await it.done(await it.call("factory.restart", { part: 'Engine of "garden-shop"' }))
  expect((await it.call("trouble.list", {})).items).toEqual([])
  const { text } = await it.call("factory.report", {})
  expect(text).toContain("garden-shop: set, engine up")
  expect((await it.call("logs.read", { level: "warning", limit: 200 })).items.every(({ level }) => level !== "info")).toBe(true)
})

test("no key reaches the store, the log, the report or the environment of an engine", async () => {
  const key = "made-up-value-for-a-test-0003", it = begin({ env: { ACME_MODELS: `${key}-x`, OPENAI_API_KEY: key } }), id = await running(it)
  it.service.log.add("info", "service", `It said ${key}`)
  const { text } = await it.call("factory.report", {})
  expect(text).toContain("It said [hidden]")
  expect(JSON.stringify(it.said(id))).not.toContain(key)
  await it.service.stop()
  expect(Bun.spawnSync(["grep", "-rlF", key, it.home]).stdout.toString()).toBe("")
})

test("it ends by itself when no step runs any more, and the next one takes everything up", async () => {
  let ended = 0
  const it = begin({ quietEnd: () => void ended++ }), id = await running(it)
  it.does(id, "work")
  await until(() => it.service.work.working() === 1)
  it.service.work.restartWhenQuiet()
  it.service.work.restartWhenQuiet()
  await until(() => readdirSync(join(it.home, "holds")).includes("service-restart"))
  await Bun.sleep(80)
  expect(ended).toBe(0)
  it.does(id, "")
  await until(() => ended === 1)
  await it.again()
  await it.up(id)
  expect(readdirSync(join(it.home, "holds"))).toEqual([])
  expect(it.service.work.holds()).toEqual([])
})

test("the answer of a person reaches the engine with the option it was given for", async () => {
  const it = begin(), id = await running(it)
  it.does(id, "asks")
  const item = await until(async () => (await it.get(`/api/workstreams/${id}`)).attention?.[0])
  expect(item).toMatchObject({ class: "data_policy", id: `${id}:q:Q7:r15vvn:1000` })
  expect(item.options.map(({ label }: { label: string }) => label)).toEqual(["Keep them", "Delete them"])
  const answer = it.service.work.answer!, stored = it.service.store.attentionItem(item.id)!
  expect(await answer(stored, { option: "1", text: "They are needed." }, "person:anna")).toEqual({ ok: true, note: "Noted.", answered: "continued" })
  expect(it.said(id).find(line => line.action)).toMatchObject({ action: { actor: "person:anna", action: { kind: "question.answer", question: "Q7", option: "keep", text: "They are needed." } } })
  // It arrived, and the word about it was lost: it is not given a second time.
  it.does(id, "")
  expect(await answer(stored, { option: "1", text: "" }, "person:anna")).toMatchObject({ ok: true, answered: "received" })
  expect(it.said(id).filter(line => line.action)).toHaveLength(1)
  // While its engine is away it stays on its way.
  it.does(id, "wrong")
  process.kill(it.service.engines.view(id)!.pid!, "SIGKILL")
  await until(() => it.service.engines.view(id)?.is === "stuck")
  expect(await answer(stored, { option: "1", text: "" }, "person:anna")).toMatchObject({ ok: false, answered: "saved" })
})

test("api/ gets every project through a port, and the list has those that were put away", async () => {
  const it = begin(), id = await running(it), given = it.api.given!, second = await it.done(await it.call("projects.create", { name: "Blog" }))
  await until(() => given.projects().length === 2)
  expect(given.projects().map(port => [port.id, port.kind])).toEqual([[id, "engine"], [second.project, "store"]])
  expect(given.projects()[0]).toBe(given.projects()[0]!)
  const items = async (archived: boolean) => (await it.call("projects.list", { archived })).items.map(({ id, state }) => [id, state])
  await until(async () => (await items(false)).length === 2)
  expect(await items(false)).toEqual([[id, "new"], ["blog", "new"]])
  expect((await it.call("projects.list", {})).items[0]!.can).toContain("projects.readiness")
  await it.call("projects.archive", { project: "blog" })
  await until(() => given.projects().length === 1)
  expect([await items(false), await items(true)]).toEqual([[[id, "new"]], [[id, "new"], ["blog", "stopped"]]])
  expect(given.addresses).toEqual([])
  it.service.settings.change({ address: "https://factory.example.com" })
  expect(given.addresses).toEqual(["https://factory.example.com"])
  expect(given.service.factory!.folder).toBe(join(it.home, "projects", id, ".daychain"))
  expect(given.people.all().length).toBeGreaterThanOrEqual(0)
  // The secrets of webhooks lie in a file of their own, and are in no line of the log.
  given.secrets.set("wh_1", "made-up-value-for-a-test-0004")
  expect([given.secrets.get("wh_1"), given.secrets.get("toString"), statSync(join(it.home, "api.secrets.json")).mode & 0o777]).toEqual(["made-up-value-for-a-test-0004", null, 0o600])
  it.service.log.add("info", "service", "made-up-value-for-a-test-0004")
  expect((await it.call("logs.read", { limit: 1 })).items[0]!.line).toBe("[hidden]")
  given.secrets.remove("wh_1")
  expect(given.secrets.get("wh_1")).toBeNull()
})

test("api/ gets the chat with the Orchestrator, and a proposal counts as it was seen", async () => {
  // The real calls, because a yes on a card goes through them. What they were given is kept for call() of the harness.
  let given!: ApiOptions
  const script = scriptedProvider(async actor => { actor.say("Two agents work.") }, systemClock())
  const it = begin({ settings: { demo: true }, models: { picks: [{ harness: "scripted", model: "made-up", effort: "" }], harnesses: [script] }, createApi: options => { given = options; return createApi(options) } })
  it.api.given = given
  await until(async () => (await it.get("/api/workstreams")).length)
  // Somebody who really has a sign-in here, because a yes counts with the role that they have now.
  const { info } = createToken(it.service.store, { label: "Anna's computer", role: "owner", user: "Anna" }, Date.now()), id = it.service.store.sql.one<{ person: string }>("SELECT person FROM token WHERE id=?", info.id)!.person
  const anna = { ...person("owner", id), signIn: info.id } as Caller
  const chat = await it.call("chats.create", { project: "demo" }, { by: program })
  expect(chat).toMatchObject({ project: "demo", shared: true })
  expect((await refused(it.call("chats.create", { project: "demo", shared: false }, { by: program }))).code).toBe("wrong")
  expect((await refused(it.call("chats.create", { project: "none" }))).code).toBe("not-found")
  const { asked, reply } = await it.call("chats.send", { chat: chat.id, text: "What happens now?" })
  expect([asked.from.kind, reply.from.id]).toEqual(["person", "orchestrator"])
  await until(async () => (await it.call("chats.get", { chat: chat.id })).items.at(-1)!.state !== "streaming")
  expect((await it.call("chats.list", { project: "demo" })).items.map(({ id }) => id)).toEqual([chat.id])
  expect(await it.call("chats.stop", { chat: chat.id })).toEqual({ ok: true })
  expect((await refused(it.call("chats.send", { chat: chat.id, text: " " }))).code).toBe("wrong")

  it.service.store.addProposal(reply.id, { id: "p_1", kind: "pause", title: "Pause the project", detail: "It costs too much.", text: "", state: "open", note: "" }, { kind: "pause" })
  const [proposal] = (await it.call("proposals.list", {})).items
  expect(proposal).toMatchObject({ id: "p_1", kind: "work.pause", state: "open", askedBy: { kind: "person" } })
  expect((await refused(it.call("proposals.confirm", { proposal: "p_1", seen: "something else" }))).code).toBe("changed")
  expect(await it.call("proposals.confirm", { proposal: "p_1", seen: proposal!.seen }, { by: anna })).toMatchObject({ state: "confirmed" })
  expect((await refused(it.call("proposals.dismiss", { proposal: "p_1", seen: proposal!.seen }))).code).toBe("settled")
  expect((await it.call("proposals.list", {})).items).toEqual([])

  // Somebody whom nobody knows here reads nothing at all.
  for (const [id, role] of [["mel", "member"], ["anna", "owner"]] as const) it.service.store.sql.run("INSERT OR IGNORE INTO person(id, name, role, added) VALUES(?,?,?,1)", id, id, role)
  // One that nobody else reads is not there for anybody else: neither in the list nor by its id, and not for a program that works for the same person.
  const alone = await it.call("chats.create", { project: "demo", shared: false }), mel = person("member", "mel")
  expect(alone.shared).toBe(false)
  expect((await it.call("chats.list", {}, { by: mel })).items.map(({ id }) => id)).toEqual([chat.id])
  expect((await it.call("chats.list", {}, { by: program })).items.map(({ id }) => id)).toEqual([chat.id])
  for (const by of [mel, program]) expect((await refused(it.call("chats.get", { chat: alone.id }, { by }))).code).toBe("not-found")
  expect((await refused(it.call("chats.export", { chat: alone.id }, { by: mel }))).code).toBe("not-found")
  expect(await it.call("chats.change", { chat: alone.id, title: "Only mine" })).toMatchObject({ title: "Only mine", shared: false })
  const copy = await it.call("chats.branch", { chat: chat.id, message: reply.id }, { by: mel })
  expect((await it.call("chats.get", { chat: copy.id })).items.map(({ body }) => body)).toEqual(["What happens now?", "Two agents work."])
  expect((await it.call("chats.export", { chat: copy.id })).text).toContain("Two agents work.")
  expect(await it.call("chats.remove", { chat: alone.id })).toEqual({ ok: true })
  expect((await refused(it.call("chats.get", { chat: alone.id }))).code).toBe("not-found")
})

test("when the calls for programs cannot be opened, the rest works and it is said", async () => {
  const it = begin({ createApi: () => { throw new Error("Broken on purpose.") } })
  expect((await it.call("trouble.list", {})).items).toMatchObject([{ id: "api", fixes: "person" }])
  expect(await it.get("/api/workstreams")).toEqual([])
})

test("the app sends a folder over the private socket and gets a project that waits for its answers", async () => {
  const it = begin({ port: null, createApi: undefined }), mine = product(join(it.root, "mine")), bundle = join(it.root, "mine.bundle"), id = "b".repeat(20)
  await it.service.up
  git(mine, "bundle", "create", "--quiet", bundle, "--all")
  it.service.people.signInHere(join(it.root, "token"), "on")
  const door = it.service.settings.now().door!, token = readFileSync(join(it.root, "token"), "utf8").trim()
  const ask = async (method: string, path: string, body?: string | Blob, type = "application/json") => {
    const answer = await fetch(`http://${DOOR_HOST}${path}`, { unix: door, method, body, headers: { authorization: `Bearer ${token}`, "content-type": type, [HEADERS.protocol]: String(PROTOCOL), [HEADERS.action]: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"), [HEADERS.surface]: "desktop" } })
    return { status: answer.status, body: await answer.json() as any }
  }
  expect((await ask("PUT", `/api/uploads/${id}`, Bun.file(bundle), "application/octet-stream")).status).toBe(200)
  const made = await ask("POST", "/api/projects", JSON.stringify({ name: "Garden shop", from: "folder", upload: id }))
  expect(made).toMatchObject({ status: 200, body: { project: "garden-shop", hasFactory: false, about: "Sells plants to people with small gardens." } })
  expect((await ask("GET", "/api/projects")).body.map(({ project }: { project: string }) => project)).toEqual(["garden-shop"])
  const { project: _, ...said } = answers("garden-shop"), waits = await ask("POST", "/api/projects/garden-shop/setup", JSON.stringify(said))
  expect(waits.status).toBe(200)
  expect((await ask("GET", "/api/projects")).body).toEqual([])
  const yes = await ask("POST", "/api/approval", JSON.stringify({ digest: waits.body.digest }))
  await sayYes(async (method, path, o) => {
    const answer = await fetch(`http://${DOOR_HOST}/api/v1${path}`, { unix: door, method, headers: { authorization: `Bearer ${token}`, ...(o?.body && { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }) }, ...(o?.body && { body: JSON.stringify(o.body) }) } as RequestInit)
    return { status: answer.status, body: await answer.json() }
  }, yes.body)
  await it.up("garden-shop")
})

test("with the real api/, a person and an agent's calls reach the projects, their engines and the long work", async () => {
  const it = begin({ createApi: undefined }), token = join(it.root, "token")
  await it.service.up
  it.service.people.signInHere(token, "on")
  const ask = async (method: string, path: string, body?: object) => {
    const answer = await fetch(`${it.service.url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${readFileSync(token, "utf8").trim()}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: answer.status, body: await answer.json() as any }
  }
  const made = await ask("POST", "/projects", { name: "Garden shop" })
  expect([made.status, made.body]).toMatchObject([expect.any(Number), { operation: "projects.create", project: "garden-shop" }])
  const job = await until(async () => { const { body } = await ask("GET", `/jobs/${made.body.id}`); return body.ended ? body : null })
  expect(job).toMatchObject({ state: "done", result: { project: "garden-shop", hasFactory: false } })
  // The reason of a refusal is the service's sentence, and not a fault of Daychain.
  mkdirSync(join(it.root, "nothing"))
  const none = await ask("POST", "/projects", { name: "None", from: "repository", repository: join(it.root, "nothing") }), ended = await until(async () => { const { body } = await ask("GET", `/jobs/${none.body.id}`); return body.ended ? body : null })
  expect(ended).toMatchObject({ state: "failed", error: { code: "refused" } })
  expect(ended.error.detail).toContain("There is no repository at")
  const { digest } = await it.call("projects.setup", answers("garden-shop"))
  await it.call("approvals.give", { project: "garden-shop", seen: digest! })
  await it.up("garden-shop")
  const listed = (await ask("GET", "/projects")).body.items
  expect(listed).toMatchObject([{ id: "garden-shop", name: "Garden shop" }])
  for (const name of ["goals.create", "projects.readiness", "work.pause"]) expect(listed[0].can).toContain(name)
  expect((await ask("GET", "/trouble")).body.items).toEqual([])
  expect((await ask("GET", "/logs?find=was%20added")).body.items).toHaveLength(1)
  expect((await ask("GET", "/nothing/here")).status).toBe(404)
})
