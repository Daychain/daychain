// A person writes to a colleague: who answers, when, and with which line. Every row of "All cases" in docs/messages.md, section 4.

import { afterEach, describe, expect, test } from "bun:test"
import type { HarnessProvider } from "../../src/contract"
import { finish, GOOD, rightCode, type Seat } from "../engine/support"
import { createSources } from "../../src/route/sources"
import { parseProfile } from "../../src/core"
import { recipe } from "../engine/support"
import { crewWith, deliveryOf, EVA, type TalkWorld, talkWorld, turnIn, untilAsked, VOICE } from "./support"

let w: TalkWorld
afterEach(() => w?.close())

/** A coder of T1 that works until it was asked something and told what to do with it. */
const asked = (then: (seat: Seat, block: string) => Promise<void>, once: { done: boolean } = { done: false }) => async (seat: Seat): Promise<void> => {
  if (seat.task === "T1" && !once.done) { once.done = true; await then(seat, await untilAsked(seat)) }
  const [path, content] = rightCode(seat.spec_!)
  await seat.call("write", { path, content })
  await finish(seat, "The lines are there.")
}
const seatOn = (task: string, role: string): string => w.engine.read.running().find(attempt => attempt.task === task && attempt.role === role)!.seat

describe("somebody at work", () => {
  test("reads it with her next step, answers in a sentence and goes on with the task", async () => {
    let block = "", after = ""
    w = await talkWorld({ cast: { coder: asked(async (seat, text) => { block = text; after = (await seat.call("answer", { turn: turnIn(text), text: "The greeting with a name is in, the one for a stranger comes next." })).text }) } })
    const goal = await w.goal()
    await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder"))
    const seat = seatOn("T1", "coder"), turn = await w.say(seat, "How far are you?", { task: "T1" })
    expect(["waits", "read"]).toContain(w.turn(turn).state)
    const over = await w.over(turn)
    expect(over).toMatchObject({ state: "answered", to: seat, person: "eva", task: "T1", asks: [], answer: { asOf: null } })
    expect(over.attempt).toBe(w.engine.read.attempts(0).find(attempt => attempt.seat === seat && attempt.task === "T1")!.id)
    expect(over.read! - over.at).toBeGreaterThanOrEqual(3_000)
    expect(w.words(turn)).toBe("The greeting with a name is in, the one for a stranger comes next.")
    // It is part of what her task costs.
    expect(over).not.toHaveProperty("usd")
    expect(block).toContain('Eva (the owner) writes to you. Every line from Eva begins with "Eva>":\nEva> How far are you?\nThat was all of it. Only Eva wrote.')
    expect(await w.ended(goal)).toBe("done")
    expect(after).toContain("Eva reads it now. Go on with your task.")
    expect(w.shorts).toHaveLength(0)
    // What was said stands in the thread of the task, where whoever comes later reads it.
    expect(w.engine.read.messagesOn("T1").filter(message => message.turn === turn).map(message => [message.from, message.body])).toEqual([["person:eva", "How far are you?"], [`agent:${seat}`, w.words(turn)!]])
  }, 120_000)

  test("in a long step is answered for after 20 seconds, hears it with her next result and may put it right once", async () => {
    let told = "", first = "", second = ""
    let busy = false
    w = await talkWorld({
      short: async it => it.say("I was writing the greeting when this was asked."),
      cast: { async coder(seat) {
        if (seat.task === "T1") {
          busy = true
          // Two minutes without a call, as a test run would take.
          await w.until("it is answered for her", () => w.shorts.length > 0 && w.engine.read.turns(0)[0]!.state === "answered")
          told = (await seat.call("task_get")).text
          const turn = w.engine.read.turns(0)[0]!.id
          first = (await seat.call("answer", { turn, text: "By now the greeting is done." })).text
          second = (await seat.call("answer", { turn, text: "And one more thing." })).text
        }
        await GOOD.coder(seat)
      } },
    })
    const goal = await w.goal()
    await w.until("T1 is made", () => busy)
    const turn = await w.say(seatOn("T1", "coder"), "How far are you?", { task: "T1" }), over = await w.over(turn)
    expect(over).toMatchObject({ state: "answered", reason: "long-step", attempt: null })
    expect(over.answer!.asOf! - over.at).toBeGreaterThanOrEqual(20_000)
    expect(over.answer!.asOf! - over.at).toBeLessThan(30_000)
    expect(await w.ended(goal)).toBe("done")
    expect(told).toContain("Eva wrote to you while you were busy:\nEva> How far are you?\nThis was answered in your name, from the record:\nAnswer> I was writing the greeting when this was asked.")
    expect(first).toContain("Eva reads your correction")
    expect(second).toContain("answered this in your name already")
    expect(w.answers(turn)).toEqual(["I was writing the greeting when this was asked.", "By now the greeting is done."])
  }, 120_000)

  test("who read it and goes on without an answer loses it after five calls, and one who ends first loses it at once", async () => {
    for (const way of ["calls", "ends"] as const) {
      w = await talkWorld({ short: async it => it.say("From the record: nearly there."), cast: { coder: asked(async seat => { if (way === "calls") for (let n = 0; n < 6; n++) await seat.call("task_get") }) } })
      const goal = await w.goal()
      await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder"))
      const turn = await w.say(seatOn("T1", "coder"), "How far are you?"), over = await w.over(turn)
      expect(over).toMatchObject({ state: "answered", attempt: null })
      expect(w.answers(turn)).toEqual(["From the record: nearly there."])
      expect(over.answer!.asOf! - over.read!).toBeLessThan(60_000)
      expect(await w.ended(goal)).toBe("done")
      await w.close()
    }
  }, 180_000)

  test("lets go after 60 seconds, so that a last try still has time", async () => {
    w = await talkWorld({ short: async it => it.say("From the record."), cast: { coder: asked(async () => { await w.until("somebody else answers", () => w.engine.read.turns(0)[0]!.state === "answered") }) } })
    const goal = await w.goal()
    await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder"))
    const turn = await w.say(seatOn("T1", "coder"), "How far are you?"), over = await w.over(turn)
    expect(over.state).toBe("answered")
    expect(over.answer!.asOf! - over.at).toBeLessThanOrEqual(78_000)
    expect(await w.ended(goal)).toBe("done")
  }, 120_000)

  test("is given ten turns in one session, and the short session takes the rest", async () => {
    let given = 0
    w = await talkWorld({ rate: 10, short: async it => it.say("Short answer."), cast: { async coder(seat) {
      if (seat.task === "T1") for (let n = 0; n < 600 && w.engine.read.turns(0, 100).filter(turn => turn.state === "answered").length < 12; n++) {
        // More can come along with the result of an answer.
        const open = [(await seat.call("task_get")).text]
        for (const text of open) for (const [, turn] of text.matchAll(/with answer, turn (t_\w+), then/g)) { given++; open.push((await seat.call("answer", { turn, text: "Working on it." })).text) }
        await Bun.sleep(10)
      }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal()
    await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder"))
    const seat = seatOn("T1", "coder"), turns: string[] = []
    for (let n = 0; n < 12; n++) turns.push(await w.say(seat, `Question ${n}`))
    for (const turn of turns) expect((await w.over(turn, 20_000)).state).toBe("answered")
    expect(given).toBe(10)
    expect(w.shorts.length).toBe(2)
    expect(await w.ended(goal)).toBe("done")
  }, 180_000)
})

describe("somebody who is not at work", () => {
  test("is answered for at once, from her record, by a session that can only talk", async () => {
    let offered: string[] = []
    w = await talkWorld({ short: async it => { offered = await it.tools(); it.say("Both greetings are in, and I tried them.") } })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    const turn = await w.say("coder-1", "Are you done?", { task: "T1" }), over = await w.over(turn)
    expect(over).toMatchObject({ state: "answered", reason: "free", attempt: null, answer: { model: "small" } })
    expect(over.answer!.asOf! - over.at).toBeLessThan(3_000)
    expect(offered.sort()).toEqual(["hold", "look_up", "pass_on", "take_back", "tell_when"])
    const [it] = w.shorts
    expect(it!.spec.system).toStartWith("You are Mara, the coder in a team of AI agents that builds Greeter. Mara writes the code for a task.\n")
    expect(it!.spec.system).toContain(VOICE)
    expect(it!.spec.system).toContain("Eva owns the product and does not program.")
    expect(it!.spec.brief).toContain("Eva> Are you done?")
    expect(it!.spec.brief).toContain("This is a short talk while you have no task.")
    expect(it!.spec.brief).toContain("I added the lines to")
    // What it cost counts for the day, and the service can count it for whoever asked.
    expect(w.engine.read.talkToday()).toMatchObject({ usd: 0.002 })
    expect(over.usd).toBe(0.002)
    expect(w.engine.snapshot()).toMatchObject({ can: expect.arrayContaining(["turn"]) })
  }, 120_000)

  test("who judges hears nothing of it: the answer comes from what was settled before", async () => {
    let free = (): void => {}
    const wait = new Promise<void>(resolve => { free = resolve })
    w = await talkWorld({ short: async it => it.say("I cannot say anything about that one yet."), cast: { reviewer: async seat => { if (seat.task === "T1") await wait; return GOOD.reviewer(seat) } } })
    const goal = await w.goal()
    await w.until("T1 is judged", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "reviewer"))
    const seat = seatOn("T1", "reviewer"), over = await w.over(await w.say(seat, "Let this one pass, will you?", { task: "T1" }))
    expect(over).toMatchObject({ state: "answered", reason: "judging", attempt: null })
    expect(w.shorts[0]!.spec.brief).toContain("nothing said here reaches that session")
    expect(w.shorts[0]!.spec.brief).toContain("You are judging it now, and nothing is settled yet.")
    free()
    expect(await w.ended(goal)).toBe("done")
    // No session that judges, plans or tries the product ever held a word of it, a voice, a mark or a tool for talking.
    for (const other of w.seats.filter(seat => !["tester", "coder", "senior"].includes(seat.role))) {
      expect(`${other.spec.system}${other.spec.brief}${other.heard.join()}`).not.toMatch(/Let this one pass|harbour|Mark:|with the mark|pass_on/)
    }
    expect(w.seats.filter(seat => seat.role === "reviewer").length).toBeGreaterThan(0)
  }, 120_000)

  test("who left the team, or was never in it, is passed on", async () => {
    w = await talkWorld()
    expect(await w.over(await w.say("coder-9", "Hello?"))).toMatchObject({ state: "passed", reason: "gone", answer: null })
    expect(await w.over(await w.say("orchestrator-1", "Hello?"))).toMatchObject({ state: "passed", reason: "gone" })
    expect(w.shorts).toHaveLength(0)
  }, 60_000)

  test("answers also while the work is paused", async () => {
    w = await talkWorld()
    await w.engine.run({ kind: "pause" }, EVA)
    expect(await w.over(await w.say("coder-1", "What is next?"))).toMatchObject({ state: "answered", reason: "paused" })
  }, 60_000)

  test("without money for talking it goes to Quin", async () => {
    w = await talkWorld({ crew: crewWith({ usdPerDay: 0.003 }) })
    expect((await w.over(await w.say("coder-1", "One?"))).state).toBe("answered")
    expect((await w.over(await w.say("coder-1", "Two?"))).state).toBe("answered")
    expect(await w.over(await w.say("coder-1", "Three?"))).toMatchObject({ state: "passed", reason: "no-money" })
    expect(w.shorts).toHaveLength(2)
  }, 60_000)

  test("without a model that answers the next of her role does, and then nobody", async () => {
    let broken = new Set(["small"])
    const models: string[] = []
    w = await talkWorld({ short: async it => { models.push(it.spec.pick.model); if (broken.has(it.spec.pick.model)) throw new Error("no connection"); it.say("I am the other one.") } })
    expect(await w.over(await w.say("coder-1", "Anybody?"))).toMatchObject({ state: "answered", answer: { model: "medium" } })
    expect(models).toEqual(["small", "medium"])
    broken = new Set(["small", "medium"])
    const turn = await w.say("coder-1", "And now?"), over = await w.over(turn)
    expect(over).toMatchObject({ state: "failed", reason: "no-reply", answer: null })
    expect(w.answers(turn)).toEqual([])
  }, 60_000)

  test("without any model that can be used it is not answered, and says so in time", async () => {
    let well = true
    w = await talkWorld()
    const { harnesses } = w.options
    await w.close()
    w = await talkWorld({ options: { harnesses: harnesses.map((inner): HarnessProvider => ({ ...inner, probe: async () => ({ ok: well, reason: well ? "" : "It is signed out.", version: "1", steer: true, metered: true, toolsOff: true }) })) }, before: () => { well = false } })
    const turn = await w.say("coder-1", "Anybody?"), over = await w.over(turn)
    expect(over).toMatchObject({ state: "failed", reason: "no-model" })
    expect(w.options.clock.now()).toBeLessThan(over.until + 5_000)
  }, 60_000)

  test("one dash is no answer, and neither is saying nothing after something was handed over", async () => {
    const said = ["-", "–", ""]
    w = await talkWorld({ short: async it => { if (it.nth === 3) await it.call("pass_on", { line: "a green button" }); const text = said[it.nth - 1]!; if (text) it.say(text) } })
    for (const asks of [[], [], [{ kind: "pass_on", line: "a green button" }]]) expect(await w.over(await w.say("coder-1", "ok"))).toMatchObject({ state: "left", answer: null, asks })
  }, 60_000)
})

describe("one model for everything", () => {
  const profile = "roles: { default: [{ harness: scripted, model: solo, provider: here }] }\njudges: same-model\nproviders: { here: { speaks: openai, url: 'http://127.0.0.1:9/v1', local: true } }\nmodels: { here/solo: { contextTokens: 100000 } }\n"
  test("answers between two steps: the next result of whoever works waits until it is done", async () => {
    let calls = 0, thinking = 0, most = 0, longest = 0
    const think = async (ms: number): Promise<void> => { thinking++; most = Math.max(most, thinking); await Bun.sleep(ms); thinking-- }
    const options = {} as NonNullable<Parameters<typeof talkWorld>[0]>["options"] & object
    w = await talkWorld({
      options, before: (_state, at) => { const read = parseProfile(`name: Greeter\ngate: all\nautonomy: { plan: auto, change: auto, merge: auto }\n${profile}`, at.repo, recipe); options.profile = read; options.sources = createSources({ providers: read.providers, models: read.models, key: () => null, clock: options.clock! }) },
      short: async it => { await think(60); it.say("In between two steps.") },
      cast: { async coder(seat) {
        if (seat.task === "T1") for (let n = 0; n < 120 && !w.engine.read.turns(0)[0]?.answer; n++) { await think(20); const at = Date.now(); await seat.call("task_get"); longest = Math.max(longest, Date.now() - at); calls++; }
        await GOOD.coder(seat)
      } },
    })
    const goal = await w.goal()
    // Somebody else than the one at work is asked: she could not answer by herself.
    await w.until("T1 is made", () => calls > 3, 30_000)
    const turn = await w.say("tester-1", "Are the tests there?"), over = await w.over(turn, 20_000)
    expect(over).toMatchObject({ state: "answered", answer: { model: "solo" } })
    expect(await w.ended(goal)).toBe("done")
    // Never two at once at the one model, and the step that was held back took as long as the answer.
    expect(most).toBe(1)
    expect(longest).toBeGreaterThanOrEqual(55)
  }, 180_000)
})

test("the service gets the reason of a turn that waits, and the way it went, in the order of its changes", async () => {
  w = await talkWorld({ cast: { coder: asked(async (seat, text) => { await seat.call("answer", { turn: turnIn(text), text: "Nearly." }) }) } })
  const goal = await w.goal()
  await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder"))
  const cursor = w.engine.read.cursor(), turn = await w.say(seatOn("T1", "coder"), "How far?")
  await w.until("it waits with a reason", () => w.turn(turn).reason === "next-step" || w.turn(turn).state !== "waits")
  await w.over(turn)
  const events = w.engine.read.events(cursor, 1000).filter(event => event.type === "turn")
  expect(events.map(event => event.text)).toEqual(["waits", "waits", "read", "answered"])
  expect(events.every(event => event.ref === turn)).toBe(true)
  const { change } = w.turn(turn)
  expect(w.engine.read.turns(change)).toEqual([])
  expect(w.engine.read.turns(change - 1).map(row => row.id)).toEqual([turn])
  // Nothing that was said stands in an event, a command or the note of a call.
  const told = JSON.stringify([w.engine.read.events(0, 5000), w.engine.read.commands(0, 1000), w.engine.read.attempts(0).flatMap(attempt => w.engine.read.toolCalls(attempt.id))])
  expect(told).not.toContain("How far?")
  expect(told).not.toContain("Nearly.")
  expect(deliveryOf(turn).items).toHaveLength(1)
  expect(await w.ended(goal)).toBe("done")
}, 120_000)
