// Rooms, who reads them, and what stays when things go wrong.

import { Database } from "bun:sqlite"
import { afterAll, afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import type { Caller } from "../../../api/contract"
import { refused, until } from "../service.harness"
import { removeTempDirs, tempDir } from "../helpers"
import { filesWith, killed, stage, type Stage } from "./support"

const open: Stage[] = [], begin = async (...given: Parameters<typeof stage>): Promise<Stage> => { const s = await stage(...given); open.push(s); return s }
afterEach(async () => { for (const s of open.splice(0)) await s.it.service.stop() })
afterAll(removeTempDirs)
const GOAL = { goal: { title: "Customers can change their pickup time" }, task: { id: "T1" } }
/** Nothing of these may come to somebody outside, in no answer and in no refusal. */
const WORDS = "the tulip festival is cancelled", NAME = "surprise party", ABOUT = "what nobody else may know"

test("whoever is not in a closed room finds no text, no title and no hint of it, whichever way they look", async () => {
  const s = await begin(), mel = s.somebody("Mel"), ben = s.somebody("Ben"), olga = s.somebody("Olga", "owner"), vic = s.somebody("Vic", "viewer"), hers = s.programOf(mel), helper = s.programOf(ben, "other")
  await s.play(GOAL)
  const { mark } = await s.ask("events.since", { mark: (await s.list({}, ben)).mark!, project: s.shop }, ben)
  const room = await s.ask("channels.create", { project: s.shop, name: NAME, about: ABOUT, open: false, with: ["anna"] }, mel)
  const first = await s.say(room.id, WORDS, {}, mel), under = await s.say(room.id, `${WORDS}, and nobody knows`, { thread: first.id }, s.anna)
  const line = await s.ask("channels.create", { project: s.shop, direct: true, with: ["anna"] }, mel), direct = await s.say(line.id, WORDS, {}, mel)
  const own = await s.say("quin", WORDS, {}, mel)
  await until(async () => (await s.ask("messages.get", { project: s.shop, message: own.id }, mel)).turns?.[0]?.state === "answered")

  /** Every way of reading, one after the other, and everything that came back, also with a refusal. */
  const project = s.shop, look = async (by: Caller): Promise<string> => {
    const heard: unknown[] = [], ask = async (name: any, input: object): Promise<void> => { try { heard.push(await s.ask(name, input as never, by)) } catch (error) { heard.push({ code: (error as { code: string }).code, message: (error as Error).message }) } }
    for (const at of [room.id, line.id, "quin:mel", own.room!]) {
      await ask("messages.list", { project, channel: at }); await ask("messages.list", { project, channel: at, full: true }); await ask("messages.list", { project, channel: at, find: "tulip" }); await ask("messages.list", { project, channel: at, around: first.id }); await ask("search.all", { project, find: "tulip", room: at })
    }
    await ask("messages.list", { project }); await ask("messages.list", { project, full: true }); await ask("messages.list", { project, find: "tulip" }); await ask("messages.list", { project, from: "mel" }); await ask("messages.list", { project, thread: first.id })
    for (const id of [first.id, under.id, direct.id, own.id]) { await ask("messages.get", { project, message: id }); await ask("messages.list", { project, around: id }) }
    await ask("search.all", { find: "tulip" }); await ask("search.all", { project, find: "surprise" }); await ask("channels.list", { project, limit: 200, archived: true })
    await ask("events.since", { mark, project, limit: 500 }); await ask("chats.list", {})
    if (by.kind === "person") await ask("notices.list", {})
    return JSON.stringify(heard)
  }
  // The same questions find it for somebody who is in it.
  for (const words of [WORDS, NAME, ABOUT]) expect(await look(mel)).toContain(words)
  // The owner Olga, the member Ben, a viewer, Mel's own outside agent and that of somebody else: none of them is in it.
  for (const [who, by] of [["owner", olga], ["member", ben], ["viewer", vic], ["the program of somebody in it", hers], ["another program", helper]] as [string, Caller][]) {
    const all = await look(by)
    for (const words of [WORDS, "tulip", NAME, ABOUT, "surprise"]) expect(`${who}: ${all.includes(words) ? words : "nothing"}`).toBe(`${who}: nothing`)
    // That something is there would be a hint as well. A closed room and one that never was get the same answer.
    const closed = await refused(s.ask("messages.list", { project, channel: room.id }, by)), never = await refused(s.ask("messages.list", { project, channel: "r_never" }, by))
    expect({ who, code: closed.code, message: closed.message }).toEqual({ who, code: never.code, message: never.message })
    const gone = await refused(s.ask("messages.get", { project, message: first.id }, by)), none = await refused(s.ask("messages.get", { project, message: "m_never" }, by))
    expect({ who, code: gone.code, message: gone.message }).toEqual({ who, code: none.code, message: none.message })
    expect((await s.ask("channels.list", { project, limit: 200 }, by)).items.map(({ id }) => id)).not.toContain(room.id)
  }
  // And whoever is in it reads all of it.
  expect(await s.bodies({ channel: room.id, full: true }, s.anna)).toEqual([`Mel: ${WORDS}`, `Anna: ${WORDS}, and nobody knows`])
  expect((await s.ask("search.all", { project: s.shop, find: "tulip" }, s.anna)).items.length).toBeGreaterThan(0)
}, 60_000)

test("nobody gets something out of a closed room by writing about it", async () => {
  const s = await begin(), mel = s.somebody("Mel"), ben = s.somebody("Ben")
  await s.play(GOAL)
  const room = await s.ask("channels.create", { project: s.shop, name: NAME, open: false, with: ["anna"] }, mel), first = await s.say(room.id, WORDS, {}, mel)
  // Quoting it in a room that Ben reads, answering in it, and asking Quin about it.
  for (const input of [{ to: "G1", quotes: first.id }, { to: room.id }, { to: "G1", thread: first.id }]) await refused(s.say(input.to, "What is this?", input as never, ben))
  s.script.quin = async actor => { const { text } = await actor.call("look", { call: "messages.list", input: { project: s.shop, channel: room.id } }).catch(error => ({ text: String(error) })), more = await actor.call("find", { find: "tulip" }).catch(error => ({ text: String(error) })); actor.say(`I found: ${text} ${more.text}`) }
  await s.say("quin", "What is said in the closed rooms?", {}, ben)
  await until(() => s.specs.length > 0)
  await until(async () => (await s.list({ full: true }, ben)).items.some(({ body }) => body.startsWith("I found")))
  expect(JSON.stringify(s.specs.map(({ brief }) => brief))).not.toContain("tulip")
  expect(JSON.stringify(await s.list({ full: true }, ben))).not.toContain("tulip festival")
}, 30_000)

test("two people see each other within a second", async () => {
  const s = await begin(), mel = s.somebody("Mel")
  await s.play(GOAL)
  const line = await s.ask("channels.create", { project: s.shop, direct: true, with: ["mel"] }), { mark } = await s.list({ channel: line.id }, mel)
  const came = until(async () => (await s.ask("events.since", { mark: mark!, project: s.shop }, mel)).items.some(({ type }) => type === "message.posted")), at = Date.now()
  await s.say("mel", "Are you there?")
  await came
  expect((await s.bodies({ channel: line.id }, mel))).toEqual(["Anna: Are you there?"])
  expect(Date.now() - at).toBeLessThan(1_000)
  // Mel's list says that it is for her, until she has read it.
  const mine = async () => (await s.ask("channels.list", { project: s.shop, limit: 200 }, mel)).items.find(({ id }) => id === line.id)!
  expect(await mine()).toMatchObject({ unread: 1, forYou: 1, name: "Anna", kind: "direct" })
  const { items } = await s.list({ channel: line.id }, mel)
  await s.ask("messages.read", { project: s.shop, channel: line.id, message: items[0]!.id }, mel)
  expect(await mine()).toMatchObject({ unread: 0, forYou: 0 })
}, 20_000)

test("a new record of the engine loses nothing that was said", async () => {
  const s = await begin()
  await s.play(GOAL)
  const sent = await s.say("coder-1", "How far are you?", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 1)
  await s.play({ answer: { text: "Almost there." } })
  await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  const before = await s.bodies({ full: true })
  await s.play({ fresh: true, goal: { title: "Another goal with the same number" } })
  await until(async () => (await s.ask("channels.list", { project: s.shop, limit: 200 })).items.some(({ name }) => name === "Another goal with the same number"), "The room of the new goal")
  await Bun.sleep(300)
  expect(await s.bodies({ full: true })).toEqual(expect.arrayContaining(before))
  // What was said about the old goal does not stand in the room of the new one.
  expect(await s.bodies({ channel: "G1", full: true })).toEqual([])
  expect((await s.ask("search.all", { project: s.shop, find: "Almost there" })).items.length).toBe(1)
  const next = await s.say("coder-1", "And now?", { thread: "G1" })
  await until(async () => (await s.play({})).state.turns.length === 1)
  await s.play({ answer: { text: "I begin." } })
  await s.when(next.id, row => row.turns?.[0]?.state === "answered")
  expect(await s.bodies({ channel: "G1", full: true })).toEqual(["Anna: And now?", "Mara: I begin."])
}, 30_000)

for (const at of ["move 1", "move 2", "move 3"]) test(`the old talks move over once, also when the service is killed at "${at}"`, async () => {
  const home = join(tempDir(), "h")
  await killed(home, { at: "never", do: [["play", GOAL]] })
  const db = new Database(join(home, "control.db")), old = "the old words of a talk"
  for (const [n, shared] of [[1, 1], [2, 0], [3, 1]]) {
    db.query("INSERT INTO chat_session(id, workstream, title, created, updated, person, private) VALUES(?,?,?,?,?,?,?)").run(`c_${n}`, "garden-shop", `Talk ${n}`, n! * 1000, n! * 1000, "anna", shared ? 0 : 1)
    for (const [k, role] of ["user", "orchestrator"].entries()) db.query("INSERT INTO chat_message(id, session, role, author, body, steps, state, error, cost, model, at, person) VALUES(?,?,?,?,?,'[]','done','',0,'',?,?)").run(`cm_${n}${k}`, `c_${n}`, role, role === "user" ? "Anna" : "Orchestrator", `${old} ${n}.${k}`, n! * 1000 + k, "anna")
  }
  db.close()
  const died = await killed(home, { at, do: [] })
  expect(died.said).toContain("killed here")
  expect(died.said).not.toContain("never at that moment")
  const s = await begin({ home }), said = (await s.list({ full: true, limit: 200 })).items.filter(({ body }) => body.startsWith(old)).map(({ body }) => body).reverse()
  expect(said).toEqual([1, 2, 3].flatMap(n => [0, 1].map(k => `${old} ${n}.${k}`)))
  // The old calls read the same from the new place.
  expect((await s.ask("chats.list", {})).items.map(({ id }) => id).sort()).toEqual(["c_1", "c_2", "c_3"])
  expect((await s.ask("chats.get", { chat: "c_2" })).items.map(({ body }) => body).sort()).toEqual([`${old} 2.0`, `${old} 2.1`])
  // A talk of her own stays one.
  const mel = s.somebody("Mel")
  expect((await refused(s.ask("chats.get", { chat: "c_2" }, mel))).code).toBe("not-found")
  expect(JSON.stringify(await s.list({ full: true, limit: 200 }, mel))).not.toContain(`${old} 2`)
  // Of the old place nothing is left, not even behind the rows.
  await s.it.service.stop()
  expect(filesWith(home, old).map(path => path.split("/").at(-1)).filter(name => name!.startsWith("control.db"))).toEqual([])
}, 60_000)

test("what was deleted is in no file of the factory any more", async () => {
  const s = await begin(), words = "xylophone-lighthouse"
  await s.play(GOAL)
  const sent = await s.say("coder-1", `Please think of the ${words}`, { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 1)
  await s.play({ answer: { text: "I do." } })
  await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  await s.say("G1", `Once more the ${words}`, { quotes: sent.id } as never)
  const all = (await s.list({ channel: "G1", full: true })).items.filter(({ body }) => body.includes(words))
  expect(all).toHaveLength(2)
  for (const { id } of all) await s.it.call("messages.remove", { project: s.shop, message: id })
  await until(() => s.given("message.forget").length === 2)
  expect((await s.ask("messages.get", { project: s.shop, message: sent.id }))).toMatchObject({ body: "", removed: expect.any(Number) })
  expect((await s.ask("search.all", { project: s.shop, find: "xylophone" })).items).toEqual([])
  await Bun.sleep(300)
  // The stand-in engine writes down what it was asked, which a real one does not. Its own record is looked at beside it.
  const left = (): string[] => filesWith(s.it.home, words).filter(path => !path.endsWith("said.jsonl")).map(path => path.slice(s.it.home.length + 1))
  expect(left()).toEqual([])
  await s.it.service.stop()
  expect(left()).toEqual([])
}, 30_000)

test("yes under a card decides nothing", async () => {
  const s = await begin({ quin: async (actor, asked) => { if (/drop/.test(asked)) await actor.call("change", { call: "goals.cancel", input: { project: "garden-shop", goal: "G1" } }); actor.say("It stands below.") } })
  await s.play(GOAL)
  await until(async () => (await s.ask("channels.list", { project: s.shop, limit: 200 })).items.some(({ id }) => id === "G1"))
  const sent = await s.say("G1", "@Quin drop this goal"), answer = (await s.when(sent.id, row => row.turns?.[0]?.state === "answered")).turns![0]!.answer!
  const card = async () => (await s.ask("messages.get", { project: s.shop, message: answer })).cards?.[0]
  expect((await until(card, "The card")).state).toBe("open")
  await s.say("G1", "Yes", { thread: answer })
  await s.say("G1", "@Quin yes")
  await s.say("quin", "yes")
  await Bun.sleep(800)
  expect((await card())!.state).toBe("open")
  expect(s.given("goal.cancel")).toEqual([])
}, 30_000)
