// The two private sockets, the factory's key, and what an administrator asks of the running service.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { createHmac, createPublicKey, verify } from "node:crypto"
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type Identity, identityText } from "../../shell/connect/contract/client-contract"
import { answerIdentity, factoryKey, movedMark } from "../src/doors/identity"
import { openSocket } from "../src/doors/sockets"
import { startProof } from "../src/proof"
import { action, factory, type Factory, shortFolder } from "./door.harness"

let f: Factory
beforeAll(async () => { f = await factory({ admin: true }) })
afterAll(() => f.stop())

const nonce = () => crypto.getRandomValues(Buffer.alloc(32)).toString("base64url")
/** What the app does with the answer before it sends anything secret. */
const proven = (asked: string, said: Identity): boolean =>
  verify(null, Buffer.from(identityText(asked, said)), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: said.key }, format: "jwk" }), Buffer.from(said.signature, "base64url"))

test("the door and the administrator's socket have the rights that fit them", () => {
  const mode = (path: string) => (statSync(path).mode & 0o777).toString(8)
  expect(lstatSync(f.settings.door!).isSocket()).toBe(true)
  // On a server the group of the factory may reach the door. Nobody but its user reaches the other one.
  expect([mode(f.settings.door!), mode(f.settings.admin!)]).toEqual(["660", "600"])
  expect(mode(join(f.home, "factory.key"))).toBe("600")
})

test("a factory proves who it is with a fresh value each time", async () => {
  const asked = nonce(), said = await f.door("POST", "/api/identity", { body: { nonce: asked }, protocol: null })
  expect(said.status).toBe(200)
  expect(said.body).toMatchObject({ key: f.identity.key, protocol: { from: 2, to: 2 }, tls: null, moved: false })
  expect(proven(asked, said.body)).toBe(true)
  expect(proven(nonce(), said.body)).toBe(false)
  expect(proven(asked, { ...said.body, moved: true })).toBe(false)
  for (const wrong of ["", "short", 7, undefined]) expect((await f.door("POST", "/api/identity", { body: { nonce: wrong } })).body.code).toBe("wrong")
  // The same over the port, for a factory that is reached through a proxy.
  expect(proven(asked, (await f.port("POST", "/api/identity", { body: { nonce: asked }, protocol: null })).body)).toBe(true)
})

test("the key stays, a copy that was moved says so, and a key that others can read is refused", () => {
  const home = shortFolder()
  try {
    const first = factoryKey(home), file = join(home, "factory.key")
    expect(factoryKey(home).key).toBe(first.key)
    mkdirSync(join(home, "holds"))
    writeFileSync(movedMark(home), "")
    const asked = nonce(), said = answerIdentity(first, asked, existsSync(movedMark(home)))
    expect([said.moved, proven(asked, said)]).toEqual([true, true])
    chmodSync(file, 0o644)
    expect(() => factoryKey(home)).toThrow("only this user can read")
    chmodSync(file, 0o600)
    writeFileSync(file, "not a key")
    expect(() => factoryKey(home)).toThrow("is not a key")
    expect(readFileSync(file, "utf8")).toBe("not a key")
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test("the door proves that it is the service of its folder, as the app asks before it sends its sign-in", async () => {
  f.options.prove = startProof(f.home)
  const asked = nonce(), { body } = await f.door("GET", `/api/health?nonce=${asked}`, { protocol: null })
  const key = readFileSync(join(f.home, "service.key"), "utf8").trim()
  // Read by shell/src-tauri/src/health.rs, which takes nothing less.
  expect(body).toEqual({ ok: true, protocol: 2, proof: createHmac("sha256", key).update(asked).digest("hex") })
  expect((await f.door("GET", "/api/health?nonce=short", { protocol: null })).body).toEqual({ ok: true })
})

test("the door answers only to its name and only in a protocol it speaks", async () => {
  expect((await f.door("GET", "/api/health", { protocol: null })).body).toEqual({ ok: true })
  const elsewhere = await f.door("GET", "/api/me", { as: "olive", headers: { host: "evil.example" } })
  expect([elsewhere.status, elsewhere.body.code]).toEqual([403, "role"])
  for (const protocol of [null, "3", "two"]) expect((await f.door("GET", "/api/me", { as: "olive", protocol })).body.code).toBe("protocol")
  // The pages of the app come this way too, and say that they speak the first one. Who they are counts as on the port.
  expect((await f.door("GET", "/api/me", { as: "olive", protocol: "1" })).body).toMatchObject({ user: { name: "Olive" }, protocol: 1 })
  expect((await f.door("GET", "/api/workstreams", { protocol: "1" })).status).toBe(401)
  expect((await f.door("GET", "/api/me")).body.code).toBe("signed-out")
  expect((await f.door("GET", "/api/nothing", { as: "olive" })).body).toEqual({ error: "There is no such route.", code: "not-found" })
  // The files of the browser version are on the port only.
  expect((await f.door("GET", "/", { as: "olive" })).status).toBe(404)
  // The port still speaks the first protocol to those who say nothing, and refuses one that nobody knows.
  expect((await f.port("GET", "/api/me", { as: "olive", protocol: null })).body).toMatchObject({ user: { name: "Olive" }, protocol: 1 })
  expect((await f.port("GET", "/api/me", { as: "olive", protocol: "7" })).body.code).toBe("protocol")
  expect((await f.port("GET", "/api/me", { as: "olive" })).body.person).toMatchObject({ id: "olive", role: "owner" })
})

test("a change without a number of its own, or from another site, does nothing", async () => {
  const before = f.store.auditLog({ limit: 500 }).length
  for (const number of [null, "short", `${action()}x`]) expect((await f.door("POST", "/api/invites", { as: "olive", body: { for: "my-device" }, action: number })).body.code).toBe("wrong")
  expect((await f.door("POST", "/api/invites", { as: "olive", body: { for: "my-device" }, headers: { origin: "https://evil.example" } })).status).toBe(403)
  expect((await f.port("POST", "/api/invites", { as: "olive", body: { for: "my-device" }, headers: { "content-type": "text/plain" } })).status).toBe(415)
  expect(f.book.invites()).toEqual([])
  expect(f.store.auditLog({ limit: 500 }).length).toBe(before)
})

test("an administrator sees the state, makes the first owner once, and gets codes", async () => {
  const state = await f.admin("GET", "/admin/state")
  expect(state.body).toEqual({ key: f.identity.key, name: "Garden shop factory", version: "9.9.9", run: f.run, ready: true, working: 2, waiting: 0, holds: [], trouble: null, owners: [{ id: "olive", name: "Olive" }] })
  expect((await f.admin("POST", "/admin/first-owner", { name: "Otto" })).body).toEqual({ id: "olive", name: "Olive" })

  const more = await f.admin("POST", "/admin/invites", { for: { device: "mel" } })
  expect(more.body).toEqual({ code: expect.stringMatching(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/), ends: f.clock.at + 15 * 60_000, person: "Mel" })
  expect(f.store.auditLog({ limit: 1 })[0]).toMatchObject({ actor: "the server", via: "system", action: "invite.create", detail: "a further device of Mel, made on the server" })
  const [invite, first, last] = more.body.code.split("-"), joined = await f.door("POST", "/api/join", { body: { invite, secret: first + last, device: { name: "New Mac", surface: "desktop", way: "ssh", login: "mel" } } })
  expect(joined.body).toMatchObject({ state: "in", me: { person: { id: "mel", role: "member" }, device: { name: "New Mac" } } })
  expect((await f.admin("POST", "/admin/invites", { for: { person: "Ola", role: "owner" } })).body.person).toBe("Ola")

  expect((await f.admin("POST", "/admin/invites", { for: { device: "nobody" } })).body.code).toBe("not-found")
  for (const wrong of [{}, { for: "mel" }, { for: { person: "Ola", role: "king" } }]) expect((await f.admin("POST", "/admin/invites", wrong)).body.code).toBe("wrong")
  expect((await f.admin("GET", "/admin/state", undefined, "evil.example")).status).toBe(403)
  expect((await f.admin("GET", "/admin/other")).status).toBe(404)
  // These calls are on no other line, and no call of the app is on this one.
  expect((await f.door("GET", "/admin/state", { as: "olive" })).status).toBe(404)
  expect((await f.port("GET", "/admin/state", { as: "olive" })).body).not.toHaveProperty("key")
  expect((await f.admin("GET", "/api/me")).status).toBe(404)
})

test("a restart waits for the work, and what is wrong stands in the state without a command", async () => {
  f.troubles.put({ id: "disk", kind: "disk", project: null, what: "The disk is nearly full.", next: "Nothing new starts.", fix: "sudo rm something", fixes: "person" })
  writeFileSync(join(f.folder("holds"), "restored"), "")
  const { body } = await f.admin("POST", "/admin/restart")
  expect(body).toMatchObject({ run: f.run, holds: ["restored"], trouble: { kind: "disk", fixes: "operator" } })
  expect(JSON.stringify(body)).not.toContain("sudo")
  expect(f.did.at(-1)).toEqual(["", "restart", ""])
  f.troubles.clear("disk")
  rmSync(join(f.home, "holds", "restored"))
})

test("a socket that was left behind is replaced, one that answers is left alone, and closing takes only its own", async () => {
  const home = shortFolder(), path = join(home, "door.sock"), says = (word: string) => async () => new Response(word)
  const ask = async () => (await fetch("http://localhost/", { unix: path } as RequestInit)).text()
  try {
    // What a service leaves that was killed: the file, and nobody behind it.
    const dead = Bun.spawnSync([process.execPath, "-e", `Bun.serve({ unix: ${JSON.stringify(path)}, fetch: () => new Response("dead") }); process.kill(process.pid, "SIGKILL")`])
    expect([dead.exitCode === 0, existsSync(path)]).toEqual([false, true])
    const first = await openSocket(path, 0o600, says("first"))
    expect(await ask()).toBe("first")
    await expect(openSocket(path, 0o600, says("second"))).rejects.toThrow("Another service answers")
    expect(await ask()).toBe("first")
    rmSync(path)
    const second = await openSocket(path, 0o600, says("second"))
    await first.close()
    expect(await ask()).toBe("second")
    await second.close()
    expect(existsSync(path)).toBe(false)

    writeFileSync(path, "something of the person")
    await expect(openSocket(path, 0o600, says("x"))).rejects.toThrow("is no socket")
    expect(readFileSync(path, "utf8")).toBe("something of the person")
    chmodSync(home, 0o777)
    rmSync(path)
    await expect(openSocket(path, 0o600, says("x"))).rejects.toThrow("Others can write")
    await expect(openSocket(join(home, "x".repeat(120)), 0o600, says("x"))).rejects.toThrow("too long")
  } finally { rmSync(home, { recursive: true, force: true }) }
})
