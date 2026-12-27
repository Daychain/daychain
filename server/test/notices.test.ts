// What a person is told, how often, on which way, and what is quiet when. Whose turn a question is, and who is reminded of it.

import { afterEach, beforeEach, expect, test } from "bun:test"
import type { EngineSnapshot } from "../../engine/src/contract"
import { goalNews } from "../src/notices/goals"
import type { News } from "../src/parts"
import { hourIn, isQuiet } from "../src/notices/clock"
import type { Notice } from "../src/notices"
import { factory, type Factory, follow, question, T0 } from "./door.harness"

const HOUR = 3_600_000
let f: Factory, called: [string, string][], mails: [string, string][]
beforeEach(async () => {
  called = []; mails = []
  f = await factory({ carry: { mail: async (person, notice) => void mails.push([person, notice.says]) } })
  for (const person of ["olive", "mel", "vic"]) f.notices.listen(person, "app", notice => called.push([person, notice.says]))
})
afterEach(() => f.stop())

const code = async (work: Promise<unknown>): Promise<string> => { try { await work; return "done" } catch (error) { return (error as { code?: string }).code ?? String(error) } }
const list = async (as: string): Promise<Notice[]> => (await f.call("notices.list", { limit: 200 }, as)).items
const ask = (id: string, more = {}) => { const item = question(id, more); f.store.upsertAttention(item); f.bus.publish({ type: "attention", workstream: item.workstream, items: [item] }) }
const done = (goal: string): News => ({ kind: "goal-done", project: "shop", about: { kind: "goal", id: goal }, says: `The goal ${goal} is done.`, news: `goal-done:shop:${goal}` })
const at = (iso: string) => void (f.clock.at = Date.parse(iso))

test("quiet hours follow the clock of the factory, over midnight and over the change of the hour", () => {
  expect([hourIn("Europe/Amsterdam", T0), hourIn("Asia/Tokyo", T0), hourIn("Not/AZone", T0)]).toEqual(["13:00", "21:00", "12:00"])
  const night = { from: "22:00", to: "07:00" }, day = { from: "09:00", to: "12:00" }, quiet = (hours: typeof night | null, iso: string) => isQuiet(hours, "Europe/Amsterdam", Date.parse(iso))
  expect(["2026-01-15T20:59Z", "2026-01-15T21:00Z", "2026-01-16T02:00Z", "2026-01-16T05:59Z", "2026-01-16T06:00Z"].map(when => quiet(night, when))).toEqual([false, true, true, true, false])
  // In summer the same hours are an hour earlier for everybody else.
  expect(["2026-07-15T19:59Z", "2026-07-15T20:00Z", "2026-07-16T05:00Z"].map(when => quiet(night, when))).toEqual([false, true, false])
  expect([quiet(day, "2026-01-15T08:00Z"), quiet(day, "2026-01-15T11:00Z"), quiet(null, "2026-01-15T08:00Z"), quiet({ from: "09:00", to: "09:00" }, "2026-01-15T08:00Z")]).toEqual([true, false, false, false])
})

test("a question calls only those who may answer it, once, and progress calls nobody", async () => {
  ask("shop:q:Q1:aa:1"); ask("shop:q:Q1:aa:1"); ask("shop:q:Q2:aa:1", { class: "legal", title: "A licence" })
  ask("shop:engine", { kind: "engine", class: "operations" })
  expect(called).toEqual([
    ["olive", `"Which colour?" waits for your decision in "Garden shop".`], ["mel", `"Which colour?" waits for your decision in "Garden shop".`], ["olive", `"A licence" waits for your decision in "Garden shop".`],
  ])
  f.bus.publish({ type: "tasks", workstream: "shop", tasks: [] })
  expect(called).toHaveLength(3)
  // Once somebody answered, it is not new for the others any more.
  expect((await f.call("notices.list", { unread: true }, "olive")).items).toHaveLength(2)
  const answered = f.store.resolveAttention("shop:q:Q1:aa:1", "Mel", "Green", T0)!
  f.bus.publish({ type: "attention", workstream: "shop", items: [answered] })
  expect((await f.call("notices.list", { unread: true }, "olive")).items.map(({ about }: Notice) => about.id)).toEqual(["shop:q:Q2:aa:1"])
})

test("trouble that a person can end is told to the owners, the rest to nobody, and a goal to everybody", () => {
  const trouble = { kind: "engine-silent" as const, project: "shop", what: "The engine is silent.", next: "It is started again.", fix: null }
  f.troubles.put({ ...trouble, id: "a", fixes: "factory" })
  f.troubles.put({ ...trouble, id: "b", what: "The disk is full.", fixes: "person" })
  f.troubles.put({ ...trouble, id: "b", what: "The disk is full. Still.", fixes: "person" })
  f.notices.tell(done("G1")); f.notices.tell(done("G1"))
  expect(called).toEqual([["olive", "The disk is full."], ["olive", "The goal G1 is done."], ["mel", "The goal G1 is done."], ["vic", "The goal G1 is done."]])
})

test("everybody chooses what they hear about and how", async () => {
  expect(await f.call("notices.settings", {}, "mel")).toEqual({ ways: [{ way: "app", on: true, to: null }, { way: "browser", on: true, to: null }, { way: "mail", on: false, to: null }, { way: "webhook", on: false, to: null }], about: ["question", "goal-done", "trouble", "limit", "answer"], quiet: null })
  await f.call("notices.change", { about: ["goal-done", "message"] }, "mel")
  await f.call("notices.change", { way: "mail", on: true }, "mel")
  await f.call("notices.change", { way: "app", on: false }, "mel")
  ask("shop:q:Q1:aa:1"); f.notices.tell(done("G1"))
  expect(called.filter(([who]) => who === "mel")).toEqual([])
  expect(mails).toEqual([["mel", "The goal G1 is done."]])
  expect((await list("mel")).map(({ about }) => about.kind)).toEqual(["goal"])
  // A way that this factory does not have cannot be switched on, and the person is told so.
  expect(await code(f.call("notices.change", { way: "webhook", on: true }, "mel"))).toBe("not-now")
  for (const wrong of [{ way: "app" }, { on: true }, { quietFrom: "22:00" }, { quietFrom: "25:00", quietTo: "07:00" }, { quietFrom: "9:00", quietTo: "07:00" }]) expect(await code(f.call("notices.change", wrong, "mel"))).toBe("wrong")
})

test("nobody is called in the quiet hours, and one line at their end says what there is", async () => {
  await f.call("notices.change", { quietFrom: "22:00", quietTo: "07:00" }, "olive")
  at("2026-01-15T23:00Z")
  f.notices.tell(done("G1")); f.notices.tell(done("G2")); ask("shop:q:Q1:aa:1"); ask("shop:q:Q2:aa:1")
  expect(called.filter(([who]) => who === "olive")).toEqual([])
  expect(called.filter(([who]) => who === "mel")).toHaveLength(4)
  // They can be read in the meantime by whoever looks.
  expect(await list("olive")).toHaveLength(4)
  f.notices.tick()
  expect(called.filter(([who]) => who === "olive")).toEqual([])
  f.bus.publish({ type: "attention", workstream: "shop", items: [f.store.resolveAttention("shop:q:Q2:aa:1", "Mel", "Green", f.clock.at)!] })
  at("2026-01-16T06:00Z")
  f.notices.tick(); f.notices.tick()
  expect(called.filter(([who]) => who === "olive")).toEqual([["olive", "While it was quiet: 2 goals are done, 1 question waits for you."]])
  // One alone is told as it is.
  at("2026-01-16T23:00Z")
  f.notices.tell(done("G3"))
  at("2026-01-17T06:00Z")
  f.notices.tick()
  expect(called.at(-1)).toEqual(["olive", "The goal G3 is done."])
  await f.call("notices.change", { quietFrom: "00:00", quietTo: "00:00" }, "olive")
  expect((await f.call("notices.settings", {}, "olive")).quiet).toBeNull()
})

test("a goal, a task or a project can be quiet for one person for a while", async () => {
  await f.call("notices.mute", { about: "G1", hours: 2 }, "olive")
  await f.call("notices.mute", { about: "books", hours: 2 }, "olive")
  await f.call("notices.mute", { about: "T1", hours: 2 }, "olive")
  f.notices.tell(done("G1")); f.notices.tell({ ...done("G9"), project: "books", news: "x" }); ask("shop:q:Q1:aa:1")
  expect(called.map(([who]) => who)).toEqual(["mel", "vic", "mel", "vic", "mel"])
  f.clock.at += 2 * HOUR
  f.notices.tell({ ...done("G1"), news: "later" })
  expect(called.filter(([who]) => who === "olive")).toHaveLength(1)
})

test("reading, paging, and nobody sees the notices of somebody else", async () => {
  for (const goal of ["G1", "G2", "G3"]) f.notices.tell(done(goal))
  const [last, ...rest] = await list("mel")
  expect([last!.about.id, last!.read, rest.length]).toEqual(["G3", false, 2])
  await f.call("notices.read", { notices: [last!.id] }, "vic")
  expect((await list("mel"))[0]!.read).toBe(false)
  await f.call("notices.read", { notices: [last!.id] }, "mel")
  expect((await f.call("notices.list", { unread: true }, "mel")).items.map(({ about }: Notice) => about.id)).toEqual(["G2", "G1"])
  await f.call("notices.read", {}, "mel")
  expect((await f.call("notices.list", { unread: true }, "mel")).items).toEqual([])
  expect((await f.call("notices.list", { unread: true }, "vic")).items).toHaveLength(3)
  expect(await code(f.call("notices.read", { notices: ["nothing"] }, "mel"))).toBe("not-found")
  const first = await f.call("notices.list", { limit: 2 }, "mel")
  expect((await f.call("notices.list", { limit: 2, after: first.next }, "mel")).items.map(({ about }: Notice) => about.id)).toEqual(["G1"])
})

const Q7 = { id: "Q7", project: "shop", class: "legal", title: "Which licence?", body: "Which licence should it have?", options: [], seen: "s", waitsOn: "an owner", answered: null }
test("a question can be given to somebody. An owner gives the right as well, a member only passes it on", async () => {
  const port = f.portOf("shop", { Q7, Q8: { ...Q7, id: "Q8", class: "direction" }, Q9: { ...Q7, id: "Q9", answered: { by: "Olive" } } }), give = (question: string, person: string, by: string) => f.call("questions.assign", { project: "shop", question, person }, by, { port })
  expect((await give("Q7", "mel", "olive")).waitsOn).toBe("Mel")
  expect(called).toEqual([["mel", `Olive gave you a question: "Which licence?".`]])
  ask("shop:q:Q7:aa:1", { class: "legal", title: "Which licence?" })
  const seen = (await f.door("GET", "/api/workstreams/shop/attention", { as: "mel" })).body[0]
  expect(seen.waitsOn).toBe("Mel")
  expect((await f.door("POST", `/api/attention/${encodeURIComponent(seen.id)}/resolve`, { as: "mel", body: { seen: seen.seen, option: "1" } })).status).toBe(200)

  const otto = f.person("Otto", "owner"), ben = f.person("Ben", "member")
  expect((await give("Q8", ben.id, "mel")).waitsOn).toBe("Ben")
  // A member cannot give somebody a right that only an owner has.
  f.book.giveTurn("shop", "Q7", otto.id, "olive")
  expect(await code(give("Q7", ben.id, "mel"))).toBe("role")
  expect((await give("Q7", otto.id, "mel")).waitsOn).toBe("Otto")
  expect(await code(give("Q7", "vic", "olive"))).toBe("not-now")
  expect(await code(give("Q8", "mel", "vic"))).toBe("role")
  expect(await code(give("Q9", "mel", "olive"))).toBe("settled")
  expect(await code(give("Q8", "nobody", "olive"))).toBe("not-found")
  expect(await code(give("Q404", "mel", "olive"))).toBe("not-found")
})

test("somebody is reminded at most every four hours, also when they hear about nothing else, but not in their quiet hours", async () => {
  const port = f.portOf("shop", { Q7 }), remind = () => f.call("questions.remind", { project: "shop", question: "Q7" }, "mel", { port })
  await f.call("notices.change", { about: [] }, "olive")
  await remind()
  expect(called).toEqual([["olive", `Mel reminds you: "Which licence?" still waits for your decision.`]])
  f.clock.at += HOUR
  const refused = await remind().catch((error: { code: string; retry: number }) => error)
  expect(refused).toMatchObject({ code: "slow-down", retry: 3 * 3600 })
  f.clock.at += 3 * HOUR
  await f.call("notices.change", { quietFrom: "00:00", quietTo: "23:59" }, "olive")
  await remind()
  expect(called).toHaveLength(1)
  expect(await list("olive")).toHaveLength(2)
  expect(await code(f.call("questions.remind", { project: "shop", question: "Q7" }, "vic", { port }))).toBe("role")
})

test("the factory knows since when somebody has not looked", async () => {
  expect((await f.door("GET", "/api/looked", { as: "mel" })).body).toEqual({ at: null })
  expect((await f.door("GET", "/api/workstreams/shop/since", { as: "mel" })).body.from).toBe(T0 - 24 * HOUR)
  expect((await f.door("POST", "/api/looked", { as: "mel", body: { workstream: "shop" } })).body).toEqual({ at: T0 })
  f.clock.at += HOUR
  expect((await f.door("GET", "/api/workstreams/shop/since", { as: "mel" })).body.from).toBe(T0)
  expect((await f.door("GET", "/api/looked?workstream=books", { as: "mel" })).body).toEqual({ at: null })
  // Closing the last screen counts as having looked, and nobody looks back in time.
  const one = await follow(f, "mel"), two = await follow(f, "mel")
  await one.until("summary"); await two.until("summary")
  one.close(); await Bun.sleep(30)
  expect(f.notices.lookedAt("mel", "books")).toBeNull()
  two.close(); await Bun.sleep(30)
  expect([f.notices.lookedAt("mel", "books"), f.notices.lookedAt("mel", "shop"), f.notices.lookedAt("vic", null)]).toEqual([T0 + HOUR, T0 + HOUR, null])
  f.notices.look("mel", null, T0)
  expect(f.notices.lookedAt("mel", null)).toBe(T0 + HOUR)
  expect((await f.door("POST", "/api/looked", { as: "mel", body: { workstream: "nothing" } })).body.code).toBe("not-found")
})

test("a finished goal is told once, and only while it is news", () => {
  const tell = goalNews({ notices: f.notices, name: () => "Garden shop", now: () => f.clock.at }), goal = (id: string, state: string) => ({ id, state, title: `Goal  ${id}`, created: T0 - 48 * HOUR }), task = (of: string, updated: number) => ({ goal: of, updated })
  const snapshot = { goals: [goal("G1", "running"), goal("G2", "done"), goal("G3", "done_with_exceptions"), goal("G4", "done")], tasks: [task("G2", T0), task("G3", T0 - HOUR), task("G4", T0 - 30 * HOUR)] } as unknown as EngineSnapshot
  tell("shop", snapshot)
  tell("shop", snapshot)
  // Another run of the service finds the same goals.
  goalNews({ notices: f.notices, name: () => "Garden shop", now: () => f.clock.at })("shop", snapshot)
  expect(called.filter(([who]) => who === "vic").map(([, says]) => says)).toEqual(['"Goal G2" is done in "Garden shop".', '"Goal G3" is finished in "Garden shop", but not all of it was reached. The goal says what is missing.'])
})

test("putting a question away and saying that you looked are calls as well, and count for one person alone", async () => {
  f.store.upsertAttention(question("shop:q:Q9:ab12"))
  expect(await f.call("questions.put_aside", { project: "shop", question: "Q9" }, "olive")).toEqual({ ok: true })
  expect([f.notices.asideOf("olive", "shop:q:Q9:ab12"), f.notices.asideOf("vic", "shop:q:Q9:ab12")]).toEqual([{ until: null }, null])
  expect(await f.call("questions.take_back", { project: "shop", question: "Q9" }, "olive")).toEqual({ ok: true })
  expect(f.notices.asideOf("olive", "shop:q:Q9:ab12")).toBeNull()
  expect(await code(f.call("questions.put_aside", { project: "shop", question: "Q10" }, "olive"))).toBe("not-now")
  expect(await f.call("me.looked", { project: "shop" }, "vic")).toEqual({ at: null })
  expect(await f.call("me.look", { project: "shop" }, "vic")).toEqual({ at: f.clock.at })
  expect([await f.call("me.looked", { project: "shop" }, "vic"), await f.call("me.looked", { project: "books" }, "vic")]).toEqual([{ at: f.clock.at }, { at: null }])
})

test("an open screen hears a notice when it asked for them, and nothing unknown when it did not", async () => {
  const asks = await follow(f, "vic", "?scope=summary&with=notices"), not = await follow(f, "vic", "?scope=summary")
  await asks.until("summary"); await not.until("summary")
  f.notices.tell(done("G1"))
  expect(await asks.next()).toMatchObject({ type: "notice", notice: { says: "The goal G1 is done.", about: { kind: "goal", id: "G1" } } })
  await expect(not.next(200)).rejects.toThrow("said nothing")
  asks.close(); not.close()
})

test("somebody who left is told nothing, and what they had chosen is gone", async () => {
  await f.call("notices.change", { quietFrom: "00:00", quietTo: "23:59" }, "mel")
  f.notices.tell(done("G1"))
  await f.call("people.remove", { person: "mel" }, "olive")
  f.clock.at = Date.parse("2026-01-15T22:59:30Z")
  f.notices.tick()
  f.notices.tell(done("G2"))
  expect(called.filter(([who]) => who === "mel")).toEqual([])
  expect(f.store.sql.all("SELECT * FROM notice_choice WHERE person='mel'")).toEqual([])
})
