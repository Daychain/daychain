// People, notices, shares and the record as other programs reach them: the real api/ in front of the real service, over its private door.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { join } from "node:path"
import { createApi } from "../../api/src/index"
import { DOOR_HOST } from "../../shell/connect/contract/client-contract"
import { removeTempDirs } from "./helpers"
import { engineDoor } from "../src/engines/index"
import { answers, git, type Harness, harness, product, running, sayYes, until } from "./service.harness"

let it: Harness, owner = "", door = ""
beforeAll(async () => {
  it = harness({ port: null, createApi, settings: { name: "Garden shop", demo: true } })
  await it.service.up
  door = it.service.settings.now().door!
  owner = it.service.people.book.addDevice(it.service.people.book.firstOwner("Olive").person.id, { name: "Laptop", surface: "desktop", way: "here", login: null }, null).token
})
afterAll(async () => { await it.service.stop(); removeTempDirs() })

type Said = { status: number; body: any; headers: Headers }
async function ask(method: "GET" | "POST", path: string, o: { as?: string; body?: object; headers?: Record<string, string> } = {}): Promise<Said> {
  const answer = await fetch(`http://${DOOR_HOST}/api/v1${path}`, { unix: door, method, headers: { ...(o.as && { authorization: `Bearer ${o.as}` }), ...(method === "POST" && { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }), ...o.headers }, ...(method === "POST" && { body: JSON.stringify(o.body ?? {}) }) } as RequestInit)
  const text = await answer.text()
  return { status: answer.status, body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text, headers: answer.headers }
}

test("another person is let in, given a role and a decision, and signed out again, all by calls", async () => {
  expect((await ask("GET", "/people")).body.code).toBe("signed-out")
  // What gives somebody a right needs the word of a person who is there. So a call alone is a request, and nobody is let in.
  const asked = await ask("POST", "/invites", { as: owner, body: { person: "Mel", role: "member" } })
  expect([asked.status, asked.body.state, asked.body.by.name, it.service.people.book.invites()]).toEqual([202, "open", "Olive", []])
  const { code } = it.service.people.book.makeInvite({ person: "Mel", role: "member" }, { person: "olive", device: it.service.people.byToken(owner)!.signIn }, null)
  const joined = await ask("POST", "/join", { body: { code, name: "Mel's laptop" } }), mel = joined.body.token as string
  expect(joined.body.device).toMatchObject({ name: "Mel's laptop", person: "mel" })
  expect((await ask("GET", "/people", { as: mel })).body.items.map(({ id, role }: any) => [id, role])).toEqual([["olive", "owner"], ["mel", "member"]])

  expect((await ask("POST", "/people/assign", { as: mel, body: { about: "legal", people: ["mel"] } })).body).toMatchObject({ code: "role" })
  expect((await ask("POST", "/people/assign", { as: owner, body: { about: "legal", people: ["mel"] } })).status).toBe(202)
  expect(it.service.people.book.deciders("legal")).toEqual([])

  const list = (await ask("GET", "/devices", { as: mel })).body.items
  expect(list.map(({ name }: any) => name)).toEqual(["Mel's laptop"])
  const live = await fetch(`http://${DOOR_HOST}/api/v1/events`, { unix: door, headers: { authorization: `Bearer ${mel}`, accept: "text/event-stream" } } as RequestInit)
  expect(live.status).toBe(200)
  expect((await ask("POST", `/devices/${list[0].id}/sign-out`, { as: mel })).body.devices).toEqual([list[0].id])
  expect((await ask("GET", "/people", { as: mel })).body.code).toBe("signed-out")
  await live.body!.cancel()
})

test("what is done by a call stands in the record of the service, with who did it and through which way in", async () => {
  await ask("POST", "/notices/settings", { as: owner, body: { quietFrom: "22:00", quietTo: "07:00" } })
  const lines = (await ask("GET", "/records?limit=20", { as: owner })).body.items
  expect(lines.find(({ operation }: any) => operation === "invites.accept")).toMatchObject({ ok: true })
  // A device that came in through this call is a program at a command line, and not the app.
  expect(lines.find(({ operation }: any) => operation === "devices.sign_out")).toMatchObject({ by: { kind: "person", id: "mel", name: "Mel", for: null, through: "command" }, ok: true })
  // Neither a code nor a sign-in stands there.
  expect(JSON.stringify(lines)).not.toMatch(/[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/)
  // The first protocol's list is the same record.
  const old = it.service.store.auditLog({ limit: 50 })
  expect(old.some(({ action, person }) => action === "devices.sign_out" && person === "mel")).toBe(true)
})

test("the other calls of these parts answer in the form that the catalogue promises", async () => {
  for (const path of ["/people", "/invites", "/devices", "/tokens", "/notices", "/notices/settings", "/shares", "/records", "/records/outside"]) {
    const said = await ask("GET", path, { as: owner })
    expect([path, said.status, said.body.code]).toEqual([path, 200, undefined])
  }
  const nonce = Buffer.alloc(32, 7).toString("base64url")
  expect((await ask("GET", `/identity?nonce=${nonce}`)).body).toMatchObject({ key: expect.any(String), moved: false, signature: expect.any(String) })
})

test("an app sends its folder over the door, answers the questions and says yes, and the project works", async () => {
  const folder = product(join(it.root, "shop")), bundle = join(it.root, "shop.bundle"), upload = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")
  git(folder, "bundle", "create", bundle, "--all")
  const door2 = async (method: string, path: string, body?: object | Uint8Array): Promise<Said> => {
    const bytes = body instanceof Uint8Array, answer = await fetch(`http://${DOOR_HOST}${path}`, { unix: door, method, headers: { authorization: `Bearer ${owner}`, "x-daychain-protocol": "2", ...(method === "POST" && { "x-daychain-action": Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"), "content-type": "application/json" }) }, ...(body && { body: bytes ? body : JSON.stringify(body) }) } as RequestInit)
    return { status: answer.status, body: await answer.json(), headers: answer.headers }
  }
  const { size } = Bun.file(bundle)
  expect((await door2("PUT", `/api/uploads/${upload}`, await Bun.file(bundle).bytes())).body).toEqual({ bytes: size })
  const found = await door2("POST", "/api/projects", { name: "Garden shop", from: "folder", upload })
  const id = found.body.project as string
  expect([found.status, typeof id, found.body.hasFactory]).toEqual([200, "string", false])
  expect((await door2("GET", "/api/projects")).body.map(({ project }: any) => project)).toEqual([id])
  const { project: _, ...said } = answers(id), asks = await door2("POST", `/api/projects/${id}/setup`, said)
  expect([asks.status, typeof asks.body.digest, asks.body.asks.length > 0]).toEqual([200, "string", true])
  expect((await door2("GET", "/api/approval")).body.digest).toBe(asks.body.digest)
  expect((await door2("POST", "/api/approval", { digest: "sha256:something-else" })).body.code).toBe("changed")
  // The sign-in alone is no yes: any program that finds it could send this. So the owner answers with the word.
  const waits = await door2("POST", "/api/approval", { digest: asks.body.digest })
  expect([waits.status, it.service.projects.factory(id)?.inForce]).toEqual([409, null])
  await sayYes((method, path, o) => ask(method, path, { as: owner, ...o }), waits.body)
  expect((await door2("GET", "/api/approval")).body).toMatchObject({ digest: null, asks: [] })
  await it.up(id)
  await until(async () => (await door2("GET", "/api/workstreams")).body.some((one: any) => one.id === id && one.state === "running"), "The project in the list")
  // The stand-in of the engine notes what it is told, and holds nothing. So there is nothing that somebody could end.
  expect((await door2("POST", `/api/workstreams/${id}/pause`)).body).toMatchObject({ state: "paused", holds: ["person"] })
  expect(JSON.stringify(it.said(id))).toMatch(/"kind":"pause"/)
  expect((await door2("POST", `/api/workstreams/${id}/continue`, { lifts: ["person"] })).body.code).toBe("changed")
  expect((await door2("GET", "/api/audit?limit=8")).body.map(({ action }: any) => action)).toEqual(expect.arrayContaining(["work.pause", "approvals.give", "projects.setup", "projects.create", "files.send"]))

  // What an owner sets in the app. Less is done at once. More asks for a proof, and says where.
  it.service.settings.change({ demo: false })
  await until(() => it.service.work.projects().length === 1, "The end of the example")
  const set = (value: number | string, key = "budgets.dayUsd") => door2("POST", "/api/choices", { key, value }).then(({ body }) => body)
  expect((await set(5)).error).toBeUndefined()
  expect((await set("ask", "autonomy.merge")).error).toBeUndefined()
  expect(JSON.stringify(it.said(id))).toMatch(/cap\.set.*autonomy\.set/)
  expect((await set(500)).error).toMatch(/^This waits for your yes with a proof that it is you: daychain confirm [A-Z2-9]{4}$/)
})

test("an engine that somebody else runs takes a goal over /api/v1, and without its socket the project is still there", async () => {
  const theirs = harness(), id = await running(theirs), socket = engineDoor(theirs.home, theirs.service.projects.factory(id)!.factory.id!, theirs.service.projects.part(id)!.id)
  const mine = harness({ port: null, createApi, settings: { workstreams: [{ id: "tea-house", name: "Tea house", engine: "engine", socket }] } })
  try {
    await mine.service.up
    const me = mine.service.people.book.addDevice(mine.service.people.book.firstOwner("Olive").person.id, { name: "Laptop", surface: "desktop", way: "here", login: null }, null).token
    const call = async (method: string, path: string, body?: object) => { const answer = await fetch(`http://${DOOR_HOST}/api/v1${path}`, { unix: mine.service.settings.now().door!, method, headers: { authorization: `Bearer ${me}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) } as RequestInit); return { status: answer.status, body: await answer.json() as any } }
    expect((await call("GET", "/projects")).body.items[0]).toMatchObject({ id: "tea-house", can: expect.arrayContaining(["goals.create", "work.pause"]) })
    // The stand-in writes down what it is told and holds nothing. So the goal cannot be read back from it.
    await call("POST", "/projects/tea-house/goals", { title: "A page with the opening hours" })
    expect(theirs.said(id).filter(line => JSON.stringify(line).includes("opening hours"))).toHaveLength(1)
    await theirs.service.stop()
    expect((await call("GET", "/projects")).body.items.map((one: any) => one.id)).toEqual(["tea-house"])
  } finally { await mine.service.stop(); await theirs.service.stop() }
}, 60_000)
