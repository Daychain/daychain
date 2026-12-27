// Being called when the answer comes, and who has how much of a day's money. called.test.ts has the screen.

import { afterAll, afterEach, expect, test } from "bun:test"
import { refused, until } from "../service.harness"
import { removeTempDirs } from "../helpers"
import { stage, type Stage } from "./support"

const open: Stage[] = [], begin = async (...given: Parameters<typeof stage>): Promise<Stage> => { const s = await stage(...given); open.push(s); return s }
afterEach(async () => { for (const s of open.splice(0)) await s.it.service.stop() })
afterAll(removeTempDirs)
const GOAL = { goal: { title: "Customers can change their pickup time" }, task: { id: "T1" } }
const notes = async (s: Stage, by = s.anna): Promise<string[]> => (await s.ask("notices.list", {}, by)).items.filter(({ says }) => /answered you|wanted to hear/.test(says)).map(({ says }) => says)

test("whoever left is called once, without a word of the answer, and several answers in five minutes are one call", async () => {
  const s = await begin()
  await s.play(GOAL)
  for (const [text, words] of [["How far are you?", "The mail goes out with the new time."], ["And the footer?", "The footer stays."]]) {
    const sent = await s.say("coder-1", text!, { thread: "G1" })
    await until(async () => (await s.play({})).state.turns.some(({ state }: any) => state === "waits"))
    await s.play({ answer: { text: words } })
    await s.when(sent.id, row => row.turns?.[0]?.state === "answered")
  }
  await Bun.sleep(200)
  const told = await notes(s)
  expect(told).toEqual([expect.stringMatching(/^Mara answered you in "Garden shop"/)])
  expect(JSON.stringify(told)).not.toContain("mail")
  // Nobody else hears of it.
  expect(await notes(s, s.somebody("Olga", "owner"))).toEqual([])
}, 20_000)

test("one person sends 500 messages: the day's limit holds, and the owner still gets an answer", async () => {
  const day = 86_400_000, noon = Math.floor(Date.now() / day) * day + day / 2, began = Date.now()
  let shift = 0
  const s = await begin({ more: { now: () => noon + (Date.now() - began) + shift } }), mel = s.somebody("Mel")
  await s.play(GOAL)
  s.it.does(s.shop, "voices")
  // Nobody sends more than thirty in a minute.
  for (let n = 0; n < 30; n++) await s.say("coder-1", `Message ${n}`, { thread: "G1" }, mel)
  expect((await refused(s.say("coder-1", "One more", { thread: "G1" }, mel))).code).toBe("slow-down")
  shift += 61_000
  for (let n = 30; n < 500; n++) {
    shift += 2_100
    const { id } = await s.say("coder-1", `Message ${n}`, { thread: "G1" }, mel)
    // Each is a question of its own, or one answer would do for all of them.
    if (n < 260) await until(async () => { const turn = (await s.ask("messages.get", { project: s.shop, message: id }, mel)).turns!.at(-1)!; return turn.answer !== null || turn.state === "failed" }, `The answer to message ${n}`)
  }
  await until(async () => (await s.list({ channel: "G1", limit: 1 }, mel)).items[0]!.from.kind === "agent")
  const rows = (await s.list({ channel: "G1", full: true, limit: 200 }, mel)).items
  expect(rows.length).toBe(200)
  // Of the dollar for colleagues a member has a third, and an answer without a price counts as a two-hundredth of it. Of Quin's two dollars as well.
  const delivered = s.given("turn.deliver").length, models = s.specs.length * 0.01
  expect(delivered).toBeGreaterThan(50)
  expect(delivered).toBeLessThanOrEqual(30 + 67)
  expect(models).toBeGreaterThan(0.3)
  expect(models).toBeLessThanOrEqual(2 / 3 + 0.011)
  // The owner is asked nothing about it: a colleague answers, and Quin has a model.
  const hers = await s.say("coder-1", "How far are you?", { thread: "G1" }), answer = (await s.when(hers.id, row => row.turns?.at(-1)?.state === "answered")).turns!
  expect(answer.at(-1)!.who!.name).toBe("Mara")
  const before = s.specs.length, quin = await s.say("G1", "@Quin how is it going?")
  await s.when(quin.id, row => row.turns?.at(-1)?.state === "answered")
  expect(s.specs.length).toBe(before + 1)
}, 170_000)

test("with Quin's money used up, \"how is it going\" gets a true answer without a model", async () => {
  const s = await begin({ quin: async actor => { actor.usage({ cost: 5 }); actor.say("It goes well.") } })
  await s.play(GOAL)
  await until(async () => (await s.ask("channels.list", { project: s.shop, limit: 200 })).items.some(({ id }) => id === "G1"))
  const first = await s.say("G1", "@Quin hello")
  await s.when(first.id, row => row.turns?.[0]?.state === "answered")
  const models = s.specs.length, second = await s.say("G1", "@Quin how is it going?")
  const turns = (await s.when(second.id, row => row.turns?.[0]?.state === "answered")).turns!, { body } = await s.ask("messages.get", { project: s.shop, message: turns[0]!.answer! })
  expect(s.specs.length).toBe(models)
  expect(body).toContain("Customers can change their pickup time")
}, 20_000)
