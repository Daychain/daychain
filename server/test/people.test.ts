// People, their roles, who decides about what, the ways in, and everything that ends when somebody goes.

import { Database } from "bun:sqlite"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { chmodSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Caller } from "../../api/contract"
import { type HumanClass, readCode, readInvite } from "../../shell/connect/contract/client-contract"
import { createToken } from "../src/auth"
import { openPeople } from "../src/people"
import { HUMAN, isHuman, mayAnswer, needs } from "../src/people/roles"
import { idFrom } from "../src/people/schema"
import { openStore } from "../src/store"
import { factory, type Factory, follow, question, shortFolder, T0 } from "./door.harness"

let f: Factory
beforeAll(async () => { f = await factory() })
afterAll(() => f.stop())

const HOUR = 3_600_000
const said = async (work: Promise<unknown> | (() => unknown)): Promise<string> => { try { await (typeof work === "function" ? work() : work); return "done" } catch (error) { return (error as { code?: string }).code ?? String(error) } }
const join_ = (code: string, name = "A device", way = "https") => { const { invite, secret } = readCode(code)!; return f.door("POST", "/api/join", { body: { invite, secret, device: { name, surface: "desktop", way, login: null } } }) }

test("an id comes from the name, fits a record, and is never given to somebody else", () => {
  const used = new Set<string>(), id = (name: string) => { const made = idFrom(name, id => used.has(id)); used.add(made); return made }
  expect([id("Anna de Vries"), id("anna de vries"), id("Zoë"), id("山田"), id("李"), id("Orchestrator"), id("system"), id("../..")]).toEqual(["anna-de-vries", "anna-de-vries-2", "zoe", "person-1", "person-2", "orchestrator-1", "system-1", "person-3"])
  expect(id("x".repeat(200))).toHaveLength(40)
})

test("who may answer is the engine's rule, the role, and whom an owner named", () => {
  const nobody = { kind: [], item: null, right: false }, who = (role: "viewer" | "member" | "owner", id: string = role) => ({ id, role }), item = (kind: string, more = {}) => ({ class: kind as HumanClass, body: "", ...more })
  for (const kind of HUMAN) {
    expect([kind, mayAnswer(who("owner"), item(kind), nobody), mayAnswer(who("member"), item(kind), nobody), mayAnswer(who("viewer"), item(kind), nobody)]).toEqual([kind, true, kind === "direction", false])
    // Named by an owner, a member may. A viewer never, and an owner still may.
    const named = { kind: ["ben", "vic"], item: null, right: false }
    expect([mayAnswer(who("member", "ben"), item(kind), named), mayAnswer(who("viewer", "vic"), item(kind), named), mayAnswer(who("member", "mel"), item(kind), named), mayAnswer(who("owner"), item(kind), named)]).toEqual([true, false, false, true])
  }
  // What agents settle and what nobody can decide is nobody's to answer, whatever the role.
  for (const kind of ["engineering", "scope", "operations", "dependency"] as const) expect([isHuman(kind), mayAnswer(who("owner"), item(kind), nobody)]).toEqual([false, false])
  // A question that fitted no rule may be about money or law.
  const unplaced = item("direction", { body: "Shall we?\n\nThis question did not fit a known kind, so it is shown to you to be safe." })
  expect([needs(unplaced), mayAnswer(who("member"), unplaced, nobody), mayAnswer(who("member", "ben"), unplaced, { kind: ["ben"], item: null, right: false })]).toEqual(["owner", false, false])
  // One question given to somebody: that is a right only when an owner gave it.
  expect([true, false].map(right => mayAnswer(who("member", "ben"), item("promise"), { kind: [], item: "ben", right }))).toEqual([true, false])
  // Whoever makes a question can ask for more and never for less.
  expect([needs(item("direction", { needs: "owner" })), needs(item("legal", { needs: "viewer" }))]).toEqual(["owner", "owner"])
})

test("an invite works once, and the sentence says what the person may do", async () => {
  const made = (await f.call("invites.create", { person: "Ben", role: "member" }, "olive"))
  expect(made.once).toEqual(["code", "link"])
  expect(made.data).toMatchObject({ invite: { for: "Ben, as a member: can give work, talk with the factory and answer questions of direction", form: "code", ends: T0 + 15 * 60_000, state: "open", by: { id: "olive", through: "app" } }, link: null })
  expect(readCode(made.data.code)).not.toBeNull()
  const { invite, secret } = readCode(made.data.code)!
  expect((await f.door("POST", "/api/join/look", { body: { invite, secret } })).body).toEqual({ factoryName: "Garden shop factory", person: "Ben", role: "member", by: "Olive", ends: T0 + 15 * 60_000 })
  const joined = (await join_(made.data.code, "Ben's Mac")).body
  expect(joined).toMatchObject({ state: "in", me: { person: { id: "ben", name: "Ben", role: "member" }, device: { name: "Ben's Mac" } } })
  expect((await join_(made.data.code)).body.code).toBe("settled")
  expect((await f.door("GET", "/api/me", { as: joined.token })).body.person.id).toBe("ben")
  // Neither the code nor the sign-in is kept anywhere.
  const all = JSON.stringify(["invite", "token", "audit", "action"].map(table => f.store.sql.all(`SELECT * FROM ${table}`)))
  for (const kept of [secret, made.data.code, joined.token]) expect(all.includes(kept)).toBe(false)
  expect(f.store.auditLog({ limit: 3 }).find(entry => entry.target === joined.me.device.id)).toMatchObject({ actor: "Ben", person: "ben", action: "device.add", detail: `"Ben's Mac", invited by Olive` })
})

test("a code ends after its time, and after five wrong tries, without touching another one", async () => {
  const make = async () => (await f.call("invites.create", { person: "Cas" }, "olive")).data as { code: string; invite: { id: string } }
  const old = await make()
  f.clock.at += 15 * 60_000
  expect((await join_(old.code)).body.code).toBe("settled")
  expect(f.book.getInvite(old.invite.id)!.state).toBe("ended")
  f.clock.at = T0

  const one = await make(), other = await make(), id = one.invite.id
  for (let n = 0; n < 4; n++) expect((await join_(`${id}AAAAAAA${n + 2}`)).body.code).toBe("wrong")
  // Looking counts as well: otherwise somebody could guess there for ever.
  expect((await f.door("POST", "/api/join/look", { body: { invite: id, secret: "AAAAAAAA" } })).body.code).toBe("settled")
  expect([f.book.getInvite(id)!.state, f.book.getInvite(id)!.wrong]).toEqual(["ended", 5])
  expect((await join_(one.code)).body.code).toBe("settled")
  expect((await join_(other.code)).body.state).toBe("in")
  expect(f.store.auditLog({ limit: 20 }).filter(entry => entry.action === "invite.wrong" && entry.target === id && entry.ok === false)).toHaveLength(6)
  for (const nonsense of [{}, { invite: 7, secret: [] }, { invite: "ZZZZ", secret: "AAAAAAAA" }]) expect((await f.door("POST", "/api/join", { body: { ...nonsense, device: { name: "x" } } })).body.code).toBe("settled")
})

test("only an owner lets others in, everybody a device of their own, and a program nobody", async () => {
  expect(await said(f.call("invites.create", { person: "Dirk" }, "mel"))).toBe("role")
  expect((await f.door("POST", "/api/invites", { as: "mel", body: { for: { person: "Dirk", role: "owner" } } })).body.code).toBe("role")
  const { code } = (await f.door("POST", "/api/invites", { as: "vic", body: { for: "my-device" } })).body
  expect((await join_(code)).body.me.person).toMatchObject({ id: "vic", role: "viewer" })
  const program: Caller = { kind: "program", person: { id: "olive", name: "Olive", role: "owner" }, program: { id: "agent", name: "Agent", grant: {} as never }, signIn: "x", surface: "agent", says: null }
  expect(await said(f.call("invites.create", {}, program))).toBe("person-only")
  for (const body of [{ for: { person: "", role: "member" } }, { for: { person: "A\u202eB", role: "member" } }, { for: { person: "Dirk", role: "boss" } }, { for: { person: "System", role: "member" } }, {}]) expect((await f.door("POST", "/api/invites", { as: "olive", body })).body.code).toBe("wrong")
  // An invite that was made by somebody who is no owner any more lets nobody in.
  const otto = f.person("Otto", "owner"), theirs = (await f.door("POST", "/api/invites", { as: otto.token, body: { for: { person: "Dirk", role: "member" } } })).body.code
  f.book.setRole(otto.id, "member", null)
  expect((await join_(theirs)).body.code).toBe("settled")
})

test("a link needs an address, lasts as long as was said, and lets an owner in only after an owner's yes", async () => {
  f.settings.address = "https://factory.example.com"
  try {
    const made = (await f.door("POST", "/api/invites", { as: "olive", body: { for: { person: "Eva", role: "owner" }, hours: 48 } })).body, link = readInvite(made.link)!
    expect(link).toMatchObject({ host: "factory.example.com", port: 443, factory: f.identity.key, invite: made.invite.id })
    expect([made.invite.form, made.invite.ends]).toEqual(["link", T0 + 48 * HOUR])
    const come = () => f.door("POST", "/api/join", { body: { invite: link.invite, secret: link.secret, device: { name: "Eva's Mac", surface: "desktop", way: "https", login: null } } })
    expect((await come()).body).toEqual({ state: "waits-for-owner", ends: T0 + 48 * HOUR })
    expect(f.book.get("eva")).toBeNull()
    expect((await f.door("GET", `/api/invites/${link.invite}/waits`, { as: "olive" })).body).toEqual({ name: "Eva's Mac", surface: "desktop", way: "https" })
    expect((await f.door("POST", `/api/invites/${link.invite}/approve`, { as: "mel" })).body.code).toBe("role")
    expect((await f.door("POST", `/api/invites/${link.invite}/approve`, { as: "olive" })).body.state).toBe("open")
    expect((await come()).body).toMatchObject({ state: "in", me: { person: { id: "eva", role: "owner" } } })

    // As an operation: the whole link or its secret alone, and a device of one's own always gets a code.
    const ada = (await f.call("invites.create", { person: "Ada", role: "viewer" }, "olive")).data, nobody: Caller = { kind: "nobody", here: false, surface: "app" }
    expect(ada.invite.ends).toBe(T0 + 24 * HOUR)
    expect((await f.call("invites.accept", { code: readInvite(ada.link)!.secret, name: "Ada's phone" }, nobody)).data.device).toMatchObject({ person: "ada", surface: "desktop" })
    expect((await f.call("invites.create", {}, "olive")).data).toMatchObject({ link: null })

    // The three calls around it, for whoever has no app: look before using it, see who waits, say yes.
    const noah = (await f.call("invites.create", { person: "Noah", role: "owner" }, "olive")).data, waits = { invite: noah.invite.id }
    expect(await f.call("invites.look", { code: noah.link }, nobody)).toEqual({ factory: "Garden shop factory", for: expect.stringContaining("Noah, as an owner: can do everything"), by: "Olive", ends: T0 + 24 * HOUR })
    expect(await said(f.call("invites.look", { code: "AAAA-BBBB" }, nobody))).toBe("wrong")
    expect(await said(f.call("invites.waiting", waits, "olive"))).toBe("not-found")
    expect(await said(f.call("invites.accept", { code: noah.link, name: "Noah's Mac" }, nobody))).toBe("not-now")
    expect(await f.call("invites.waiting", waits, "olive")).toMatchObject({ device: "Noah's Mac", invite: { state: "waits-for-owner" } })
    expect(await said(f.call("invites.approve", waits, "mel"))).toBe("role")
    expect(await f.call("invites.approve", waits, "olive")).toMatchObject({ state: "open" })
    expect((await f.call("invites.accept", { code: noah.link, name: "Noah's Mac" }, nobody)).data.device).toMatchObject({ person: "noah" })
    for (const hours of [0, 169, 1.5]) expect((await f.door("POST", "/api/invites", { as: "olive", body: { for: { person: "Eva", role: "member" }, hours } })).body.code).toBe("wrong")
  } finally { f.settings.address = null }
})

test("taking an invite back closes it at once, and only its maker or an owner can", async () => {
  const { invite, code } = (await f.door("POST", "/api/invites", { as: "mel", body: { for: "my-device" } })).body
  expect((await f.door("DELETE", `/api/invites/${invite.id}`, { as: "vic" })).body.code).toBe("role")
  expect(await said(f.call("invites.withdraw", { invite: invite.id }, "vic"))).toBe("role")
  expect((await f.call("invites.list", {}, "mel")).items.map(({ id }: any) => id)).toEqual([invite.id])
  expect((await f.call("invites.withdraw", { invite: invite.id }, "mel")).state).toBe("withdrawn")
  expect((await join_(code)).body.code).toBe("settled")
})

test("there is always an owner: the last one stays until there is another", async () => {
  const g = await factory()
  try {
    expect(await said(g.call("people.change_role", { person: "olive", role: "member" }, "olive"))).toBe("not-now")
    expect(await said(g.call("people.remove", { person: "olive" }, "olive"))).toBe("not-now")
    expect((await g.own["people.remove"]!.would!({ person: "olive" }, {} as never)).possible).toBe(false)
    expect(await said(g.call("people.change_role", { person: "mel", role: "owner" }, "mel"))).toBe("role")
    // Handing over: first the other one, then oneself. The device of each does at once what the person may.
    expect(await g.call("people.change_role", { person: "mel", role: "owner" }, "olive")).toMatchObject({ id: "mel", role: "owner" })
    expect((await g.door("GET", "/api/audit", { as: "mel" })).status).toBe(200)
    expect(await g.call("people.change_role", { person: "olive", role: "viewer" }, "olive")).toMatchObject({ role: "viewer" })
    expect((await g.door("GET", "/api/audit", { as: "olive" })).body.code).toBe("role")
    expect(g.people.owners()).toEqual([{ id: "mel", name: "Mel" }])
    expect(await said(g.call("people.remove", { person: "mel" }, "mel"))).toBe("not-now")
  } finally { await g.stop() }
})

test("whoever is removed is out within a second, on every device and in every open screen, and the open questions go on", async () => {
  const ben = f.person("Bea", "member"), second = f.book.addDevice(ben.id, { name: "Bea's phone", surface: "browser", way: "https", login: null }, null), invite = (await f.door("POST", "/api/invites", { as: ben.token, body: { for: "my-device" } })).body.code
  f.book.assign("promise", [ben.id])
  f.store.upsertAttention(question("shop:q:Q8:aa:8", { class: "promise" }))
  f.book.giveTurn("shop", "Q8", ben.id, "olive")
  const waits = async () => (await f.door("GET", "/api/workstreams/shop/attention?open=1", { as: "olive" })).body.find(({ id }: any) => id === "shop:q:Q8:aa:8").waitsOn
  // The question is given by the name the engine has for it, and shown under the longer one of the Inbox.
  expect(await waits()).toBe("Bea")
  const ended: unknown[] = [], stream = await follow(f, ben.token), other = await follow(f, second.token, "?scope=summary")
  f.people.onEnded(one => ended.push(one))
  await stream.until("summary"); await other.until("summary")
  f.people.endPrograms = () => 2
  const began = performance.now(), left = await f.call("people.remove", { person: ben.id }, "olive")
  expect(left).toMatchObject({ person: { id: "bea", removed: T0, here: false }, devices: 2, programs: 2 })
  expect([(await stream.next()).why, (await other.next()).why, await stream.next(), await other.next()]).toEqual(["signed-out", "signed-out", null, null])
  expect(performance.now() - began).toBeLessThan(1000)
  expect(ended).toEqual([{ devices: expect.arrayContaining([ben.device, second.device.id]), person: "bea" }])
  for (const token of [ben.token, second.token]) expect((await f.door("GET", "/api/me", { as: token })).body.code).toBe("signed-out")
  expect((await join_(invite)).body.code).toBe("settled")
  expect(await waits()).toBe("an owner")
  // The record keeps the name, and the next Bea is somebody else.
  expect((await f.door("GET", "/api/people", { as: "vic" })).body.find(({ id }: any) => id === "bea").removed).toBe(T0)
  expect((await f.call("people.list", {}, "vic")).items.map(({ id }: any) => id)).not.toContain("bea")
  expect((await f.call("people.list", { removed: true }, "vic")).items.map(({ id }: any) => id)).toContain("bea")
  expect(f.book.add("Bea", "viewer").id).toBe("bea-2")
  f.people.endPrograms = null
})

test("what somebody decided about can be handed to somebody else when they go", async () => {
  const cas = f.person("Carl", "member"), dea = f.person("Dea", "member")
  await f.call("people.assign", { about: "legal", people: [cas.id] }, "olive")
  f.book.giveTurn("shop", "Q8", cas.id, "olive")
  expect(await said(f.call("people.remove", { person: cas.id, to: "vic" }, "olive"))).toBe("not-now")
  await f.call("people.remove", { person: cas.id, to: dea.id }, "olive")
  expect([f.book.deciders("legal"), f.book.turn("shop", "Q8")!.person]).toEqual([[dea.id], dea.id])
  expect((await f.door("GET", "/api/me", { as: dea.token })).body.decides).toEqual(["legal", "direction"])
  // Only somebody who may work, only from an owner, and nobody means any owner again.
  expect(await said(f.call("people.assign", { about: "legal", people: ["vic"] }, "olive"))).toBe("not-now")
  expect(await said(f.call("people.assign", { about: "legal", people: [dea.id] }, "mel"))).toBe("role")
  await f.call("people.assign", { about: "legal", people: [] }, "olive")
  expect((await f.door("GET", "/api/me", { as: dea.token })).body.decides).toEqual(["direction"])
})

test("a role in one project counts there alone", async () => {
  f.store.upsertAttention(question("books:q:Q1:aa:1", { workstream: "books" }))
  const resolve = async (id: string, as: string) => { const seen = (await f.door("GET", `/api/workstreams/${id.split(":")[0]}/attention`, { as })).body.find((item: any) => item.id === id).seen; return (await f.door("POST", `/api/attention/${encodeURIComponent(id)}/resolve`, { as, body: { seen, option: "1" } })).body }
  expect((await resolve("books:q:Q1:aa:1", "vic")).code).toBe("role")
  expect(await f.call("people.change_role", { person: "vic", role: "member", project: "books" }, "olive")).toMatchObject({ role: "member" })
  expect(f.book.get("vic")!.role).toBe("viewer")
  f.store.upsertAttention(question("shop:q:Q6:aa:1"))
  expect((await resolve("shop:q:Q6:aa:1", "vic")).code).toBe("role")
  expect((await resolve("books:q:Q1:aa:1", "vic")).resolvedBy).toBe("Vic")
  expect((await f.door("POST", "/api/workstreams/books/pause", { as: "vic" })).status).toBe(200)
  // Less than in the factory works as well. An owner of the factory is an owner everywhere.
  await f.call("people.change_role", { person: "mel", role: "viewer", project: "books" }, "olive")
  expect((await f.door("POST", "/api/workstreams/books/pause", { as: "mel" })).body.code).toBe("role")
  expect(await said(f.call("people.change_role", { person: "olive", role: "viewer", project: "books" }, "olive"))).toBe("not-now")
  f.book.setProjectRole("mel", "books", null)
  expect((await f.door("POST", "/api/workstreams/books/pause", { as: "mel" })).status).toBe(200)
})

test("a device has a name and an end, and signing one out can take along what it let in", async () => {
  const gus = f.person("Gus", "member"), added = async (from: string, name: string) => (await join_((await f.door("POST", "/api/invites", { as: from, body: { for: "my-device" } })).body.code, name)).body
  const phone = await added(gus.token, "Phone"), tablet = await added(phone.token, "Tablet"), open = (await f.door("POST", "/api/invites", { as: tablet.token, body: { for: "my-device" } })).body
  const mine = (await f.door("GET", "/api/devices", { as: gus.token })).body
  expect(mine.map(({ name, invitedBy, ends }: any) => [name, invitedBy, ends]).sort()).toEqual([["Laptop of Gus", null, T0 + 90 * 24 * HOUR], ["Phone", gus.device, T0 + 90 * 24 * HOUR], ["Tablet", phone.me.device.id, T0 + 90 * 24 * HOUR]])
  expect((await f.door("DELETE", `/api/devices/${gus.device}`, { as: "mel", body: {} })).body.code).toBe("role")
  expect(await said(f.call("devices.sign_out", { device: gus.device }, "mel"))).toBe("role")
  expect((await f.call("devices.list", {}, "mel")).items.every(({ person }: any) => person === "mel")).toBe(true)
  expect(await said(f.call("devices.list", { person: gus.id }, "mel"))).toBe("role")
  const out = (await f.door("DELETE", `/api/devices/${phone.me.device.id}`, { as: "olive", body: { alsoWhatItAdded: true } })).body
  expect(out).toEqual({ devices: expect.arrayContaining([phone.me.device.id, tablet.me.device.id]), invites: [open.invite.id], streamsEnded: 0 })
  expect((await f.door("GET", "/api/me", { as: gus.token })).status).toBe(200)
  // Asking a person's yes for a device of one's own would only be in the way.
  const at = { caller: { kind: "person", person: { id: gus.id, name: "Gus", role: "member" }, signIn: gus.device, surface: "app" } } as never, decides = f.own["devices.sign_out"]!.decides!
  expect([await decides({ device: gus.device }, at), await decides({ device: f.mel.device }, at)]).toEqual([null, "Somebody loses the way in."])

  // Ninety days after its last use a sign-in ends by itself.
  f.clock.at = T0 + 89 * 24 * HOUR
  expect((await f.door("GET", "/api/me", { as: gus.token })).status).toBe(200)
  f.clock.at += 90 * 24 * HOUR + 1
  expect((await f.door("GET", "/api/me", { as: gus.token })).body.code).toBe("signed-out")
  f.clock.at = T0
})

test("the sign-ins of the first protocol still work, and as operations", async () => {
  const made = (await f.call("tokens.create", { label: "Script", role: "viewer", person: "Robot" }, "olive")).data
  expect(f.people.byToken(made.token)).toEqual({ person: { id: "robot", name: "Robot", role: "viewer" }, signIn: made.id, surface: "browser" })
  expect(f.people.byToken("nonsense")).toBeNull()
  expect((await f.call("tokens.list", { limit: 200 }, "olive")).items.find(({ id }: any) => id === made.id)).toMatchObject({ label: "Script", person: "Robot", role: "viewer", revoked: false })
  expect(await f.call("tokens.revoke", { token: made.id }, "olive")).toEqual({ ok: true })
  expect(f.people.byToken(made.token)).toBeNull()
  for (const [name, input] of [["tokens.list", {}], ["tokens.create", { label: "x", role: "viewer" }], ["tokens.revoke", { token: made.id }]] as const) expect(await said(f.call(name, input, "mel"))).toBe("role")
  expect(await said(f.call("tokens.create", { label: "x", role: "viewer", person: "orchestrator" }, "olive"))).toBe("wrong")
  const { body: { code } } = await f.port("POST", "/api/pair/start", { as: "olive", protocol: null, body: {} }), nobody: Caller = { kind: "nobody", here: true, surface: "command" }
  expect((await f.call("invites.accept", { code, name: "Old phone" }, nobody)).data.device.name).toBe("Old phone")
  expect(await said(f.call("invites.accept", { code, name: "Other phone" }, nobody))).toBe("wrong")
})

test("the app beside the service gets a sign-in that only this user can read, and a new one when it was lost", () => {
  const home = shortFolder(), file = join(home, "desktop.token"), store = openStore(join(home, "control.db")), people = openPeople({ store, now: () => T0 }), read = () => readFileSync(file, "utf8").trim()
  try {
    expect(people.signInHere(file, "on")).toBe("new")
    const first = read()
    expect([statSync(file).mode & 0o777, people.byToken(first)!.person.role, people.byToken(first)!.surface]).toEqual([0o600, "owner", "app"])
    expect([people.signInHere(file, "on"), read()]).toEqual(["kept", first])
    chmodSync(file, 0o644)
    expect(people.signInHere(file, "on")).toBe("replaced")
    expect([read() === first, people.byToken(first), people.owners().length]).toEqual([false, null, 1])
    writeFileSync(file, "something else")
    expect(people.signInHere(file, "on")).toBe("replaced")
    const last = read()
    expect([people.signInHere(file, "off"), existsSync(file), people.byToken(last)]).toEqual(["none", false, null])
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test("a record from before gets its people: one for each name, with the highest role of the keys that still work", () => {
  const home = shortFolder(), path = join(home, "control.db")
  try {
    // The record as the last version wrote it: no person, no invite, version 2.
    const old = openStore(path)
    createToken(old, { label: "Laptop", role: "owner", user: "Anna" }, T0)
    old.close()
    const db = new Database(path)
    db.exec("PRAGMA foreign_keys=OFF")
    const added = db.query("SELECT name FROM pragma_table_info('token')").all().map(row => (row as { name: string }).name).filter(name => ["person", "surface", "way", "login", "invite", "invited_by", "signed_out"].includes(name))
    for (const table of ["person", "project_role", "decides", "turn", "invite", "action", "looked", "aside", "notice", "notice_choice", "mute", "share", "outside"]) db.exec(`DROP TABLE ${table}`)
    db.exec("DROP INDEX audit_action")
    for (const column of added) db.exec(`ALTER TABLE token DROP COLUMN ${column}`)
    for (const [table, columns] of [["audit", ["person", "program", "acts_for", "ask", "request", "ok"]], ["attention", ["needs", "answered", "reply", "card"]], ["chat_session", ["person", "private", "model", "mark", "spoke"]], ["chat_message", ["person", "may"]], ["pairing", ["person", "device"]]] as const) for (const column of columns) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
    db.exec("DELETE FROM token")
    const add = db.query("INSERT INTO token(id, label, role, user, hash, created, used, revoked) VALUES(?,?,?,?,?,?,?,?)")
    add.run("t1", "Laptop", "member", "Anna", "h1", 1, 5, 0); add.run("t2", "Desk", "owner", "anna", "h2", 2, null, 0); add.run("t3", "Phone", "owner", "Bob", "h3", 3, 9, 1); add.run("t4", "Desktop app", "owner", "Anna", "h4", 4, null, 0); add.run("t5", "Tablet", "viewer", "Çiğdem", "h5", 5, null, 0)
    db.exec("INSERT INTO kv(key, value) VALUES('token:desktop', 't4')")
    db.exec("DELETE FROM migration WHERE version>2")
    db.close()

    const store = openStore(path), { book } = openPeople({ store, now: () => T0 })
    expect(book.people(true)).toEqual([{ id: "anna", name: "Anna", role: "owner", added: 1, removed: null }, { id: "bob", name: "Bob", role: "owner", added: 3, removed: 9 }, { id: "cigdem", name: "Çiğdem", role: "viewer", added: 5, removed: null }])
    // Somebody whose keys were all withdrawn is no owner who could be the last one.
    expect(book.owners().map(({ id }) => id)).toEqual(["anna"])
    // A key that was limited stays so, although its person may do more.
    expect(store.tokens().map(({ id, role, user }) => [id, role, user]).sort()).toEqual([["t1", "member", "Anna"], ["t2", "owner", "Anna"], ["t3", "owner", "Bob"], ["t4", "owner", "Anna"], ["t5", "viewer", "Çiğdem"]])
    expect([book.getDevice("t4")!.surface, book.getDevice("t2")!.surface, book.getDevice("t3")!.signedOut]).toEqual(["desktop", "browser", 9])
    store.close()
    openStore(path).close()
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test("long lists come in parts, and what would happen is said before it is done", async () => {
  const all = (await f.call("people.list", { removed: true, limit: 200 }, "vic")).items.map(({ id }: any) => id), parts: string[] = []
  for (let after: string | undefined; ;) { const part = await f.call("people.list", { removed: true, limit: 3, ...(after && { after }) }, "vic"); parts.push(...part.items.map(({ id }: any) => id)); if (!part.next) break; after = part.next }
  expect(parts).toEqual(all)
  expect(await said(f.call("people.list", { after: "p_x" }, "vic"))).toBe("wrong")
  const would = await f.own["people.change_role"]!.would!({ person: "mel", role: "owner" }, {} as never)
  expect(would).toMatchObject({ possible: true, would: ["Mel becomes an owner and can do everything, also decide about money, law, data and releases, and let others in. Now: member."] })
})
