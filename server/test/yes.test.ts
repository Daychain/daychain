// What only a person decides, on the ways in that know no proof: protocol 1 and the client contract, with the real api/ behind them. The sign-in of an
// owner is not the owner, because any program of the same account can read it. So such a call does nothing and says where the person can say yes.

import { afterAll, afterEach, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type Name, operation, operationNames } from "../../api/operations"
import { createApi } from "../../api/src/index"
import { place } from "../../factory/src/index"
import { DOOR_HOST } from "../../shell/connect/contract/client-contract"
import { removeTempDirs } from "./helpers"
import { answers, git, type Harness, harness, sayYes, until } from "./service.harness"

const open: Harness[] = []
afterEach(async () => { for (const it of open.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)

type Said = { status: number; body: any }
async function begin(o: Parameters<typeof harness>[0] = {}) {
  const it = harness({ createApi, syncEveryMs: 20, settings: { name: "Garden shop" }, ...o })
  open.push(it)
  await it.service.up
  const { book } = it.service.people, olive = book.firstOwner("Olive").person.id, device = (name: string, person = olive) => book.addDevice(person, { name, surface: "browser", way: "here", login: null }, null)
  const owner = device("Laptop").token, other = device("Laptop of Ben", book.add("Ben", "member").id), door = it.service.settings.now().door!
  const read = async (answer: Response): Promise<Said> => { const text = await answer.text(); return { status: answer.status, body: text ? JSON.parse(text) : null } }
  const headers = (as: string) => ({ authorization: `Bearer ${as}`, "content-type": "application/json" })
  const one = async (method: string, path: string, body: object = {}, as = owner): Promise<Said> => read(await fetch(`${it.service.url}${path}`, { method, headers: headers(as), ...(method === "GET" ? {} : { body: JSON.stringify(body) }) }))
  const two = async (method: string, path: string, body: object = {}, as = owner): Promise<Said> => read(await fetch(`http://${DOOR_HOST}${path}`, {
    unix: door, method, headers: { ...headers(as), "x-daychain-protocol": "2", "x-daychain-action": Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  } as RequestInit))
  const v1 = async (method: "GET" | "POST", path: string, { body }: { body?: object } = {}): Promise<Said> => read(await fetch(`${it.service.url}/api/v1${path}`, { method, headers: { ...headers(owner), ...(body && { "idempotency-key": crypto.randomUUID() }) }, ...(body && { body: JSON.stringify(body) }) }))
  /** A project with a yes, whose engine runs. */
  async function running(name = "Garden shop"): Promise<string> {
    const { id: job, project: id } = (await v1("POST", "/projects", { body: { name, starter: "web" } })).body
    await until(async () => (await v1("GET", `/jobs/${job}`)).body.state === "done", "The project")
    const { digest } = await it.call("projects.setup", answers(id))
    await it.call("approvals.give", { project: id, seen: digest! })
    await it.up(id)
    return id
  }
  return { it, running, book, olive, other, device, one, two, v1, yes: (said: Said) => sayYes(v1, said.body), alive: (id: string) => it.service.store.tokens().some(token => token.id === id && !token.revoked), count: () => it.service.store.tokens().filter(({ revoked }) => !revoked).length }
}
const WAITS = /^This waits for your yes with a proof that it is you: daychain confirm [A-Z2-9]{4}/

test("a sign-in of an owner alone makes no other sign-in, and with the word it does", async () => {
  const { one, yes, count, it } = await begin(), before = count()
  const token = await one("POST", "/api/tokens", { label: "Night script", role: "owner" }), pair = await one("POST", "/api/pair/start")
  for (const { status, body } of [token, pair]) expect([status, WAITS.test(body.error)]).toEqual([409, true])
  expect(count()).toBe(before)
  expect((await yes(token)).result).toMatchObject({ token: expect.any(String) })
  expect(count()).toBe(before + 1)
  // What the person gets after the yes is the code of an invite. Today's app has one field for a code, and takes this one there.
  const { code } = (await yes(pair)).result
  const claimed = await one("POST", "/api/pair/claim", { code, label: "Phone" })
  expect([claimed.status, claimed.body.info]).toMatchObject([200, { label: "Phone", role: "owner", user: "Olive" }])
  expect((await one("GET", "/api/me", {}, claimed.body.token)).body.user).toMatchObject({ role: "owner", name: "Olive" })
  expect((await one("POST", "/api/pair/claim", { code, label: "Another" })).status).toBe(409)
  expect(it.service.store.auditLog({ limit: 20 }).filter(({ action }) => action === "device.add")).toHaveLength(1)
})

test("what the app carries for a page over the private door may set no way to say yes that the person did not set", async () => {
  const { it, other } = await begin(), door = it.service.settings.now().door!, week = 7 * 86_400_000
  // Ben came in a week ago and has no way yet.
  it.service.store.sql.run("UPDATE token SET created = created - ? WHERE id = ?", week, other.device.id)
  const add = async (page: boolean, more: object = {}): Promise<Said> => {
    const answer = await fetch(`http://${DOOR_HOST}/api/v1/proofs`, { unix: door, method: "POST", headers: { authorization: `Bearer ${other.token}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID(), ...(page && { "daychain-page": "1" }) }, body: JSON.stringify({ kind: "word", name: "Word", answer: "nine green bicycles stand", ...more }) } as RequestInit)
    return { status: answer.status, body: await answer.json() }
  }
  expect(await add(true)).toMatchObject({ status: 409, body: { code: "not-now" } })
  // The app itself does it there as soon as it is opened.
  expect(await add(false)).toMatchObject({ status: 200, body: { kind: "word", counts: null } })
  expect(await add(true, { lost: true })).toMatchObject({ status: 403, body: { code: "only-here" } })
})

test("the refusal names the request that waits, so that the app opens its window and nobody has to read a code", async () => {
  const { one, two, v1, other } = await begin()
  for (const said of [await one("POST", "/api/tokens", { label: "Night script", role: "owner" }), await two("DELETE", `/api/devices/${other.device.id}`)]) {
    expect(said.body.ask).toEqual({ id: expect.stringMatching(/^ask_/), code: /daychain confirm ([A-Z2-9]{4})/.exec(said.body.error)![1] })
    const ask = (await v1("GET", `/asks/${said.body.ask.id}`)).body
    expect(ask).toMatchObject({ state: "open", code: said.body.ask.code, by: { kind: "person", name: "Olive" } })
    // The text that the window of the app shows, and the page for a passkey on this computer.
    expect(new Bun.CryptoHasher("sha256").update(ask.text).digest("base64url")).toBe(ask.seen)
    expect(ask.ways[1]).toMatch(/^http:\/\/localhost:\d+\/confirm\/[A-Z2-9]{4}$/)
  }
  expect((await one("POST", "/api/tokens", { label: "", role: "owner" })).body.ask).toBeUndefined()
})

test("only over the private socket does the app become the first way to say yes with an older sign-in", async () => {
  let ahead = 0
  const { it, book, olive } = await begin({ now: () => Date.now() + ahead }), { token } = book.addDevice(olive, { name: "Desktop app", surface: "desktop", way: "here", login: null }, null)
  ahead = 3 * 86_400_000
  const key = Buffer.from(await crypto.subtle.exportKey("raw", (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])).publicKey)).toString("base64url")
  const init = (): object => ({ method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ kind: "app", name: "MacBook", answer: key }) })
  expect((await fetch(`${it.service.url}/api/v1/proofs`, init())).status).toBe(409)
  const near = await fetch(`http://${DOOR_HOST}/api/v1/proofs`, { unix: it.service.settings.now().door!, ...init() } as RequestInit)
  expect([near.status, await near.json()]).toMatchObject([200, { kind: "app", name: "MacBook" }])
})

test("it signs nobody else out, invites nobody and lets nobody in, and its own sign-in it may end", async () => {
  const { one, two, yes, other, alive, device, book } = await begin(), old = device("Phone")
  for (const said of [await one("DELETE", `/api/tokens/${other.device.id}`), await two("DELETE", `/api/devices/${other.device.id}`), await two("POST", "/api/invites", { for: { person: "Mel", role: "owner" } }), await two("POST", "/api/invites", { for: "my-device" })]) {
    expect(said.body).toMatchObject({ error: expect.stringMatching(WAITS) })
    // The client contract has no word for it, so protocol 2 says "wrong". The sentence is what helps.
    expect([undefined, "wrong"]).toContain(said.body.code)
  }
  expect([alive(other.device.id), book.invites()]).toEqual([true, []])
  await yes(await two("DELETE", `/api/devices/${other.device.id}`))
  expect(alive(other.device.id)).toBe(false)
  expect((await one("DELETE", `/api/tokens/${old.device.id}`, {}, old.token)).status).toBe(200)
  expect((await one("GET", "/api/me", {}, old.token)).status).toBe(401)
})

test("what an owner decides in the Inbox waits for the owner, and a question of direction does not", async () => {
  const { it, one, two, yes, running } = await begin(), id = await running(), answered = () => it.said(id).flatMap(({ action }) => (action?.action.kind === "question.answer" ? [action] : []))
  const waiting = () => until(async () => (await one("GET", `/api/workstreams/${id}/attention?open=1`)).body[0], "The question")
  it.does(id, "asks promise")
  const item = await waiting(), seen = (await two("GET", `/api/workstreams/${id}/attention?open=1`)).body[0].seen
  const first = await one("POST", `/api/attention/${item.id}/resolve`, { option: "2" }), second = await two("POST", `/api/attention/${encodeURIComponent(item.id)}/resolve`, { option: "2", seen })
  for (const { body } of [first, second]) expect(body.error).toMatch(WAITS)
  // Both are one request, and nothing is written down as an answer.
  expect(second.body.error).toBe(first.body.error)
  expect([answered(), it.service.store.attentionItem(item.id)!.resolved]).toEqual([[], null])
  await yes(first)
  expect(answered()).toMatchObject([{ actor: "person:olive", action: { question: "Q7", option: "drop" } }])

  const other = await running("Blog"), said = () => it.said(other).flatMap(({ action }) => (action?.action.kind === "question.answer" ? [action] : []))
  it.does(other, "asks direction")
  const easy = await until(async () => (await one("GET", `/api/workstreams/${other}/attention?open=1`)).body[0], "The other question")
  expect((await one("POST", `/api/attention/${easy.id}/resolve`, { option: "1" })).status).toBe(200)
  await until(() => said().length, "The answer at the engine")
  expect(said()).toMatchObject([{ action: { question: "Q7", option: "keep" } }])
})

test("work that a person stopped goes on only after a yes with a proof", async () => {
  const { it, two, yes, running } = await begin(), id = await running(), resumed = () => it.said(id).flatMap(({ action }) => (action?.action.kind === "resume" ? [action] : []))
  it.does(id, "held")
  await until(async () => (await two("GET", `/api/workstreams/${id}`)).body.workstream?.holds.includes("person"), "The hold")
  const said = await two("POST", `/api/workstreams/${id}/continue`, { lifts: ["person"] })
  expect([WAITS.test(said.body.error), resumed()]).toEqual([true, []])
  await yes(said)
  expect(resumed()).toMatchObject([{ action: { lifts: ["person"] } }])
})

test("who may only look at a project writes in none of its conversations, whatever their role is elsewhere", async () => {
  const { it, book, running, one } = await begin(), blog = await running("Blog"), shop = await running("Shop"), mel = book.add("Mel", "member").id
  const token = book.addDevice(mel, { name: "Phone", surface: "browser", way: "here", login: null }, null).token
  const as = async (method: string, path: string, body?: object) => { const said = await fetch(`${it.service.url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }) }, ...(body && { body: JSON.stringify(body) }) }); return { status: said.status, body: (await said.json()) as any } }
  book.setProjectRole(mel, blog, "viewer")
  const [here, there] = [(await one("POST", "/api/chat/sessions", { workstream: blog })).body.id, (await one("POST", "/api/chat/sessions", { workstream: shop })).body.id]
  expect((await as("GET", `/chats/${here}`)).status).toBe(200)
  for (const [path, body] of [["messages", { text: "Build me a house." }], ["stop", {}], ["branch", { message: "none" }], ["queue", { messages: [] }]] as const) {
    const said = await as("POST", `/chats/${here}/${path}`, body)
    expect([path, said.status, said.body.error?.code ?? said.body.code]).toEqual([path, 403, "role"])
  }
  // In the other project they are a member, and the answer is another one than that they may not.
  expect((await as("POST", `/chats/${there}/stop`, {})).status).not.toBe(403)
})

test("programs that follow the events hear of what is wrong with the factory, and when it is over", async () => {
  const { it, v1 } = await begin(), stream = new AbortController(), heard: string[] = [], owner = it.service.people.book.addDevice("olive", { name: "Listener", surface: "browser", way: "here", login: null }, null).token
  const answer = await fetch(`${it.service.url}/api/v1/events`, { headers: { authorization: `Bearer ${owner}`, accept: "text/event-stream" }, signal: stream.signal })
  void (async () => { try { for await (const part of answer.body!) heard.push(new TextDecoder().decode(part)) } catch {} })()
  it.service.troubles.put({ id: "disk", kind: "disk", project: null, what: "The disk is nearly full.", next: "Work goes on.", fix: null, fixes: "person" })
  await until(() => heard.join("").includes("The disk is nearly full."), "The word of it")
  it.service.troubles.clear("disk")
  await until(() => heard.join("").includes("trouble.ended"), "The end of it")
  expect(heard.join("").match(/trouble\.(began|ended)/g)!.length).toBeGreaterThan(1)
  expect((await v1("GET", "/trouble")).body.items).toEqual([])
  stream.abort()
})

test("a program that was given one project finds nothing of another one, whatever it asks for", async () => {
  const { it, running, v1, yes } = await begin(), shop = await running(), bakery = await running("Bakery"), source = join(it.root, "bakery-parts")
  mkdirSync(join(source, "skills/bakery-prices"), { recursive: true })
  writeFileSync(join(source, "skills/bakery-prices/SKILL.md"), "---\nname: bakery-prices\ndescription: When it is about bread.\n---\nRound to five cents.\n")
  git(source, "init", "--quiet", "--initial-branch=main"); git(source, "add", "--all"); git(source, "commit", "--quiet", "-m", "Begin")
  await place(it.service.projects.where(bakery)!, "github.com:bakery/parts", source)
  await it.call("imports.add", { project: bakery, source: "bakery/parts@main skills/bakery-prices" })
  await it.call("providers.add", { project: bakery, name: "bakery-models", speaks: "openai", url: "https://models.bakery.example/v1", secret: "BAKERY_KEY" })
  await it.call("settings.set", { project: bakery, key: "workerDefaults.model", value: { type: "pi", model: "bakery-large", "x-daychain": { provider: "bakery-models" } } }).catch(() => null)
  await it.call("inlets.create", { project: bakery, name: "Bakery monitor" })
  await it.call("approvals.give", { project: bakery, seen: (await it.call("approvals.get", { project: bakery })).digest! })
  const { body: asked } = await v1("POST", "/programs", { body: { kind: "script", name: "Shop helper", grant: { role: "owner", may: ["run"], projects: [shop], limits: { usdPerDay: 5, usdPerGoal: 5, goalsPerDay: 5, callsPerMinute: 600, hours: null }, ends: Date.now() + 86_400_000 } } }), { token } = (await yes({ status: 409, body: { error: `daychain confirm ${asked.code}` } })).result
  expect(token).toEqual(expect.any(String))
  const ask = async (name: Name, input: Record<string, string>, as: string): Promise<{ status: number; text: string }> => {
    const { http } = operation(name), rest = new URLSearchParams(Object.entries(input).filter(([key]) => !http!.path.includes(`{${key}}`)))
    const answer = await fetch(`${it.service.url}/api/v1${http!.path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(input[key]!))}?${rest}`, { headers: { authorization: `Bearer ${as}` } })
    return { status: answer.status, text: await answer.text() }
  }
  // Everything that can be asked without naming a thing first, once for its project and once for whatever there is.
  const all = operationNames.filter(name => { const { http, effect, gives, in: wants } = operation(name); return http?.method === "GET" && effect === "reads" && gives === "data" && (wants.required ?? []).every(field => field === "project") }), told: string[] = []
  let answered = 0
  for (const name of all) for (const input of [{ project: shop }, {}] as Record<string, string>[]) {
    if (!operation(name).in.properties?.["project"] ? "project" in input : !("project" in input) && operation(name).in.required?.includes("project")) continue
    const { status, text } = await ask(name, input, token)
    if (status === 200) answered++
    if (/bakery/i.test(text)) told.push(`${name} ${JSON.stringify(input)}: ${/.{0,60}bakery.{0,60}/i.exec(text)![0]}`)
  }
  expect(told).toEqual([])
  expect(answered).toBeGreaterThan(30)
  // Asked for by its name it is not there either, and a name that holds for all of them is nothing for it.
  const post = async (path: string, body: object) => (await (await fetch(`${it.service.url}/api/v1${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify(body) })).json()) as any
  expect(await post("/providers/bakery-models/test", {})).toMatchObject({ code: "not-found" })
  expect(await post("/models/name", { project: shop, name: "strong", pick: { program: "claude-code", provider: null, model: "opus", effort: "" } })).toMatchObject({ code: "not-allowed", detail: expect.stringContaining("models.name is about every project of the factory") })
}, 60_000)

test("without api/ nobody can check that a person is there, so nothing of it is done", async () => {
  const { one, count } = await begin({ createApi: () => { throw new Error("not today") } }), before = count()
  const said = await one("POST", "/api/tokens", { label: "Night script", role: "viewer" })
  expect([said.status, said.body.error]).toEqual([409, "Nothing was done: this factory cannot check at the moment that it is you. Try again in a moment."])
  expect(count()).toBe(before)
})
