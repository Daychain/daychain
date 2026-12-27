// People write in bits, change their mind and send things twice. One turn gets one answer, and only what stands at the end counts.

import { afterEach, describe, expect, test } from "bun:test"
import { GOOD } from "../engine/support"
import { parts } from "./parts"
import { soundsHandedOn } from "../../src/talk/turns"
import { deliveryOf, EVA, type Short, type TalkWorld, talkWorld, turnIn, untilAsked } from "./support"

let w: TalkWorld
afterEach(() => w?.close())
const lines = (it: Short): string[] => [...it.spec.brief.split("# New from Eva")[1]!.matchAll(/^Eva> (.*)$/gm)].map(([, line]) => line!)
const coderAtWork = async (): Promise<string> => { await w.until("T1 is made", () => w.engine.read.running().some(attempt => attempt.task === "T1" && attempt.role === "coder")); return w.engine.read.running().find(attempt => attempt.task === "T1")!.seat }

describe("somebody free", () => {
  test("answers three messages within a second once, for all of them together", async () => {
    w = await talkWorld({ short: async it => { await Bun.sleep(80); it.say(`I read ${lines(it).join(" / ")}`) } })
    const turn = await w.say("coder-1", ["can the mail be green", "I mean the button", "dark green, like the logo"]), over = await w.over(turn)
    expect(over.has).toEqual(deliveryOf(turn).items.map(item => item.id))
    expect(w.answers(turn)).toEqual(["I read can the mail be green / I mean the button / dark green, like the logo"])
  }, 60_000)

  test("begins again when more comes while she writes, and what the first start asked for is gone", async () => {
    w = await talkWorld({ short: async it => {
      if (lines(it).length < 3) await it.call("pass_on", { line: "a green button" })
      await Bun.sleep(150)
      it.say(lines(it).length < 3 ? "I pass that on." : "Then it stays as it is.")
    } })
    const turn = await w.say("coder-1", "can the mail be green")
    await w.until("she writes", () => w.shorts.length === 1)
    expect((await w.more(turn, "I mean the button")).ok).toBe(true)
    await w.until("she begins again", () => w.shorts.length === 2)
    expect((await w.more(turn, "or never mind")).ok).toBe(true)
    const over = await w.over(turn)
    expect(over).toMatchObject({ state: "answered", asks: [] })
    expect(w.answers(turn)).toEqual(["Then it stays as it is."])
    expect(over.has).toHaveLength(3)
    // After two starts she waited for four quiet seconds first.
    expect(w.shorts).toHaveLength(3)
    expect(over.answer!.asOf! - deliveryOf(turn).items[2]!.at).toBeGreaterThanOrEqual(3_900)
    // Sessions that were cut off are on record with what they used.
    expect(w.engine.read.talkToday().usd).toBeGreaterThanOrEqual(0.006)
  }, 60_000)

  test("does one thing for a turn that is sent twice, also when the answer is there already", async () => {
    w = await talkWorld({ short: async it => { await it.call("pass_on", { line: "a green button" }); await it.call("pass_on", { line: "A green button" }); it.say("There is only a link now.") } })
    const turn = await w.say("coder-1", "a green button please"), again = { kind: "turn.deliver" as const, ...deliveryOf(turn) }
    for (let n = 0; n < 5; n++) expect((await w.engine.run(again, EVA)).ok).toBe(true)
    expect(await w.over(turn)).toMatchObject({ asks: [{ kind: "pass_on", line: "a green button" }] })
    const { change } = w.turn(turn)
    expect(await w.engine.run(again, EVA)).toMatchObject({ ok: true, id: turn })
    expect(w.turn(turn).change).toBe(change)
    expect(w.shorts).toHaveLength(1)
    expect(w.answers(turn)).toHaveLength(1)
    expect(w.engine.read.messages(0).filter(message => message.origin === again.items[0]!.id)).toHaveLength(1)
    // What comes after the answer needs a turn of its own, and nothing of it is lost without a word.
    const late = await w.more(turn, "and bigger")
    expect(late).toMatchObject({ ok: false, note: expect.stringContaining("needs a turn of its own") })
  }, 60_000)

  test("does not hear what was taken out before she read it", async () => {
    w = await talkWorld({ short: async it => { await Bun.sleep(100); it.say(lines(it).join(" / ")) } })
    const turn = await w.say("coder-1", ["the password is on the desk", "how far are you?"]), [first, second] = deliveryOf(turn).items
    expect((await w.engine.run({ kind: "turn.drop", turn, item: first!.id }, EVA)).ok).toBe(true)
    expect(await w.over(turn)).toMatchObject({ state: "answered", has: [second!.id] })
    expect(w.answers(turn)).toEqual(["how far are you?"])
    expect(w.engine.read.messages(0).find(message => message.origin === first!.id)!.body).toBe("")
    // The whole of it: nobody answers.
    const other = await w.say("coder-1", "forget it")
    await w.engine.run({ kind: "turn.drop", turn: other, item: null }, EVA)
    expect(await w.over(other)).toMatchObject({ state: "left", answer: null })
    expect(w.answers(other)).toEqual([])
  }, 60_000)

  test("is asked by two people at once, and each gets an answer of her own", async () => {
    w = await talkWorld({ short: async it => { await Bun.sleep(30); it.say(/# New from (\w+)/.exec(it.spec.brief)![1]!) } })
    const ben = { id: "ben", name: "Ben", is: "person" as const, for: null, role: "member" as const, programs: true }
    const turns = [await w.say("coder-1", "Hello"), await w.say("coder-1", "Hello", { person: ben }), await w.say("coder-2", "Hello", { person: ben })]
    for (const turn of turns) await w.over(turn)
    expect(turns.map(turn => w.words(turn))).toEqual(["Eva", "Ben", "Ben"])
    expect(w.shorts.find(it => it.spec.brief.includes("# New from Ben"))!.spec.system).toContain("Ben works on the product and programs. Name files and tests where it helps.")
  }, 60_000)
})

describe("somebody at work", () => {
  test("is shown what came while she answered, before anything of her answer counts", async () => {
    const seen: string[] = [], results: string[] = []
    w = await talkWorld({ cast: { async coder(seat) {
      if (seat.task === "T1") {
        const text = await untilAsked(seat), turn = turnIn(text)!
        seen.push(text)
        await seat.call("pass_on", { line: "a green button" })
        await w.more(turn, "or never mind")
        const first = (await seat.call("answer", { turn, text: "A green one, I pass it on." })).text
        results.push(first)
        results.push((await seat.call("answer", { turn, text: "Then it stays a link." })).text)
      }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal(), turn = await w.say(await coderAtWork(), ["can the mail be green", "I mean the button"]), over = await w.over(turn)
    expect(over).toMatchObject({ state: "answered", asks: [], answer: { asOf: null } })
    expect(over.has).toHaveLength(3)
    expect(await w.ended(goal)).toBe("done")
    expect(seen[0]).toContain("Eva> can the mail be green\nEva> I mean the button")
    expect(results[0]).toContain("This was not shown: Eva wrote more in the meantime")
    expect(results[0]).toContain("Eva (the owner) wrote more to you.")
    expect(results[0]).toContain("Eva> or never mind")
    expect(w.answers(turn)).toEqual(["Then it stays a link."])
    expect(w.shorts).toHaveLength(0)
  }, 120_000)

  test("hands over a wish, takes one back and promises only what the record knows", async () => {
    const said: string[] = []
    w = await talkWorld({ cast: { async coder(seat) {
      if (seat.task === "T1") {
        const turn = turnIn(await untilAsked(seat))!
        for (const [tool, args] of [["pass_on", { line: "a green button in the mail" }], ["take_back", { wish: "w_01" }], ["take_back", { wish: "w_99" }], ["tell_when", { about: "T1", until: "task-in-project" }], ["tell_when", { about: "the mail", until: "task-in-project" }], ["tell_when", { about: "VAL-GREET-001", until: "point-proven" }]] as const) said.push((await seat.call(tool, args)).text)
        await seat.call("answer", { turn, text: "There is only a link now." })
        // One more thing she thought of only after her answer.
        said.push((await seat.call("pass_on", { line: "the logo as well" })).text)
      }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal(), turn = await w.say(await coderAtWork(), "a green button please, not the shorter text", { wishes: [{ id: "w_01", line: "a shorter text", state: "with-quin" }] })
    expect((await w.over(turn)).state).toBe("answered")
    expect(await w.ended(goal)).toBe("done")
    expect(w.turn(turn).asks).toEqual([{ kind: "pass_on", line: "a green button in the mail" }, { kind: "take_back", wish: "w_01" }, { kind: "tell_when", about: "T1", until: "task-in-project" }, { kind: "tell_when", about: "VAL-GREET-001", until: "point-proven" }, { kind: "pass_on", line: "the logo as well" }])
    expect(said[2]).toContain("There is no open wish w_99. You can take back: w_01.")
    expect(said[4]).toContain("Name the task")
  }, 120_000)
})

test("the working and the short session race a hundred times, and each time there is one answer", async () => {
  // She loses the turn with her fifth call, and answers at about the same moment as the session that takes it over.
  const p = await parts({ short: async it => { await Bun.sleep(Math.random() * 8); it.say("short") } }), by: string[] = []
  try {
    for (let round = 0; round < 100; round++) {
      const desk = p.sit("coder-1"), turn = await p.say("coder-1", `Question ${round}`)
      let block = ""
      for (let n = 0; n < 2_000 && !turnIn(block); n++) { block = await desk.call("task_get"); await Bun.sleep(5) }
      expect(turnIn(block)).toBe(turn)
      for (let n = 0; n < 4; n++) await desk.call("task_get")
      const [, said] = await Promise.all([Bun.sleep(Math.random() * 10).then(() => desk.call("task_get")), Bun.sleep(Math.random() * 10).then(() => desk.call("answer", { turn, text: "work" }))])
      const over = await p.over(turn), answers = p.answers(turn)
      desk.leave()
      expect(over.state).toBe("answered")
      // Either hers is the answer, or she is told that somebody answered in her name. What she says after that is a correction and says so.
      const own = said.includes("Eva reads it now.")
      if (own) expect(answers).toEqual(["work"])
      else { expect(said).toMatch(/answered this in your name already|reads your correction/); expect(answers[0]).toBe("short"); expect(answers.length).toBeLessThanOrEqual(said.includes("correction") ? 2 : 1) }
      expect(p.store.message(over.answer!.message)!.body).toBe(own ? "work" : "short")
      by.push(own ? "work" : "short")
    }
  } finally { await p.stop() }
  expect(by).toHaveLength(100)
  expect(new Set(by)).toEqual(new Set(["work", "short"]))
}, 360_000)

test("a step that is long already is not waited for another 20 seconds, but what still comes is", async () => {
  const p = await parts({ short: async it => it.say("I was writing the greeting.") })
  try {
    p.sit("coder-1")
    // 25 seconds of her clock without a call.
    await Bun.sleep(1_250)
    const first = await p.say("coder-1", "How far are you?"), over = await p.over(first)
    expect(over).toMatchObject({ state: "answered", reason: "long-step" })
    expect(over.answer!.asOf! - over.at).toBeGreaterThanOrEqual(4_000)
    expect(over.answer!.asOf! - over.at).toBeLessThan(12_000)
    // With her next result a new step begins, and she gets her time again.
    const desk = p.sit("coder-2")
    await Bun.sleep(1_250)
    await desk.call("task_get")
    const second = await p.over(await p.say("coder-2", "How far are you?"))
    expect(second.answer!.asOf! - second.at).toBeGreaterThanOrEqual(19_000)
  } finally { await p.stop() }
}, 60_000)

test("a promise to tell somebody is known by its words, and the work itself is none", () => {
  for (const said of ["I’ll pass that Thursday-hours detail on; it isn’t part of this.", "I've handed over your request for a dark green book button.", "I will forward it to Quin.", "Ik geef het door aan Quin.", "Das ist nicht mein Teil. Ich gebe es weiter."]) expect([said, soundsHandedOn(said)]).toEqual([said, true])
  for (const said of ["I’m finishing the remaining two changes now and will hand it over as soon as the check is green.", "The checks pass on the second try.", "I can’t skip the checks.", "Ik ben er nog niet uit; ik ben net begonnen."]) expect([said, soundsHandedOn(said)]).toEqual([said, false])
})

test("news that her task does not ask for goes to Quin with the answer itself", async () => {
  const p = await parts()
  try {
    const desk = p.sit("coder-1"), asked = async (words: string): Promise<string> => { const turn = await p.say("coder-1", words); while (!(await desk.call("task_get")).includes(turn)) await Bun.sleep(20); return turn }
    const handed = (turn: string) => p.store.turn(turn)!.asks
    const news = await asked("we close at 7 on thursdays by the way")
    await desk.call("answer", { turn: news, text: "My task is about the other days.", pass_on: "On Thursdays the shop closes at 7" })
    expect(handed(news)).toMatchObject([{ kind: "pass_on", line: "On Thursdays the shop closes at 7" }])
    // Said in both places, it is one wish.
    const wish = await asked("and make the button green")
    await desk.call("pass_on", { turn: wish, line: "A green button" })
    await desk.call("answer", { turn: wish, text: "That is not part of what I do now.", pass_on: "a button that is green" })
    expect(handed(wish)).toMatchObject([{ line: "A green button" }])
    // Small models write a sign where nothing is meant.
    const question = await asked("how far are you?")
    await desk.call("answer", { turn: question, text: "Nearly there.", pass_on: "-" })
    expect(handed(question)).toEqual([])
    // Who says that she hands it on and does not is asked once, and what she sends then counts.
    const promised = await asked("on fridays we are open until 8")
    expect(await desk.call("answer", { turn: promised, text: "I’ll pass that Friday detail on; it isn’t part of the changes I’m making here." })).toContain("pass_on is empty, so nobody hears of it")
    expect(p.store.turn(promised)).toMatchObject({ state: "read", asks: [] })
    expect(await desk.call("answer", { turn: promised, text: "I’ll pass that on.", pass_on: "Open until 8 on Fridays" })).toContain("Eva reads it now")
    expect(handed(promised)).toMatchObject([{ kind: "pass_on", line: "Open until 8 on Fridays" }])
    // Forgotten, it can still be handed over.
    await desk.call("pass_on", { turn: question, line: "She wants a date" })
    expect(handed(question)).toHaveLength(1)
  } finally { await p.stop() }
}, 90_000)
