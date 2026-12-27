// Writing to a colleague and getting an answer.

import { afterAll, afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import { refused, until } from "../service.harness"
import { removeTempDirs, tempDir } from "../helpers"
import { filesWith, killed, stage, type Stage } from "./support"

const open: Stage[] = [], begin = async (...given: Parameters<typeof stage>): Promise<Stage> => { const s = await stage(...given); open.push(s); return s }
afterEach(async () => { for (const s of open.splice(0)) await s.it.service.stop() })
afterAll(removeTempDirs)
const GOAL = { goal: { title: "Customers can change their pickup time" }, task: { id: "T1" } }

test("a colleague is asked in the room of a goal and answers there by name", async () => {
  const s = await begin()
  await s.play(GOAL)
  const sent = await s.say("mara", "How far are you?", { thread: "G1" })
  expect(sent).toMatchObject({ channel: "G1", from: { kind: "person", id: "anna", name: "Anna" }, to: ["coder-1"], body: "How far are you?", turns: [{ who: { id: "coder-1", name: "Mara" }, state: "waits" }] })
  await s.line(sent.id, "Mara reads this at the next step.")
  await s.play({ state: "read" })
  const [read] = (await s.when(sent.id, row => row.turns?.[0]?.state === "read")).turns!
  expect(read!.says).toMatch(/^Read by Mara, \d\d:\d\d$/)
  await s.play({ answer: { text: "The mail goes out with the new time.", asks: [], attempt: 7 } })
  const { turns } = await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  expect(turns![0]).toMatchObject({ says: "", again: false })
  const answer = await s.ask("messages.get", { project: s.shop, message: turns![0]!.answer! })
  expect(answer).toMatchObject({ from: { kind: "agent", id: "coder-1", name: "Mara" }, body: "The mail goes out with the new time.", channel: "G1", to: ["anna"] })
  // What was given to the engine: who asks, where, and nothing twice.
  const [delivery, ...more] = s.given("turn.deliver")
  expect(more).toEqual([])
  expect(delivery).toMatchObject({ to: "coder-1", person: { id: "anna", name: "Anna", is: "person", for: null, role: "owner" }, room: { id: "G1", open: true }, goal: "G1", task: null, items: [{ id: sent.id, words: "How far are you?" }], thread: [], more: 0 })
  // The events hold no words.
  expect(JSON.stringify(s.told)).not.toContain("How far are you?")
  expect(JSON.stringify(s.told)).not.toContain("The mail goes out")
  expect(s.told.map(({ type }) => type)).toEqual(expect.arrayContaining(["message.posted", "turn.changed"]))
}, 20_000)

test("what is said while an answer is on its way belongs to the same turn, and the answer from the record says from when it is", async () => {
  const s = await begin()
  await s.play(GOAL)
  const first = await s.say("coder-1", "Can the mail be green?", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 1)
  const second = await s.say("coder-1", "I mean the button", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 2)
  expect(second.turns![0]!.id).toBe(first.turns![0]!.id)
  expect(s.given("turn.deliver")[1].items.map(({ words }: any) => words)).toEqual(["Can the mail be green?", "I mean the button"])
  const asOf = Date.now() - 60_000
  await s.play({ answer: { text: "There is only a link in it now.", asOf } })
  const { turns } = await s.when(second.id, row => row.turns?.[0]?.state === "answered")
  expect((await s.ask("messages.get", { project: s.shop, message: turns![0]!.answer! })).record).toMatchObject({ asOf, says: expect.stringMatching(/^This is from Mara's record, as of \d\d:\d\d\.$/) })
  // A message that came too late for the answer is a turn of its own.
  const third = await s.say("coder-1", "And the footer?", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 3)
  const fourth = await s.say("coder-1", "And the header?", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 4)
  await s.play({ answer: { text: "The footer stays.", has: [third.id] } })
  const later = await s.when(fourth.id, row => row.turns?.[0]?.id !== third.turns![0]!.id)
  expect(later.turns![0]).toMatchObject({ state: "waits" })
  await until(() => s.given("turn.deliver").at(-1).turn === later.turns![0]!.id)
}, 20_000)

for (const at of ["before turn.deliver", "after turn.deliver"]) test(`the service is killed ${at}: the message arrives once`, async () => {
  const home = join(tempDir(), "h"), made = await killed(home, { at: "never", do: [["play", GOAL]] })
  expect(made.said).toContain("killed here")
  const died = await killed(home, { at, do: [["say", "coder-1", "Are you there?", { thread: "G1" }]] })
  expect(died.signal).toBe("SIGKILL")
  expect(died.said).toContain("killed here")
  expect(died.said).not.toContain("never at that moment")
  const s = await begin({ home }), { items } = await s.list({ channel: "G1" })
  expect(items.map(({ body }) => body)).toEqual(["Are you there?"])
  await until(async () => (await s.play({})).state.turns.length === 1, "The delivery")
  await Bun.sleep(300)
  const { state } = await s.play({ answer: { text: "Yes." } })
  expect(state.turns).toHaveLength(1)
  expect(state.turns[0].has).toEqual([items[0]!.id])
  await s.when(items[0]!.id, row => row.turns?.[0]?.state === "answered")
  expect(await s.bodies({ channel: "G1" })).toEqual(["Anna: Are you there?", "Mara: Yes."])
}, 60_000)

test("the engine is away: the line says so, and the answer comes when it is back", async () => {
  const s = await begin()
  await s.play(GOAL)
  await until(async () => (await s.ask("channels.list", { project: s.shop })).items.some(({ id }) => id === "G1"))
  s.it.does(s.shop, "silent")
  await until(() => s.it.service.engines.view(s.shop)?.is !== "up", "The silence")
  const sent = await s.say("coder-1", "Are you there?", { thread: "G1" })
  await s.line(sent.id, "The factory's engine does not answer.")
  s.it.does(s.shop, "")
  await until(async () => { try { return (await s.play({})).state.turns.length === 1 } catch { return false } }, "The delivery", 15_000)
  await s.play({ answer: { text: "Back again." } })
  await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  expect(await s.bodies({ channel: "G1" })).toEqual(["Anna: Are you there?", "Mara: Back again."])
}, 40_000)

test("an engine from before carries no messages: Quin answers and says that he does", async () => {
  const s = await begin()
  await s.play(GOAL)
  s.it.does(s.shop, "older")
  await until(() => s.it.service.engines.view(s.shop)?.snapshot?.can === undefined)
  const sent = await s.say("coder-1", "How far are you?", { thread: "G1" })
  await s.line(sent.id, "Quin answers, because this factory's engine cannot carry messages yet.")
  await until(async () => (await s.bodies({ channel: "G1" })).length === 2)
  expect(await s.bodies({ channel: "G1" })).toEqual(["Anna: How far are you?", "Quin: I look after that."])
  expect(s.given("turn.deliver")).toEqual([])
}, 20_000)

test("a viewer writes nothing, and a program writes as itself", async () => {
  const s = await begin(), vic = s.somebody("Vic", "viewer"), helper = s.programOf(s.anna)
  await s.play(GOAL)
  expect((await refused(s.say("G1", "Hello", {}, vic))).code).toBe("role")
  expect(await s.bodies({ channel: "G1" }, vic)).toEqual([])
  const sent = await s.say("coder-1", "How far are you?", { thread: "G1" }, helper)
  expect(sent.from).toMatchObject({ kind: "program", id: "p_helper", name: "helper program", for: "Anna" })
  // Nothing in a call says who writes.
  expect((await refused(s.ask("messages.post", { project: s.shop, to: "G1", text: "I am Anna", from: "anna" } as never, helper))).message).toContain("wrongly")
  await until(() => s.given("turn.deliver").length === 1)
  expect(s.given("turn.deliver")[0].person).toMatchObject({ id: "p_helper.for.anna", is: "program", for: "Anna", name: "helper program" })
  // It cannot change or delete what its person wrote.
  const hers = await s.say("G1", "Mine")
  expect((await refused(s.ask("messages.change", { project: s.shop, message: hers.id, text: "Not mine" }, helper))).code).toBe("role")
  expect((await refused(s.ask("messages.remove", { project: s.shop, message: hers.id }, helper))).code).not.toBe("")
  expect((await s.ask("messages.get", { project: s.shop, message: hers.id })).body).toBe("Mine")
}, 20_000)

test("one name everywhere: in the engine, in the catalogue and in a talk, also after a new start and with one seat more", async () => {
  const s = await begin()
  await s.play({ ...GOAL, attempt: { seat: "coder-1" } })
  const names = async () => {
    const agents = Object.fromEntries((await s.ask("agents.list", { project: s.shop })).items.map(({ id, name }) => [id, name])), rooms = Object.fromEntries((await s.ask("channels.list", { project: s.shop, limit: 200 })).items.filter(({ kind }) => kind === "colleague").map(({ id, name }) => [id, name]))
    return { agents, rooms, engine: (await s.play({})).state.names as Record<string, string> }
  }
  const first = await until(async () => { const now = await names(); return now.agents["coder-1"] && now.engine["coder-1"] ? now : null })
  expect(first.agents["coder-1"]).toBe("Mara")
  expect(first.engine["coder-1"]).toBe("Mara")
  expect(first.rooms["coder-1"]).toBe("Mara")
  await s.play({ attempt: { seat: "coder-3" } })
  const second = await until(async () => { const now = await names(); return now.engine["coder-3"] ? now : null }, "The name of the third")
  expect(second.agents["coder-3"]).toBe(second.engine["coder-3"]!)
  expect(second.rooms["coder-3"]).toBe(second.engine["coder-3"]!)
  expect(new Set(Object.values(second.engine)).size).toBe(Object.keys(second.engine).length)
  await s.it.again()
  await s.it.up(s.shop)
  const third = await until(async () => { const now = await names().catch(() => null); return now?.agents["coder-3"] ? now : null })
  expect(third).toEqual(second)
  // The same in what api/ says of an attempt.
  expect((await s.ask("attempts.list", { project: s.shop })).items.map(({ agent }: any) => agent?.name ?? agent).join()).not.toContain("Coder")
}, 40_000)

test("what looks like a password is not kept", async () => {
  const s = await begin(), secret = "Tuinhek-9471!"
  await s.play(GOAL)
  const no = await refused(s.say("coder-1", `The password is ${secret}`, { thread: "G1" }))
  expect(no).toMatchObject({ code: "refused", message: "This looks like a password. Put it in the safe instead?" })
  const sent = await s.say("coder-1", "How far are you?", { thread: "G1" })
  await until(() => s.given("turn.deliver").length === 1)
  await s.play({ answer: { text: `I found it: the password is ${secret}` } })
  await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  expect((await s.bodies({ channel: "G1" })).at(-1)).toBe("Mara: (This looked like a password or a key, so it was not kept.)")
  // The engine is a stand-in and keeps what it was given. Nothing of the service does.
  expect(filesWith(s.it.home, secret).filter(path => !path.includes("/engines/"))).toEqual([])
}, 20_000)

test("a call that is made twice says it once", async () => {
  const s = await begin()
  await s.play(GOAL)
  const [first, second] = [await s.say("G1", "@Mara, how far are you?", {}, s.anna, "key-00001"), await s.say("G1", "@Mara, how far are you?", {}, s.anna, "key-00001")]
  expect(second.id).toBe(first.id)
  expect((await s.list({ channel: "G1" })).items).toHaveLength(1)
}, 20_000)
