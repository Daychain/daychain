// Messages from outside of the app: by name, waiting for an answer, following a room and a wish. And who hears of what: two people in a closed
// room, an owner beside it, and the programs of all of them.

import { afterAll, beforeAll, expect, test } from "bun:test"
import type { Caller } from "../contract"
import type { Output } from "../operations"
import { DEMO, startStand, type Inner } from "./stand"
import { talking } from "./talking"

let s: Inner
const talk = talking({ project: DEMO, api: () => s.api }), project = DEMO
beforeAll(async () => { s = await startStand({ more: talk.handlers }) })
afterAll(() => s?.stop())
const call = (who: Caller, name: string, input: object) => s.api.call(who, name, { ...(name.startsWith("events.") || name.startsWith("messages.") || name.startsWith("channels.") ? { project } : {}), ...input }, { key: crypto.randomUUID() })
const data = async <T = any>(who: Caller, name: string, input: object): Promise<T> => { const answer = await call(who, name, input); if (answer.got !== "data") throw new Error(`${name}: ${JSON.stringify(answer)}`); return answer.data as T }
const refusal = async (who: Caller, name: string, input: object) => { const answer = await call(who, name, input); return answer.got === "problem" ? { code: answer.problem.code, detail: answer.problem.detail } : answer.got }

test("somebody writes to Mara by her name, and gets the answer in the same call to wait", async () => {
  const eva = s.caller("owner")
  for (const to of ["mara", "Mara", "@mara", "worker-1", " MARA "]) expect((await data(eva, "messages.post", { to, text: "How far are you?" })).to).toEqual(["worker-1"])
  const { id, turns } = await data(eva, "messages.post", { to: "mara", text: "And the second mail?" }), waits = data(eva, "events.wait", { of: id, seconds: 20 }), began = Date.now()
  expect(turns[0].says).toBe("Mara reads this at the next step.")
  setTimeout(() => talk.answer("worker-1", "It goes out with the new time."), 300)
  expect(await waits).toMatchObject({ reached: true, state: "done", words: 'Mara: "It goes out with the new time."', now: { message: { id }, answers: [{ body: "It goes out with the new time." }] } })
  // An event wakes it. Nobody waits for the next look.
  expect(Date.now() - began).toBeLessThan(4_000)
  // What is so already is said at once, and one that nobody answered says how to go on.
  expect((await data(eva, "events.wait", { of: id, seconds: 1 })).reached).toBe(true)
  const { id: other } = await data(eva, "messages.post", { to: "greta", text: "Are you there?" })
  expect(await data(eva, "events.wait", { of: other, seconds: 1 })).toMatchObject({ reached: false, state: "waiting", words: "Greta reads this at the next step." })
  talk.fail()
  expect(await data(eva, "events.wait", { of: other, seconds: 1 })).toMatchObject({ reached: true, state: "failed", words: `Not answered: the model did not reply. Try it once more with: daychain messages:again ${other}` })
  expect((await data(eva, "messages.again", { message: other, to: "Mara" })).turns[0].who.id).toBe("worker-1")
  // Whoever writes a name wrongly hears who there is, and of closed rooms nothing.
  expect(JSON.parse(JSON.stringify(await refusal(eva, "messages.post", { to: "marra", text: "Hello" }))).detail).toStartWith('Nobody and no room here is called "marra". There are: Mara, ')
}, 30_000)
test("a wish is followed until what became of it is done", async () => {
  const eva = s.caller("owner"), { id } = await data(eva, "messages.post", { to: "mara", text: "Can the button be green?" }), answer = talk.answer("worker-1", "I pass that on.", "a green button in the mail"), wish = answer.wish!.id
  expect((await data(eva, "events.wait", { of: id, seconds: 1 })).words).toBe(`Mara: "I pass that on." With Quin: a green button in the mail. Not started. (${wish})`)
  expect((await data(eva, "messages.get", { message: wish })).id).toBe(answer.id)
  expect(await data(eva, "events.wait", { of: wish, seconds: 1 })).toMatchObject({ reached: false, state: "waiting", words: "With Quin: a green button in the mail. Not started." })
  const { items: [task] } = await data(eva, "tasks.list", { project, status: ["done"], limit: 1 })
  talk.wish(wish, { state: "work", became: { kind: "task", id: task.id }, says: "In the work now: a green button in the mail.", back: false })
  const over = await data(eva, "events.wait", { of: wish, seconds: 1 })
  expect(over).toMatchObject({ reached: true, state: "done", now: { task: { id: task.id } } })
  expect(over.words).toStartWith("In the work now: a green button in the mail.\n")
  talk.wish(wish, { state: "declined", became: null, says: "Not done, because the mail has no pictures: a green button in the mail." })
  expect(await data(eva, "events.wait", { of: wish, seconds: 1 })).toMatchObject({ reached: true, state: "failed" })
}, 30_000)
test("a room is followed from a mark on, and nobody is told what they said themselves", async () => {
  const eva = s.caller("owner"), ben = s.caller("member"), { mark } = await data(eva, "messages.list", { channel: "everyone" })
  await data(eva, "messages.post", { to: "everyone", text: "Good morning." })
  await data(ben, "messages.post", { to: "everyone", text: "Hello Eva." })
  const heard = await data(eva, "events.wait", { of: "room:everyone", after: mark, seconds: 2 })
  expect([heard.state, heard.words, heard.now.messages.length]).toEqual(["changed", 'Ben: "Hello Eva."', 1])
  const next = data(eva, "events.wait", { of: "room:everyone", after: heard.mark, seconds: 20 })
  setTimeout(() => { talk.says({ id: "x", name: "Mia" }, "G1", "Elsewhere."); talk.says({ id: "x", name: "Mia" }, "everyone", "Here.") }, 200)
  expect((await next).words).toBe('Mia: "Here."')
  expect(await refusal(eva, "events.wait", { of: "room:nowhere", seconds: 1 })).toMatchObject({ code: "not-found" })
}, 30_000)
test("a closed room is not there for an owner beside it, nor for anybody's program, on any way", async () => {
  // Ben and Vera talk. Anna is the owner.
  const anna = s.caller("owner"), ben = s.caller("member"), vera = s.caller("viewer"), secret = "The surprise is on Friday", { mark } = await data(anna, "messages.list", {})
  const of = await s.programOf("member", { may: ["look", "work"] } as never), owners = await s.programOf("owner", { may: ["look", "work"] } as never)
  const room = talk.line(ben.person.id, vera.person.id), waits = [anna, of.caller, owners.caller].map(who => data(who, "events.wait", { of: "room:everyone", seconds: 3 }))
  const { id } = await data(ben, "messages.post", { to: "Vera", text: secret })
  expect((await data(vera, "messages.get", { message: id })).body).toBe(secret)
  expect((await data(vera, "messages.list", { channel: "ben" })).items.map((one: { id: string }) => one.id)).toEqual([id])
  for (const who of [anna, of.caller, owners.caller]) {
    const nobody = await refusal(who, "messages.get", { message: "m_none" }) as { detail: string }
    expect(nobody as object).toEqual({ code: "not-found", detail: 'There is no message "m_none" here that you can read.' })
    // The same words for one that is there and for one that is not.
    expect(await refusal(who, "messages.get", { message: id })).toEqual({ ...nobody, detail: nobody.detail.replace("m_none", id) } as never)
    expect(await refusal(who, "events.wait", { of: id, seconds: 1 })).toMatchObject({ code: "not-found" })
    expect(await refusal(who, "events.wait", { of: `room:${room.id}`, seconds: 1 })).toEqual(await refusal(who, "events.wait", { of: "room:r_none", seconds: 1 }))
    expect(await refusal(who, "messages.post", { to: room.id, text: "Hello" })).toMatchObject({ code: "not-found" })
    for (const [name, input] of [["messages.list", {}], ["channels.list", {}], ["events.since", { mark }], ["search.all", { find: "surprise" }]] as const) {
      const answer = JSON.stringify(await call(who, name, input))
      for (const word of ["surprise", id, room.id]) expect([name, answer.includes(word) && !(name === "search.all" && word === "surprise")]).toEqual([name, false])
    }
  }
  expect((await Promise.all(waits)).map(({ reached }) => reached)).toEqual([false, false, false])
  expect((await data(vera, "events.since", { mark })).items.map((event: Output<"events.stream">) => [event.type, event.id])).toContainEqual(["message.posted", id])
}, 30_000)
test("a program writes under its own name for its person, and one that may only look does not write", async () => {
  const works = await s.programOf("member", { may: ["look", "work"] } as never), looks = await s.programOf("owner", { may: ["look"] } as never)
  const { id, from } = await data(works.caller, "messages.post", { to: "mara", text: "Which test covers the second mail?" })
  expect(from).toMatchObject({ kind: "program", id: works.caller.program.id, for: "Ben" })
  talk.answer("worker-1", "The one with two changes in a row.")
  expect((await data(works.caller, "events.wait", { of: id, seconds: 1 })).words).toBe('Mara: "The one with two changes in a row."')
  expect(await refusal(looks.caller, "messages.post", { to: "mara", text: "Hello" })).toMatchObject({ code: "not-allowed" })
  expect((await data(looks.caller, "messages.get", { message: id })).id).toBe(id)
  expect(await refusal(s.caller("viewer"), "messages.post", { to: "mara", text: "Hello" })).toMatchObject({ code: "role" })
}, 30_000)
test("nobody is called like the factory, or like Mara with a letter of another alphabet, and no program either", async () => {
  // The second letter of the first one is Cyrillic. A name that is Cyrillic as a whole is a name like any other.
  const looks = "M\u0430ra", whole = "\u041c\u0430\u0440\u0438\u044f"
  for (const name of ["Quin", "quin", "Engine", "The Factory", "Q\u00fcin", looks]) {
    expect(() => s.people.book.add(name, "member")).toThrow(name === looks ? /two alphabets/ : /the service uses itself/)
    const answer = await s.api.call(s.caller("owner"), "programs.create", { kind: "script", name, grant: { role: "member", may: ["look"], projects: null, limits: { usdPerDay: 5, usdPerGoal: null, goalsPerDay: null, callsPerMinute: 60, hours: null }, ends: Date.now() + 86_400_000 } }, { key: crypto.randomUUID() })
    expect([name, answer.got === "problem" && [answer.problem.code, answer.problem.at]]).toEqual([name, ["wrong", "name"]])
  }
  expect(s.people.book.add(whole, "viewer").name).toBe(whole)
}, 30_000)
