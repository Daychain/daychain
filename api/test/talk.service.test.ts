// The calls of talk.test.ts on the whole service, over HTTP, with sign-ins that it gave out itself: people in three roles, and a program that one of
// them let in. Only the engine is played (server/test/messages/engine.ts): the test says what a colleague answers. No model runs.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { removeTempDirs } from "../../server/test/helpers"
import { stage, type Stage } from "../../server/test/messages/support"
import { FIRST_GRANT, type Client, type Role, type SignIn } from "../contract"
import type { Name } from "../operations"
import { makeClient } from "../src/client"

const WORD = "seven yellow boats sail", clients: Client[] = []
let s: Stage, project = "", anna: Client, ben: Client, vera: Client, bens: Client, looks: Client
const as = (signIn: SignIn): Client => { const client = makeClient({ where: "the service", fetch: (path, init) => fetch(`${s.it.service.url}${path}`, init), close() {} }, signIn); clients.push(client); return client }
function person(name: string, role: Role): Client {
  const { book } = s.it.service.people, { id } = book.people().find(one => one.name === name) ?? book.add(name, role)
  return as({ kind: "person", token: book.addDevice(id, { name: `Laptop of ${name}`, surface: "desktop", way: "here", login: null }, null).token })
}
/** Let in as people do it: with their word. */
async function programOf(client: Client, name: string, may: string[]): Promise<Client> {
  const { days: _, ...first } = FIRST_GRANT, asked = await client.any("programs.create", { kind: "script", name, grant: { ...first, may, projects: null, ends: Date.now() + 86_400_000 } } as never)
  if (asked.got !== "ask") throw new Error(`A program was let in without a proof: ${JSON.stringify(asked)}`)
  const { result } = await client.call("asks.settle", { ask: asked.ask.code, seen: asked.ask.seen, yes: true, proof: { kind: "word", answer: WORD } })
  return as({ kind: "program", token: (result as { token: string }).token })
}
beforeAll(async () => {
  s = await stage(); project = s.shop
  await s.play({ goal: { title: "Customers can change their pickup time" }, task: { id: "T1" }, attempt: { seat: "coder-1" } })
  anna = person("Anna", "owner"); ben = person("Ben", "member"); vera = person("Vera", "viewer")
  await ben.call("proofs.add", { kind: "word", name: "My word", answer: WORD })
  bens = await programOf(ben, "Bens helper", ["look", "work"]); looks = await programOf(ben, "Bens window", ["look"])
}, 60_000)
afterAll(async () => { for (const client of clients) client.close(); await s?.it.service.stop(); removeTempDirs() })
const data = (client: Client, name: Name, input: object = {}): Promise<any> => client.call(name, { project, ...input } as never)
const refusal = async (client: Client, name: Name, input: object): Promise<string> => { const answer = await client.any(name, { project, ...input } as never); return answer.got === "problem" ? `${answer.problem.code}: ${answer.problem.detail}` : answer.got }

test("a question to Mara by name, her answer in the same wait, and what became of the wish in it", async () => {
  const asked = await data(anna, "messages.post", { to: "mara", text: "Can the button be green?" })
  expect(asked).toMatchObject({ to: ["coder-1"], room: "coder-1", from: { kind: "person", name: "Anna" }, turns: [{ who: { name: "Mara" } }] })
  await s.line(asked.id, "Mara reads this at the next step.")
  expect(await data(anna, "events.wait", { of: asked.id, seconds: 1 })).toMatchObject({ reached: false, state: "waiting", words: "Mara reads this at the next step." })
  const waits = data(anna, "events.wait", { of: asked.id, seconds: 20 })
  await s.play({ to: "coder-1", answer: { text: "The mail has a link now. I passed it on.", asks: [{ kind: "pass_on", line: "a green button in the mail" }] } })
  const { reached, state, now } = await waits, { wish } = now.answers[0]
  expect([reached, state, now.answers[0].body, now.answers[0].from.name, wish.line]).toEqual([true, "done", "The mail has a link now. I passed it on.", "Mara", "a green button in the mail"])
  // The wish has an id of its own, and the message is found by it.
  expect((await data(anna, "messages.get", { message: wish.id })).id).toBe(now.answers[0].id)
}, 30_000)

test("a line between two people is not there for an owner beside it, nor for the program of one of them, on any way", async () => {
  const { mark } = await data(anna, "projects.status"), { id, room } = await data(ben, "messages.post", { to: "Vera", text: "Between us." }), message = "m_01AAAAAAAAAAAAAAAAAAAAAAAA", other = "r_01AAAAAAAAAAAAAAAAAAAAAAAA"
  expect((await data(vera, "messages.get", { message: id })).body).toBe("Between us.")
  for (const client of [anna, bens]) {
    // One that is closed and one that never was sound the same.
    for (const [name, field, closed, never, more] of [["messages.get", "message", id, message, {}], ["messages.list", "around", id, message, {}], ["messages.list", "channel", room, other, {}], ["messages.list", "thread", id, message, {}],
      ["messages.post", "to", room, other, { text: "x" }], ["events.wait", "of", id, message, { seconds: 1 }], ["events.wait", "of", `room:${room}`, `room:${other}`, { seconds: 1 }], ["channels.join", "channel", room, other, {}]] as const) {
      const [is, was] = [await refusal(client, name, { [field]: closed, ...more }), await refusal(client, name, { [field]: never, ...more })]
      expect([name, field, is]).toEqual([name, field, was]); expect([name, field, is.split(":")[0]]).toEqual([name, field, "not-found"])
    }
    for (const seen of [await data(client, "messages.list"), await data(client, "messages.list", { find: "Between" }), await data(client, "channels.list"), await data(client, "events.since", { mark })]) { expect(JSON.stringify(seen)).not.toContain(room); expect(JSON.stringify(seen)).not.toContain(id) }
  }
  expect(JSON.stringify(await data(vera, "events.since", { mark }))).toContain(id)
}, 30_000)

test("a program writes under its own name for its person, and nobody does more than they may", async () => {
  const said = await data(bens, "messages.post", { to: "Mara", text: "How far is it?" })
  expect(said.from).toMatchObject({ kind: "program", name: "Bens helper", for: "Ben" })
  await s.line(said.id, "Mara reads this at the next step.")
  expect(s.given("turn.deliver").at(-1).person).toMatchObject({ is: "program", name: "Bens helper", for: "Ben", role: "member" })
  await s.play({ to: "coder-1", answer: { text: "Half of it is there." } })
  expect((await data(bens, "events.wait", { of: said.id, seconds: 10 })).now.answers[0].body).toBe("Half of it is there.")
  expect(await refusal(looks, "messages.post", { to: "mara", text: "x" })).toStartWith("not-allowed: ")
  expect(await refusal(vera, "messages.post", { to: "mara", text: "x" })).toStartWith("role: ")
  // It reads the rooms that everybody reads, and nobody's talk with Quin.
  const own = await data(ben, "messages.post", { to: "quin", text: "What waits for me?" })
  expect(await refusal(bens, "messages.get", { message: own.id })).toStartWith("not-found: ")
  expect(await refusal(anna, "messages.get", { message: own.id })).toStartWith("not-found: ")
}, 30_000)

test("a room is followed from its mark on, and what was for people is not told twice", async () => {
  const { mark } = await data(anna, "projects.status"), follows = data(anna, "events.wait", { of: "room:everyone", after: mark, seconds: 20 })
  await data(ben, "messages.post", { to: "everyone", text: "The shop opens on Monday." })
  expect(await follows).toMatchObject({ reached: true, state: "changed", words: 'Ben: "The shop opens on Monday."' })
}, 30_000)
