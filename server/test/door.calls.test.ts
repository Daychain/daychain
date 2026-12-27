// Every call of the client contract over the private door: its shape, who may make it, and that a repeat does nothing twice.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { RESULT_HEADER, SCREEN_CALLS } from "../../shell/connect/contract/client-contract"
import { action, factory, type Factory, follow, project, question, T0 } from "./door.harness"

const refusal = (code: string, message: string) => Object.assign(new Error(message), { code, status: 409 })
let made = 0, wants: { name: string; from?: string; file?: string } | null = null
const approval = { digest: "d1", asks: [{ key: "budgets.dayUsd", project: "tree", why: "first", says: ["At most $10 a day."] }], problems: [] }
const who = { kind: "person", id: "olive", name: "Olive", for: null, through: "app" } as const
const job = (state: string, more = {}) => ({ id: "job_1", operation: "projects.create", project: "tree", by: who, state, says: state === "done" ? "It is there." : "Reading.", part: null, started: T0, ended: null, result: null, ...more })
let f: Factory
beforeAll(async () => {
  f = await factory({
    own: {
      "projects.create": { run: async input => { wants = input as typeof wants; made = 0; return job("running") as never } },
      "jobs.get": { run: async () => job(++made < 2 ? "running" : "done") as never },
      "projects.list": { run: async () => ({ items: [{ id: "tree", state: "new" }, { id: "shop", state: "running" }], next: null, mark: null }) as never },
      "projects.found": { run: async ({ project }) => ({ project, hasFactory: false, about: null, models: [], notes: [] }) },
      "projects.setup": { run: async () => approval as never },
      "approvals.get": { run: async () => approval as never },
      "approvals.give": { run: async ({ seen }) => { if (seen !== "d1") throw refusal("changed", "The files say something else now."); return { ...approval, digest: null, asks: [] } as never } },
      "projects.result": { run: async () => { const bytes = Buffer.from("# v2 git bundle\n"), fields = { branch: "daychain/größe", commit: "a".repeat(40), base: null }; return { data: fields, file: { got: "file", type: "application/x-git-bundle", bytes: bytes.length, sha256: "", fields, body: new Blob([bytes]).stream() } } as never } },
    },
    work: { choose: async () => approval as never },
  })
})
afterAll(() => f.stop())

const seenOf = async (id: string, as = "olive"): Promise<string> => (await f.door("GET", "/api/workstreams/shop/attention", { as })).body.find((item: { id: string }) => item.id === id).seen

test("who somebody is, what they may do, and what the factory can", async () => {
  const me = (await f.door("GET", "/api/me", { as: "olive" })).body
  expect(me).toEqual({
    person: { id: "olive", name: "Olive", role: "owner" }, device: { id: f.olive.device, name: "Laptop of Olive" },
    factory: { key: f.identity.key, name: "Garden shop factory", version: "9.9.9", zone: "Europe/Amsterdam", can: ["chat", "projects.send", "projects.result", "since", "invites.people"] },
    may: { confirm: expect.arrayContaining(["pause", "resume", "idea", "direct", "goals.cancel", "limits.set", "people.change_role"]), chat: true, invite: true, devices: true, audit: true, projects: true, hold: true, protect: true },
    decides: ["spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction"],
  })
  expect((await f.door("GET", "/api/me", { as: "mel" })).body).toMatchObject({ may: { confirm: expect.arrayContaining(["goals.cancel"]), chat: true, invite: false, hold: false }, decides: ["direction"] })
  expect((await f.door("GET", "/api/me", { as: "vic" })).body).toMatchObject({ may: { confirm: [], chat: false }, decides: [] })
  // What an owner alone may do is no button for anybody else, and what no program can ask for is on no card.
  const { confirm } = (await f.door("GET", "/api/me", { as: "mel" })).body.may
  expect(["limits.set", "people.change_role", "resume", "work.resume"].filter(kind => confirm.includes(kind))).toEqual([])
  expect(me.may.confirm.filter((kind: string) => ["secrets.set", "proposals.confirm", "asks.settle", "invites.create"].includes(kind))).toEqual([])
})

test("the summary counts what waits on this person alone", async () => {
  f.store.upsertAttention(question("shop:q:Q1:ab:1"))
  f.store.upsertAttention(question("shop:q:Q2:cd:2", { class: "promise", title: "A promise", opened: T0 - 1000 }))
  f.store.upsertAttention(question("shop:engine", { kind: "engine", class: "operations", title: "The engine is stuck", options: [] }))
  f.troubles.put({ id: "model", kind: "model-sign-in", project: "shop", what: "The model program is not signed in.", next: "Work waits.", fix: "codex login", fixes: "person" })
  expect((await f.door("GET", "/api/summary", { as: "olive" })).body).toEqual({
    waitsOnYou: 2, oldest: T0 - 1000, working: 2, engine: "running", spentToday: 2, dailyLimit: 15, trouble: { kind: "model-sign-in", what: "The model program is not signed in.", next: "Work waits.", since: T0, fixes: "operator" },
  })
  expect((await f.door("GET", "/api/summary", { as: "mel" })).body).toMatchObject({ waitsOnYou: 1, oldest: T0 })
  expect((await f.door("GET", "/api/summary", { as: "vic" })).body).toMatchObject({ waitsOnYou: 0, oldest: null })
  f.troubles.clear("model")
  // An improvement that waits for a yes counts for everybody who may give it.
  f.options.improving = id => (id === "shop" ? { since: T0 - 2_000 } : null)
  const counted = async (as: string) => { const { waitsOnYou, oldest } = (await f.door("GET", "/api/summary", { as })).body, { waiting } = (await f.door("GET", "/api/workstreams/shop/since", { as })).body; return [waitsOnYou, oldest, waiting] }
  expect([await counted("olive"), await counted("mel"), await counted("vic")]).toEqual([[3, T0 - 2_000, 3], [2, T0 - 2_000, 2], [0, null, 0]])
  delete f.options.improving
})

test("a decision says whose turn it is, and what nobody can decide is left out", async () => {
  const list = (await f.door("GET", "/api/workstreams/shop/attention?open=1", { as: "vic" })).body
  expect(list.map(({ id, needs, waitsOn, answered }: any) => [id, needs, waitsOn, answered])).toEqual([["shop:q:Q1:ab:1", "member", "a member", null], ["shop:q:Q2:cd:2", "owner", "an owner", null]])
  expect((await f.door("GET", "/api/workstreams/shop", { as: "vic" })).body.attention.map(({ id }: any) => id)).toEqual(["shop:q:Q1:ab:1", "shop:q:Q2:cd:2"])
  // The first protocol still shows it, because its app has no other place for it.
  expect((await f.port("GET", "/api/workstreams/shop/attention", { as: "vic", protocol: null })).body).toHaveLength(3)
})

test("an answer counts once, for exactly what was seen, from somebody who may give it", async () => {
  const id = "shop:q:Q1:ab:1", path = `/api/attention/${encodeURIComponent(id)}/resolve`, seen = await seenOf(id)
  expect((await f.door("POST", path, { as: "vic", body: { seen, option: "1" } })).body).toEqual({ error: "This waits for a member.", code: "role" })
  expect((await f.door("POST", path, { as: "mel", body: { option: "1" } })).body.code).toBe("wrong")
  f.store.upsertAttention(question(id, { title: "Which colour, now?" }))
  const changed = await f.door("POST", path, { as: "mel", body: { seen, option: "1" } })
  expect([changed.status, changed.body.code, changed.body.now.title]).toEqual([409, "changed", "Which colour, now?"])
  expect((await f.door("POST", path, { as: "mel", body: { seen: changed.body.now.seen, option: "9" } })).body.code).toBe("wrong")

  const press = action(), body = { seen: changed.body.now.seen, option: "1", answer: "As dark as the logo." }
  const [one, two] = await Promise.all([f.door("POST", path, { as: "mel", body, action: press }), f.door("POST", path, { as: "mel", body, action: press })])
  expect(one.body).toMatchObject({ id, resolvedBy: "Mel", answer: "Green: As dark as the logo.", answered: "saved", waitsOn: "" })
  expect(two.body).toEqual(one.body)
  expect((await f.door("POST", path, { as: "mel", body, action: press })).body).toEqual(one.body)
  expect(f.store.auditLog({ limit: 50 }).filter(entry => entry.target === id)).toHaveLength(1)
  expect((await f.door("GET", `/api/actions/${press}`, { as: "mel" })).body).toEqual({ known: true, done: true, status: 200, answer: one.body })
  // The number is the device's own, and it stands for this one call.
  expect((await f.door("GET", `/api/actions/${press}`, { as: "olive" })).body).toEqual({ known: false })
  expect((await f.door("POST", path, { as: "mel", body: { ...body, option: "2" }, action: press })).body.code).toBe("wrong")
  const late = await f.door("POST", path, { as: "olive", body })
  expect([late.status, late.body.code, late.body.now.resolvedBy]).toEqual([409, "settled", "Mel"])
})

test("an answer is brought to the engine until it is there, and somebody is told when it is stuck", async () => {
  const brought: [string, unknown, string][] = []
  let away = true
  f.options.work!.answer = async (item, said, as) => { brought.push([item.id, said, as]); return away ? { ok: false, note: "The engine is starting.", answered: "saved" } : { ok: true, note: "", answered: "continued" } }
  const id = "shop:q:Q3:ef:3"
  f.store.upsertAttention(question(id))
  await f.door("POST", `/api/attention/${encodeURIComponent(id)}/resolve`, { as: "mel", body: { seen: await seenOf(id), option: "2" } })
  await Bun.sleep(5)
  // The answer that was given while no engine took answers is brought as well.
  expect(brought.filter(([item]) => item === id)).toEqual([[id, { option: "2", text: "" }, "person:mel"]])
  const { openAnswers } = await import("../src/doors/answers"), answers = openAnswers({ o: f.options, store: f.store, bus: f.bus, people: f.people, now: () => f.clock.at })
  f.clock.at += 61_000
  await answers.bring()
  expect(f.troubles.list().map(({ id, kind }) => [id, kind])).toContainEqual([`answer:${id}`, "answer-stuck"])
  away = false
  await answers.bring()
  answers.close()
  expect(f.troubles.list()).toEqual([])
  expect((await f.door("GET", "/api/workstreams/shop/attention", { as: "mel" })).body.find((item: any) => item.id === id).answered).toBe("continued")
  brought.length = 0
  await answers.bring()
  expect(brought).toEqual([])
  delete f.options.work!.answer
  f.clock.at = T0
})

test("anybody who works here may stop a project, and an owner lets it go on after seeing why it was held", async () => {
  expect((await f.door("POST", "/api/workstreams/shop/pause", { as: "vic" })).body.code).toBe("role")
  const paused = await f.door("POST", "/api/workstreams/shop/pause", { as: "mel" })
  expect(paused.body).toMatchObject({ id: "shop", state: "paused", reason: "Mel paused it. No new work starts.", holds: ["person"] })
  expect(f.did.at(-1)).toEqual(["shop", "pause", "person:mel"])
  expect((await f.door("POST", "/api/workstreams/shop/continue", { as: "mel", body: { lifts: ["person"] } })).body.code).toBe("role")

  // Another reason came since the owner looked, and one that nobody can end is there as well.
  writeFileSync(join(f.folder("holds"), "restored"), "")
  writeFileSync(join(f.folder("holds"), "update"), "")
  expect((await f.door("GET", "/api/workstreams", { as: "olive" })).body.map(({ id, holds }: any) => [id, holds])).toEqual([["books", ["restored", "update"]], ["shop", ["person", "restored", "update"]]])
  for (const lifts of [["person"], ["person", "restored", "update"], [], "person", ["nonsense"]]) expect(["changed", "wrong"]).toContain((await f.door("POST", "/api/workstreams/shop/continue", { as: "olive", body: { lifts } })).body.code)
  expect(existsSync(join(f.home, "holds", "restored"))).toBe(true)
  const on = await f.door("POST", "/api/workstreams/shop/continue", { as: "olive", body: { lifts: ["restored", "person"] } })
  expect(on.body.holds).toEqual(["update"])
  expect([existsSync(join(f.home, "holds", "restored")), existsSync(join(f.home, "holds", "update"))]).toEqual([false, true])
  expect(f.did.at(-1)).toEqual(["shop", "resume", "person:olive"])
  expect(f.store.auditLog({ limit: 1 })[0]).toMatchObject({ action: "work.resume", person: "olive", detail: "lifted: person, restored" })
  expect((await f.door("POST", "/api/workstreams/shop/continue", { as: "olive", body: { lifts: [] } })).body.code).toBe("wrong")
  rmSync(join(f.home, "holds", "update"))
  await f.door("POST", "/api/workstreams/shop/pause", { as: "mel" })
  expect((await f.door("POST", "/api/workstreams/shop/continue", { as: "olive", body: { lifts: ["person"] } })).body).toMatchObject({ state: "running", holds: [] })
})

test("an engine that says no is not shown as if it had stopped", async () => {
  const adapter = f.options.adapters.get("books")!, act = adapter.act
  adapter.act = async () => ({ ok: false, note: "The engine does not answer, so nothing was changed." })
  const press = action(), first = await f.door("POST", "/api/workstreams/books/pause", { as: "mel", action: press })
  expect(first.body).toEqual({ error: "The engine does not answer, so nothing was changed.", code: "engine-silent" })
  // Nothing was done, so the same press may try again.
  adapter.act = act
  expect((await f.door("POST", "/api/workstreams/books/pause", { as: "mel", action: press })).body.holds).toEqual(["person"])
})

test("a proposal says who led to it and is confirmed only as it was seen", async () => {
  const session = (await f.door("POST", "/api/chat/sessions", { as: "mel", body: { workstream: "shop" } })).body
  expect(session).toMatchObject({ workstream: "shop", by: { id: "mel", name: "Mel" }, shared: true })
  expect((await f.door("POST", "/api/chat/sessions", { as: "vic", body: { workstream: "shop" } })).body.code).toBe("role")
  await f.door("POST", `/api/chat/sessions/${session.id}/messages`, { as: "mel", body: { text: "Please pause." } })
  const card = f.orchestrator.propose(session.id)
  const read = async () => (await f.door("GET", `/api/chat/sessions/${session.id}/messages`, { as: "vic" })).body.at(-1).proposals[0]
  const now = await read()
  expect(now).toMatchObject({ id: card.id, kind: "pause", state: "open", askedBy: { id: "mel", name: "Mel" } })
  const path = `/api/proposals/${card.id}/confirm`
  expect((await f.door("POST", path, { as: "mel", body: { seen: now.seen, kind: "pause" } })).body.code).toBe("role")
  expect((await f.door("POST", path, { as: "olive", body: { seen: now.seen, kind: "resume" } })).body).toMatchObject({ code: "changed", now: { id: card.id } })
  expect((await f.door("POST", path, { as: "olive", body: { seen: "x", kind: "pause" } })).body.code).toBe("changed")
  // Somebody else paused it in the meantime. The card is of no use any more, and can only be put away.
  f.store.upsertWorkstream(project("shop", "Garden shop", { state: "paused" }))
  expect((await read()).state).toBe("stale")
  expect((await f.door("POST", path, { as: "olive", body: { seen: now.seen, kind: "pause" } })).body.code).toBe("changed")
  f.store.upsertWorkstream(project("shop", "Garden shop"))
  expect((await f.door("POST", path, { as: "olive", body: { seen: now.seen, kind: "pause" } })).body).toMatchObject({ state: "confirmed", askedBy: { id: "mel" } })
  expect((await f.door("POST", path, { as: "olive", body: { seen: now.seen, kind: "pause" } })).body).toMatchObject({ code: "settled", now: { state: "confirmed" } })
  expect((await f.door("GET", "/api/chat/sessions?workstream=shop", { as: "vic" })).body[0].by).toEqual({ id: "mel", name: "Mel" })
})

test("a project is sent, made, set up and approved, by an owner", async () => {
  const id = action(), bundle = Buffer.alloc(600_000, "b")
  const send = (as: string) => fetch(`http://localhost/api/uploads/${id}`, { method: "PUT", headers: { "x-daychain-protocol": "2", authorization: `Bearer ${f.tokens[as]}` }, body: bundle, unix: f.settings.door! } as RequestInit)
  expect((await send("mel")).status).toBe(403)
  expect(await (await send("olive")).json()).toEqual({ bytes: 600_000 })
  expect(readFileSync(join(f.home, "uploads", id)).equals(bundle)).toBe(true)
  expect((await f.door("POST", "/api/projects", { as: "olive", body: { name: "Tree", from: "folder", upload: action() } })).body.code).toBe("not-found")
  expect((await f.door("POST", "/api/projects", { as: "mel", body: { name: "Tree", from: "empty" } })).body.code).toBe("role")
  expect((await f.door("POST", "/api/projects", { as: "olive", body: { name: "Tree", from: "folder", upload: id } })).body).toEqual({ project: "tree", hasFactory: false, about: null, models: [], notes: [] })
  expect(wants).toEqual({ name: "Tree", from: "folder", file: id })
  expect((await f.door("GET", "/api/projects", { as: "olive" })).body.map(({ project }: any) => project)).toEqual(["tree"])

  const answers = { about: "A shop", preset: "careful", dayUsd: 10, maker: "codex/gpt", judge: null }
  expect((await f.door("POST", "/api/projects/tree/setup", { as: "olive", body: { ...answers, preset: "wild" } })).body.code).toBe("wrong")
  expect((await f.door("POST", "/api/projects/tree/setup", { as: "olive", body: answers })).body.digest).toBe("d1")
  expect((await f.door("GET", "/api/approval", { as: "olive" })).body.asks).toHaveLength(1)
  expect((await f.door("POST", "/api/approval", { as: "olive", body: { digest: "d0" } })).body).toEqual({ error: "The files say something else now.", code: "changed" })
  expect((await f.door("POST", "/api/approval", { as: "olive", body: { digest: "d1" } })).body.digest).toBeNull()
  expect((await f.door("POST", "/api/choices", { as: "olive", body: { key: "budgets.dayUsd", value: 20 } })).body.digest).toBe("d1")
  for (const wrong of [{ key: "budgets.dayUsd", value: "20" }, { key: "autonomy.merge", value: "never" }, { key: "people", value: null }]) expect((await f.door("POST", "/api/choices", { as: "olive", body: wrong })).body.code).toBe("wrong")
})

test("the finished work comes as a file with its name beside it", async () => {
  const res = await fetch("http://localhost/api/workstreams/shop/result", { headers: { "x-daychain-protocol": "2", authorization: `Bearer ${f.tokens.vic}` }, unix: f.settings.door! } as RequestInit), head = res.headers.get(RESULT_HEADER)!
  expect(/^[\x20-\x7e]*$/.test(head)).toBe(true)
  expect(JSON.parse(head)).toEqual({ branch: "daychain/größe", commit: "a".repeat(40), base: null })
  expect(await res.text()).toBe("# v2 git bundle\n")
})

test("coming back: what was finished, decided and spent since then", async () => {
  f.store.upsertTask({ workstream: "shop", id: "T9", title: "Search", status: "done", stage: "merged", waiting: false, reason: "", blockedBy: [], agents: [], cost: 1, tokens: 1, tries: 1, updated: T0 - 1000 }, { goal: "", accept: [], paths: [], commit: "", hasPatch: false, hasTests: false }, 1)
  f.store.insertDecision({ id: "shop:d1", workstream: "shop", task: "T9", class: "scope", by: "director-1", summary: "Split.", why: "Large.", at: T0 - 500 })
  expect((await f.door("GET", `/api/workstreams/shop/since?at=${T0 - 2000}`, { as: "olive" })).body).toEqual({ from: T0 - 2000, finished: [{ task: "T9", title: "Search" }], decidedWithoutYou: 1, waiting: 1, spent: 0, more: false })
  expect((await f.door("GET", `/api/workstreams/shop/since?at=${T0}`, { as: "olive" })).body).toMatchObject({ finished: [], decidedWithoutYou: 0 })
})

test("put aside by one person is still there for the others", async () => {
  const id = "shop:q:Q2:cd:2", path = `/api/attention/${encodeURIComponent(id)}/aside`
  expect((await f.door("POST", path, { as: "olive", body: { until: T0 + 1000 } })).body.aside).toEqual({ until: T0 + 1000 })
  expect((await f.door("GET", "/api/summary", { as: "olive" })).body.waitsOnYou).toBe(0)
  const otto = f.person("Otto", "owner")
  expect((await f.door("GET", "/api/summary", { as: otto.token })).body.waitsOnYou).toBe(1)
  expect((await f.door("GET", "/api/workstreams/shop/attention?open=1", { as: otto.token })).body[0]).not.toHaveProperty("aside")
  f.clock.at += 2000
  expect((await f.door("GET", "/api/summary", { as: "olive" })).body.waitsOnYou).toBe(1)
  await f.door("POST", path, { as: "olive", body: { until: null } })
  await f.door("DELETE", path, { as: "olive" })
  expect((await f.door("GET", "/api/summary", { as: "olive" })).body.waitsOnYou).toBe(1)
  expect((await f.door("POST", path, { as: "olive", body: { until: T0 } })).body.code).toBe("wrong")
  f.clock.at = T0
})

test("the full stream begins with a hello, goes on where it stopped, and has what changed in the new form", async () => {
  const stream = await follow(f, "mel")
  const hello = await stream.next()
  expect(hello).toMatchObject({ type: "hello", protocol: 2, run: f.run, resumed: false })
  expect(await stream.next()).toMatchObject({ type: "summary", summary: { working: 2 } })
  f.bus.publish({ type: "workstream", workstream: f.store.workstream("shop")! })
  expect(await stream.until("workstream")).toMatchObject({ workstream: { id: "shop", holds: [] } })
  f.store.upsertAttention(question("shop:q:Q5:aa:5"))
  f.bus.publish({ type: "attention", workstream: "shop", items: [f.store.attentionItem("shop:q:Q5:aa:5")!, f.store.attentionItem("shop:engine")!] })
  const told = await stream.until("attention")
  expect(told.items).toMatchObject([{ id: "shop:q:Q5:aa:5", needs: "member", waitsOn: "a member" }])
  expect(await stream.until("summary")).toMatchObject({ summary: { waitsOnYou: 1 } })
  stream.close()

  const again = await follow(f, "mel", "", { "last-event-id": hello.id })
  expect(await again.next()).toMatchObject({ type: "hello", id: hello.id, resumed: true })
  expect([(await again.next()).type, (await again.next()).type]).toEqual(["workstream", "attention"])
  again.close()
  const old = await follow(f, "mel", "", { "last-event-id": "17" })
  expect((await old.next()).resumed).toBe(false)
  old.close()
})

test("the light stream has numbers only, and only when they change", async () => {
  const stream = await follow(f, "vic", "?scope=summary")
  expect([(await stream.next()).type, (await stream.next()).type]).toEqual(["hello", "summary"])
  // An app keeps it open for every factory. Whoever has only this one does not look at the factory, and is called.
  expect([f.people.presence.isHere("vic"), f.people.presence.looks("vic")]).toEqual([true, false])
  f.bus.publish({ type: "workstream", workstream: f.store.workstream("shop")! })
  await expect(stream.next(300)).rejects.toThrow("said nothing")
  stream.close()
  expect((await follow(f, "vic", "?scope=everything")).status).toBe(400)
})

test("signing out ends the open screens within a second, and says why", async () => {
  const ada = f.person("Ada", "member"), full = await follow(f, ada.token), light = await follow(f, ada.token, "?scope=summary"), other = await follow(f, "mel")
  await full.until("summary")
  await light.until("summary")
  const began = performance.now()
  expect((await f.door("DELETE", "/api/devices/me", { as: ada.token })).body).toEqual({ devices: [ada.device], invites: [], streamsEnded: 2 })
  expect([await full.next(), await light.next()]).toEqual([{ id: null, type: "bye", why: "signed-out" }, { id: null, type: "bye", why: "signed-out" }])
  expect([await full.next(), performance.now() - began < 1000]).toEqual([null, true])
  expect((await f.door("GET", "/api/me", { as: ada.token })).body.code).toBe("signed-out")
  expect((await other.next()).type).toBe("hello")
  other.close()
})

test("a role that was taken away counts for what is already open", async () => {
  const ben = f.person("Ben", "member"), stream = await follow(f, ben.token, "?scope=summary")
  await stream.until("summary")
  f.book.setRole(ben.id, "viewer", null)
  f.bus.publish({ type: "workstream", workstream: f.store.workstream("shop")! })
  expect(await stream.until("summary")).toMatchObject({ summary: { waitsOnYou: 0 } })
  stream.close()
})

/** What each call needs. Whoever may not make it gets "role" and nothing happens; for everybody else it may still fail for another reason. */
const NEEDS: Record<string, "viewer" | "member" | "owner"> = {
  "GET /api/audit": "owner", "GET /api/projects": "owner", "GET /api/approval": "owner", "POST /api/projects": "owner", "POST /api/projects/*/setup": "owner", "POST /api/approval": "owner", "POST /api/choices": "owner",
  "POST /api/chat/sessions": "member", "POST /api/chat/sessions/*/messages": "member", "POST /api/chat/sessions/*/stop": "member", "POST /api/proposals/*/confirm": "owner", "POST /api/proposals/*/dismiss": "owner",
  "POST /api/workstreams/*/pause": "member", "POST /api/workstreams/*/continue": "owner", "POST /api/attention/*/resolve": "member",
}
test("every call that a screen may make is there, and asks for its role before it says anything else", async () => {
  f.store.upsertAttention(question("shop:open"))
  const session = (await f.door("POST", "/api/chat/sessions", { as: "mel", body: { workstream: "shop" } })).body.id, card = f.orchestrator.propose(session)
  const RANK = ["viewer", "member", "owner"], names = { viewer: "vic", member: "mel", owner: "olive" } as const
  for (const call of SCREEN_CALLS) {
    const [method, path] = call.split(" ") as [string, string]
    const id = path.includes("/attention/") ? "shop%3Aopen" : path.includes("/sessions/") ? session : path.includes("/proposals/") ? card.id : path.includes("/actions/") ? action() : path.includes("/devices/") || path.includes("/invites/") ? "none" : "shop"
    const parts = path.replace("*", id).replace("*", "T9"), query = path === "/api/chat/sessions" && method === "GET" ? "?workstream=shop" : ""
    for (const role of ["viewer", "member"] as const) {
      const before = f.store.auditLog({ limit: 500 }).length, said = await f.door(method, parts + query, { as: names[role], ...(method === "POST" ? { body: {} } : {}) }), least = NEEDS[call] ?? "viewer", may = RANK.indexOf(role) >= RANK.indexOf(least)
      // A route that is not there says so with this sentence.
      expect([call, role, said.body.error]).not.toEqual([call, role, "There is no such route."])
      if (!may) expect([call, role, said.status, said.body.code, f.store.auditLog({ limit: 500 }).length]).toEqual([call, role, 403, "role", before])
      else if (!/devices|invites/.test(call)) expect([call, role, said.body?.code === "role"]).toEqual([call, role, false])
    }
  }
})

test("an answer is still known after the service was started again, without the code that was shown once", async () => {
  const press = action(), first = await f.door("POST", "/api/invites", { as: "olive", body: { for: "my-device" }, action: press })
  const { code } = first.body as { code: string }, kept = JSON.stringify(f.store.sql.all("SELECT * FROM action"))
  expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$/)
  expect(first.body.invite).toMatchObject({ form: "code", state: "open", for: { device: "olive" } })
  expect(kept).not.toContain(code)
  const { openActions } = await import("../src/doors/actions"), later = openActions(f.store, () => f.clock.at)
  expect(later.outcome(f.olive.device, press)).toEqual({ known: true, done: true, status: 200, answer: { invite: first.body.invite } })
  expect((await f.door("POST", "/api/invites", { as: "olive", body: { for: "my-device" }, action: press })).body).toEqual({ invite: first.body.invite })
  // One that was cut off is not done again by itself. Somebody has to look first.
  f.store.sql.run("INSERT INTO action VALUES(?,?,?,?,NULL,NULL)", f.olive.device, "cut-off-in-the-middle-", "x", T0)
  expect(later.outcome(f.olive.device, "cut-off-in-the-middle-")).toMatchObject({ known: true, done: true, status: 500 })
  f.clock.at += 25 * 3_600_000
  expect(later.outcome(f.olive.device, press)).toEqual({ known: false })
  f.clock.at = T0
})
