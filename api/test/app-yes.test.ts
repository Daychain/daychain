// The yes from the app: its key, how it is let in the first time and on a second Mac, what its signature counts for, and what happens when it is lost.
// The key is made here in software. What the app does with the real one is in shell/src-tauri/src/proof.rs, and both follow APP_SIGNS.

import { afterEach, expect, test } from "bun:test"
import { APP_SIGNS, HEADERS, LIMITS, PREFIX, type Answer, type Ask, type AskText, type Caller } from "../contract"
import { operation, operationNames, type Name, type Output } from "../operations"
import { ownId } from "../src/proofs"
import { always } from "../src/rights"
import { sha } from "../src/store"
import { mac, type Mac } from "./app-key"
import { GREETER, startStand, type Inner } from "./stand"

type Me = Extract<Caller, { kind: "person" }>
const b64 = (data: Uint8Array | ArrayBuffer): string => Buffer.from(data as never).toString("base64url")
const stands: Inner[] = []
afterEach(async () => { for (const it of stands.splice(0)) await it.stop() })
let time = 0
async function begin(engine = false, rest = false) {
  time = Date.now()
  const s = await startStand({ now: () => time, engine, rest })
  stands.push(s)
  const ben = s.caller("member")
  /** Over the private socket or not, with this sign-in. */
  const send = async (caller: "owner" | "member", name: Name, input: object, door: boolean, page = false): Promise<{ status: number; body: any }> => {
    const it = operation(name), { token } = await s.person(caller), path = it.http!.path.replace(/\{(\w+)\}/g, (_, field: string) => encodeURIComponent((input as Record<string, string>)[field]!)), body = Object.fromEntries(Object.entries(input).filter(([field]) => !it.http!.path.includes(`{${field}}`)))
    const answer = (await s.api.fetch(new Request(`http://localhost${PREFIX}${path}`, { method: it.http!.method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", [HEADERS.key]: crypto.randomUUID(), ...(page ? { [HEADERS.page]: "1" } : {}) }, ...(it.http!.method === "GET" ? {} : { body: JSON.stringify(body) }) }), { from: "", here: true, door, surface: "app", timeout() {} }))!
    return { status: answer.status, body: await answer.json() }
  }
  const call = (caller: Me, name: Name, input: object): Promise<Answer> => s.api.call(caller, name, input, { key: crypto.randomUUID() })
  const got = async <N extends Name>(caller: Me, name: N, input: object): Promise<Output<N>> => { const answer = await call(caller, name, input); if (answer.got !== "data") throw new Error(JSON.stringify(answer)); return answer.data as Output<N> }
  const asked = async (caller: Me, name: Name, input: object): Promise<Ask> => { const answer = await call(caller, name, input); if (answer.got !== "ask") throw new Error(JSON.stringify(answer)); return answer.ask }
  const settle = async (caller: Me, ask: Ask, it: { yes(text: string): Promise<string> }): Promise<Answer> => { const { text, seen, id } = await got(caller, "asks.get", { ask: ask.id }); return await call(caller, "asks.settle", { ask: id, seen, yes: true, proof: { kind: "app", answer: await it.yes(text!) } }) }
  /** Ben has no way yet. */
  const app = async (): Promise<Mac> => { const it = await mac(), { status } = await send("member", "proofs.add", { kind: "app", name: "MacBook of Ben", answer: it.key }, true); if (status !== 200) throw new Error("The app was not let in."); return it }
  /** Anna has a word, so her app needs a yes with it. */
  const annas = async (): Promise<Mac> => { const it = await mac(), { body } = await send("owner", "proofs.add", { kind: "app", name: "MacBook of Anna", answer: it.key }, true); await s.settle(body.code); return it }
  return { s, ben, anna: s.caller("owner"), send, call, got, asked, settle, app, annas }
}
const LIMIT = { project: GREETER, dayUsd: 45 }

test("the app makes itself known over the private socket, also with a sign-in of last month, and nowhere else", async () => {
  const { send, got, ben } = await begin(), it = await mac(), add = { kind: "app", name: "MacBook of Ben", answer: it.key }
  time += 30 * 86_400_000 - 1
  const far = await send("member", "proofs.add", add, false)
  expect([far.status, far.body.detail]).toEqual([409, expect.stringContaining("less than ten minutes old")])
  const near = await send("member", "proofs.add", add, true)
  expect([near.status, near.body]).toMatchObject([200, { kind: "app", name: "MacBook of Ben" }])
  // The app finds itself by its key, and learns which factory and which person that key is for.
  const list = await got(ben, "proofs.list", {})
  expect(list).toMatchObject({ items: [{ id: near.body.id, kind: "app" }], person: ben.person.id, factory: expect.stringMatching(/^f_/) })
  expect(near.body.id).toBe(`pr_${sha(it.key).replace(/[^A-Za-z0-9]/g, "").slice(0, 16).toLowerCase()}`)
  // The same key again is the same way. Another one is not let in just because it is the app.
  expect((await send("member", "proofs.add", add, true)).body.id).toBe(near.body.id)
  expect((await send("member", "proofs.add", { ...add, answer: (await mac()).key }, true)).status).toBe(202)
  expect((await got(ben, "proofs.list", {})).items).toHaveLength(1)
}, 20_000)

test("a page that the app carries over the private socket is no more there than one in a browser", async () => {
  const { send, got, ben, app } = await begin(), it = await mac(), add = { kind: "app", name: "Somebody's key", answer: it.key }, word = { kind: "word", name: "Word", answer: "nine green bicycles stand" }
  time += 11 * 60_000
  // The first way of somebody who has none, from a sign-in that is older than ten minutes.
  for (const first of [add, word]) expect(await send("member", "proofs.add", first, true, true)).toMatchObject({ status: 409, body: { detail: expect.stringContaining("less than ten minutes old") } })
  await app()
  // "All of these are lost", also when it stands inside of another call.
  for (const way of [add, word]) {
    expect(await send("member", "proofs.add", { ...way, lost: true }, true, true)).toMatchObject({ status: 403, body: { code: "only-here" } })
    const inside = await send("member", "calls.run", { calls: [{ call: "proofs.add", input: { ...way, lost: true } }] }, true, true)
    expect(JSON.stringify(inside.body)).toContain("only-here")
  }
  expect((await got(ben, "proofs.list", {})).items.map(one => one.name)).toEqual(["MacBook of Ben"])
}, 20_000)

test("a value of a secret is taken at the private door alone, and never waits for a yes with it", async () => {
  const { s, send } = await begin(false, true), value = "made-up-value-4711", give = { name: "ACME_MODELS", value }
  time += 11 * 60_000
  // Over the port, and from a page also when the app carries it over the socket. Inside of another call it is the same.
  for (const [door, page] of [[false, false], [false, true], [true, true]] as const) {
    expect(await send("owner", "secrets.set", give, door, page)).toMatchObject({ status: 403, body: { code: "only-here" } })
    expect(JSON.stringify((await send("owner", "calls.run", { calls: [{ call: "secrets.set", input: give }] }, door, page)).body)).toContain("only-here")
  }
  expect((await send("member", "secrets.set", give, true)).body.code).toBe("role")
  // A request would keep what was given until somebody says yes to it.
  expect((await send("owner", "secrets.set", give, true)).status).toBe(200)
  expect((await s.as("owner").call("asks.list", {})).items).toEqual([])
  expect(JSON.stringify([s.store.auditLog({ limit: 100 }), (await s.as("owner").call("records.list", {}))])).not.toContain(value)
}, 20_000)

test("a yes that a terminal gives itself counts for that one thing as well", async () => {
  const { s, anna, asked, call, settle, annas } = await begin(true), it = await annas(), there = s.people.book.addDevice(anna.person.id, { name: "Terminal", surface: "command", way: "here", login: null }, null)
  const signedIn = s.people.byToken(there.token)!, terminal: Me = { kind: "person", person: signedIn.person, signIn: signedIn.signIn, surface: "command" }
  expect(await settle(terminal, await asked(terminal, "limits.set", LIMIT), it)).toMatchObject({ got: "data", data: { state: "yes" } })
  expect((await call(terminal, "limits.set", { ...LIMIT, dayUsd: 46 })).got).toBe("ask")
}, 20_000)

test("whoever guesses at one window locks that window, and the person can still answer in another one", async () => {
  const { s, anna, asked, got, call } = await begin(true), there = s.people.byToken(s.people.book.addDevice(anna.person.id, { name: "Terminal", surface: "command", way: "here", login: null }, null).token)!, terminal: Me = { kind: "person", person: there.person, signIn: there.signIn, surface: "command" }
  const ask = await asked(anna, "limits.set", LIMIT), { seen } = await got(anna, "asks.get", { ask: ask.id }), say = (caller: Me, answer: string): Promise<Answer> => call(caller, "asks.settle", { ask: ask.id, seen, yes: true, proof: { kind: "word", answer } })
  for (let n = 1; n <= LIMITS.wrongProofs; n++) expect(await say(anna, `wrong guess number ${n}`)).toMatchObject({ got: "problem", problem: { at: "proof" } })
  expect(await say(anna, s.word)).toMatchObject({ got: "problem", problem: { detail: expect.stringContaining("Too many wrong tries") } })
  expect(await say(terminal, s.word)).toMatchObject({ got: "data", data: { state: "yes" } })
}, 30_000)

test("only a key of a Mac's enclave is taken for one", async () => {
  const { send } = await begin(), old = b64(await crypto.subtle.exportKey("raw", (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as unknown as CryptoKeyPair).publicKey))
  for (const answer of ["nonsense", old, b64(new Uint8Array(65).fill(4))]) expect(await send("member", "proofs.add", { kind: "app", name: "App", answer }, true)).toMatchObject({ status: 400, body: { at: "answer" } })
}, 20_000)

test("its signature counts for exactly the text that the service made", async () => {
  const { anna, asked, got, call, annas } = await begin(true), it = await annas()
  const ask = await asked(anna, "limits.set", LIMIT), { text, seen } = await got(anna, "asks.get", { ask: ask.code }), said = JSON.parse(text!) as AskText
  expect(sha(text!)).toBe(seen)
  expect(said).toMatchObject({ v: 2, name: "Test factory", code: ask.code, operation: "limits.set", does: ask.does, person: anna.person.id, by: { name: "Anna" }, always: null, ends: ask.ends })
  const yes = (answer: string): Promise<Answer> => call(anna, "asks.settle", { ask: ask.id, seen, yes: true, proof: { kind: "app", answer } })
  const other = JSON.stringify({ ...said, does: ["Something harmless."] })
  // A text that a page changed, a signature without its purpose, somebody else's key, and no signature at all.
  for (const answer of [await it.yes(other), await it.bare(seen), await (await mac()).yes(text!), "nonsense"]) expect(await yes(answer)).toMatchObject({ got: "problem", problem: { code: "wrong", at: "proof" } })
  expect(await yes(await it.yes(text!))).toMatchObject({ got: "data", data: { state: "yes", carried: "done" } })
  // Whoever changes the ways themselves with an answer of their own gives a word or a passkey. The app only ever signs what it showed.
  const ways = await got(anna, "proofs.list", {}), word = ways.items.find(one => one.kind === "word")!
  expect(await call(anna, "proofs.remove", { id: word.id, proof: await it.bare(sha(`daychain:proofs:${anna.person.id}`)) })).toMatchObject({ got: "problem", problem: { at: "proof" } })
}, 20_000)

test("after one yes ordinary answers go through for ten minutes, and what always asks still asks", async () => {
  const { anna, asked, settle, annas, got, call } = await begin(true), it = await annas()
  expect(await settle(anna, await asked(anna, "limits.set", LIMIT), it)).toMatchObject({ got: "data", data: { state: "yes" } })
  for (let n = 1; n <= 10; n++) { time += 50_000; expect((await call(anna, "limits.set", { ...LIMIT, dayUsd: 45 + n })).got).toBe("data") }
  const token = await asked(anna, "tokens.create", { label: "Script", role: "viewer" })
  expect((await got(anna, "asks.get", { ask: token.id })).always).toBe("It gives rights or takes them away.")
  time += 2 * 60_000
  expect((await call(anna, "limits.set", { ...LIMIT, dayUsd: 99 })).got).toBe("ask")
}, 20_000)

test("a yes to what I asked for in another window counts for that window as well", async () => {
  const { s, anna, asked, call, settle, annas } = await begin(true), it = await annas(), there = s.people.book.addDevice(anna.person.id, { name: "Browser", surface: "browser", way: "here", login: null }, null).token, found = s.people.byToken(there)!, browser: Me = { kind: "person", person: found.person, signIn: found.signIn, surface: "browser" }
  expect(await settle(anna, await asked(browser, "limits.set", LIMIT), it)).toMatchObject({ got: "data", data: { state: "yes" } })
  expect((await call(browser, "limits.set", { ...LIMIT, dayUsd: 46 })).got).toBe("data")
  // Another sign-in of the same person that asked for nothing has shown nothing.
  const third = s.people.byToken(s.people.book.addDevice(anna.person.id, { name: "Another", surface: "browser", way: "here", login: null }, null).token)!
  expect((await call({ kind: "person", person: third.person, signIn: third.signIn, surface: "browser" }, "limits.set", { ...LIMIT, dayUsd: 47 })).got).toBe("ask")
}, 20_000)

test("a yes to what a terminal asked for counts for that one thing there, because other programs use the same terminal", async () => {
  const { s, anna, asked, call, settle, annas } = await begin(true), it = await annas(), there = s.people.book.addDevice(anna.person.id, { name: "Terminal", surface: "command", way: "here", login: null }, null)
  const signedIn = s.people.byToken(there.token)!, terminal: Me = { kind: "person", person: signedIn.person, signIn: signedIn.signIn, surface: "command" }
  expect(await settle(anna, await asked(terminal, "limits.set", LIMIT), it)).toMatchObject({ got: "data", data: { state: "yes" } })
  expect((await call(terminal, "limits.set", { ...LIMIT, dayUsd: 46 })).got).toBe("ask")
  expect((await call(anna, "limits.set", { ...LIMIT, dayUsd: 47 })).got).toBe("data")
}, 20_000)

test("a second Mac is let in by the first one, and both show the same code", async () => {
  const { ben, send, got, settle, app, asked } = await begin(), first = await app(), second = await mac()
  const wants = await send("member", "proofs.add", { kind: "app", name: "Mac mini", answer: second.key }, true)
  expect(wants.body).toMatchObject({ state: "open", does: ["Lets the app on \"Mac mini\" say yes in your name from now on."], always: expect.any(String) })
  expect(JSON.parse((await got(ben, "asks.get", { ask: wants.body.id })).text!).code).toBe(wants.body.code)
  // Its own signature lets nobody in.
  expect(await settle(ben, wants.body, second)).toMatchObject({ got: "problem", problem: { at: "proof" } })
  expect(await settle(ben, wants.body, first)).toMatchObject({ got: "data", data: { state: "yes", carried: "done" } })
  expect((await got(ben, "proofs.list", {})).items.map(one => one.name)).toEqual(["MacBook of Ben", "Mac mini"])
  // And now the second one can take the first one away, but not itself.
  const [one, two] = (await got(ben, "proofs.list", {})).items
  expect(await settle(ben, await asked(ben, "proofs.remove", { id: two!.id }), second)).toMatchObject({ got: "data", data: { carried: "failed" } })
  expect(await settle(ben, await asked(ben, "proofs.remove", { id: one!.id }), second)).toMatchObject({ got: "data", data: { carried: "done" } })
  expect((await got(ben, "proofs.list", {})).items.map(item => item.name)).toEqual(["Mac mini"])
  expect(await send("member", "proofs.remove", { id: two!.id }, true)).toMatchObject({ status: 422, body: { detail: expect.stringContaining("only way") } })
}, 20_000)

test("a word is never kept in a request, so adding one needs the answer of another way at once", async () => {
  const { s, send } = await begin()
  expect(await send("owner", "proofs.add", { kind: "word", name: "New", answer: "nine green bicycles stand" }, true)).toMatchObject({ status: 400, body: { at: "proof" } })
  expect(JSON.stringify(await s.api.call(s.caller("owner"), "asks.list", {}))).not.toContain("bicycles")
}, 20_000)

test("a lost key: the new one counts after a day, everybody is told, and whoever still has the old one stops it by using it", async () => {
  const { s, ben, send, got, asked, settle, app } = await begin(), old = await app(), fresh = await mac(), lost = { kind: "app", name: "New Mac", answer: fresh.key, lost: true }
  expect(await send("member", "proofs.add", lost, false)).toMatchObject({ status: 403, body: { code: "only-here" } })
  const said = await send("member", "proofs.add", lost, true)
  expect(said).toMatchObject({ status: 200, body: { name: "New Mac", counts: time + LIMITS.lostMs } })
  // One that does not count yet gives nothing, so taking it away needs no proof.
  expect(await got(ben, "proofs.remove", { id: said.body.id })).toEqual({ ok: true })
  expect((await got(ben, "proofs.list", {})).items).toHaveLength(1)

  await send("member", "proofs.add", lost, true)
  const wants = await send("member", "proofs.add", { kind: "app", name: "Third", answer: (await mac()).key }, true)
  expect(await settle(ben, wants.body, fresh)).toMatchObject({ got: "problem", problem: { at: "proof" } })
  // The old key is used. So it was not lost, and the one that waits is gone.
  expect(await settle(ben, wants.body, old)).toMatchObject({ got: "data", data: { carried: "done" } })
  expect((await got(ben, "proofs.list", {})).items.map(one => one.name)).toEqual(["MacBook of Ben", "Third"])

  await send("member", "proofs.add", lost, true)
  expect((await send("member", "proofs.add", { ...lost, answer: (await mac()).key }, true)).status).toBe(422)
  time += LIMITS.lostMs + 1
  const [first] = (await got(ben, "proofs.list", {})).items
  expect(await settle(ben, await asked(ben, "proofs.remove", { id: first!.id }), fresh)).toMatchObject({ got: "data", data: { carried: "done" } })
  expect(s.log).toEqual([])
}, 20_000)

test("the app and the service mean the same bytes and the same number", () => {
  // shell/src-tauri/src/proof.rs has the same pairs.
  expect(APP_SIGNS + sha('{"v":2}')).toBe("daychain yes 2 K1RCeZ_Mw68ufnkAF2lzc5E7evyskz1y-1h23plPZZo")
  expect(ownId("BB3Vp0EWriKfcfERwEfr9Ktu0uruixuBJ5Jw-QxFqC4salyOS8ali0V3n58kU5aHy8-d18gvZM-XFGAuS9U0PGc")).toBe("pr_mxyjjpmg9obqvlew")
})

test("the list of what always asks is the one in docs/api.md", async () => {
  const names = operationNames.filter(name => { const it = operation(name); return it.person && it.person.proof !== false && it.effect === "changes" && it.at === "service" && always(name) }), text = await Bun.file(new URL("../../docs/api.md", import.meta.url)).text(), part = /<!-- always:begin -->([\s\S]*?)<!-- always:end -->/.exec(text)?.[1] ?? ""
  expect([...part.matchAll(/`([a-z_]+\.[a-z_]+)`/g)].map(([, name]) => name as Name).sort()).toEqual(names.sort())
  for (const name of ["releases.go_live", "people.change_role", "projects.remove", "proofs.add", "tokens.create"] as Name[]) expect(names).toContain(name)
  for (const name of ["questions.answer", "limits.set", "work.resume"] as Name[]) expect(always(name)).toBeNull()
})
