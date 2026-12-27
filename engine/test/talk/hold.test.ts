// "Wait": the next result does not come back until a person says how to go on.

import { afterEach, expect, test } from "bun:test"
import { programFor } from "../../src/core/rules"
import { heldWork } from "../../src/talk/held"
import { GOOD, type Seat } from "../engine/support"
import { parts } from "./parts"
import { EVA, type TalkWorld, talkWorld, turnIn, untilAsked } from "./support"

let w: TalkWorld
afterEach(() => w?.close())
const coder = () => w.engine.read.running().find(attempt => attempt.task === "T1" && attempt.role === "coder")
const atWork = async (): Promise<number> => { await w.until("T1 is made", () => coder() !== undefined && w.seats.some(seat => seat.spec.attempt === coder()!.id)); return coder()!.id }
/** Works on T1 in small steps and says when each result came. Every step costs something. */
const steps = (came: { at: number; text: string }[], most = 200, stop = () => came.length > 25 && !w.engine.read.holds().length) => async (seat: Seat): Promise<void> => {
  if (seat.task === "T1") for (let n = 0; n < most && !stop(); n++) { const { text } = await seat.call("task_get"); came.push({ at: Date.now(), text }); seat.usage({ fresh: 10, output: 1, cost: 0.001 }); await Bun.sleep(10) }
  await GOOD.coder(seat)
}

test("a colleague is held within one call, costs nothing while she waits, and goes on where she was with what was said to her", async () => {
  const came: { at: number; text: string }[] = []
  w = await talkWorld({ cast: { coder: steps(came) } })
  const goal = await w.goal(), attempt = await atWork()
  await w.until("she works", () => came.length > 3)
  const at = Date.now()
  expect(await w.engine.run({ kind: "work.hold", attempt, words: "Wait, I want to look at this first." }, EVA)).toMatchObject({ ok: true })
  expect(w.engine.snapshot()).toMatchObject({ can: expect.arrayContaining(["hold"]), held: [{ attempt, task: "T1", state: "held", by: EVA, turn: null }] })
  await Bun.sleep(300)
  // One result may have been on its way already.
  const before = came.length, spent = w.engine.read.spentBy(attempt)
  expect(came.filter(one => one.at > at + 60)).toHaveLength(0)
  await Bun.sleep(400)
  expect([came.length, w.engine.read.spentBy(attempt)]).toEqual([before, spent])
  // Held twice is held once.
  expect((await w.engine.run({ kind: "work.hold", attempt, words: "" }, EVA)).ok).toBe(true)
  expect(w.engine.read.holds()).toHaveLength(1)
  expect((await w.engine.run({ kind: "work.release", attempt, words: "Go on, but keep the greeting short." }, EVA)).ok).toBe(true)
  await w.until("she goes on", () => came.length > before)
  expect(came[before]!.text).toContain("because Eva asked for it. Now Eva lets you go on, and says:\nEva> Go on, but keep the greeting short.".replaceAll("Eva", "eva"))
  expect(came[before]!.text).toContain("Teach the program to greet")
  expect(await w.ended(goal)).toBe("done")
  // Nothing was begun again, and what was said stands in the thread for whoever comes later.
  expect(w.engine.read.attemptsOf("T1").filter(one => one.role === "coder").map(one => one.id)).toEqual([attempt])
  expect(w.engine.read.messagesOn("T1").filter(message => message.from === EVA).map(message => message.body)).toEqual(["Wait, I want to look at this first.", "Go on, but keep the greeting short."])
  expect(JSON.stringify([w.engine.read.commands(0), w.engine.read.events(0, 5000).filter(event => event.type !== "message")])).not.toMatch(/look at this first|keep the greeting short/)
}, 120_000)

test("after ten minutes she puts the work down, the task says why it waits, and it begins again when it is let go", async () => {
  const came: { at: number; text: string }[] = []
  w = await talkWorld({ rate: 300, cast: { coder: steps(came) } })
  const goal = await w.goal(), attempt = await atWork()
  await w.until("she works", () => came.length > 1)
  expect((await w.engine.run({ kind: "work.hold", attempt, words: "" }, EVA)).ok).toBe(true)
  await w.until("she puts it down", () => w.engine.read.attempt(attempt)!.outcome !== "running")
  const [hold] = w.engine.read.holds(), ended = w.engine.read.attempt(attempt)!
  expect(hold).toMatchObject({ attempt, state: "put-down", task: "T1" })
  expect(ended.outcome).toBe("stopped")
  expect(ended.ended! - hold!.since).toBeGreaterThanOrEqual(600_000)
  expect(ended.ended! - hold!.since).toBeLessThan(630_000)
  // Nobody else begins it, other work goes on, and people can read why.
  await w.until("the other task is done", () => w.engine.read.task("T2")!.status === "done")
  await Bun.sleep(200)
  expect(coder()).toBeUndefined()
  expect(w.engine.read.task("T1")!.reason).toMatch(/asked to wait\. \w+ waited ten minutes and put the work down\. It begins again when somebody lets it go on\./)
  expect(w.engine.waiting().find(item => item.id === "T1")!.why).toContain("asked to wait")
  expect(w.engine.read.task("T1")).toMatchObject({ tries: 0, heldTries: 0 })
  expect((await w.engine.run({ kind: "work.release", attempt, words: "Now go on." }, EVA)).ok).toBe(true)
  expect(await w.ended(goal)).toBe("done")
  expect(w.engine.read.attemptsOf("T1").filter(one => one.role === "coder").length).toBe(2)
  // The next one reads what was said.
  expect(w.seats.findLast(seat => seat.task === "T1" && seat.role === "coder")!.spec.brief).toContain("Now go on.")
}, 120_000)

test("time she was held is not hers: a session may take as long as before", async () => {
  const came: { at: number; text: string }[] = []
  w = await talkWorld({ rate: 300, profile: "budgets: { attemptMinutes: 9 }\n", cast: { coder: steps(came) } })
  const goal = await w.goal(), attempt = await atWork()
  await w.until("she works", () => came.length > 1)
  await w.engine.run({ kind: "work.hold", attempt, words: "" }, EVA)
  // Nine minutes and a bit, which is all she was given.
  await Bun.sleep(1_850)
  expect((await w.engine.run({ kind: "work.release", attempt, words: "" }, EVA)).ok).toBe(true)
  expect(await w.ended(goal)).toBe("done")
  expect(w.engine.read.attempt(attempt)!.outcome).toBe("accepted")
}, 120_000)

test("\"stop\" in a message holds her as soon as she answered, and the turn says so", async () => {
  let back = 0, held = 0
  w = await talkWorld({ cast: { async coder(seat) {
    if (seat.task === "T1") {
      const turn = turnIn(await untilAsked(seat))!
      await seat.call("hold")
      held = Date.now()
      await seat.call("answer", { turn, text: "I was in the middle of the greeting." })
      back = Date.now()
    }
    await GOOD.coder(seat)
  } } })
  const goal = await w.goal(), attempt = await atWork(), turn = await w.say(coder()!.seat, "stop, I want to see it first"), over = await w.over(turn)
  expect(over).toMatchObject({ state: "answered", asks: [{ kind: "hold", attempt }] })
  expect(w.engine.read.holds()).toMatchObject([{ attempt, turn, by: EVA, state: "held" }])
  await Bun.sleep(300)
  expect(back).toBe(0)
  // She is asked again while she waits: a short session says it, because she reads nothing now.
  expect(await w.over(await w.say(coder()!.seat, "what were you doing?"))).toMatchObject({ state: "answered", reason: "paused", attempt: null })
  await w.engine.run({ kind: "work.release", attempt, words: "" }, EVA)
  expect(await w.ended(goal)).toBe("done")
  expect(back - held).toBeGreaterThanOrEqual(300)
}, 120_000)

test("only a person holds work, and what does not run cannot be held", async () => {
  w = await talkWorld()
  for (const actor of ["agent:coder-1", "agent:orchestrator-1", "system"] as const) for (const kind of ["work.hold", "work.release"] as const) expect((await w.engine.run({ kind, attempt: 1, words: "" }, actor)).ok).toBe(false)
  expect(await w.engine.run({ kind: "work.hold", attempt: 99, words: "" }, EVA)).toMatchObject({ ok: false })
  expect(await w.engine.run({ kind: "work.release", attempt: 99, words: "" }, EVA)).toMatchObject({ ok: true })
}, 60_000)

test("the task is dropped while she waits: nothing holds it any more", async () => {
  const came: { at: number; text: string }[] = []
  w = await talkWorld({ cast: { coder: steps(came) } })
  await w.goal()
  const attempt = await atWork()
  await w.engine.run({ kind: "work.hold", attempt, words: "" }, EVA)
  expect((await w.engine.run({ kind: "task.cancel", task: "T1", note: "Not needed." }, EVA)).ok).toBe(true)
  await w.until("the hold is gone", () => !w.engine.read.holds().length)
  expect(w.engine.read.attempt(attempt)!.outcome).toBe("stopped")
}, 60_000)

test("whoever says that she waits is asked once whether she meant hold", async () => {
  const p = await parts()
  try {
    const desk = p.sit("coder-1"), asked = async (words: string): Promise<string> => { const turn = await p.say("coder-1", words); while (!(await desk.call("task_get")).includes(turn)) await Bun.sleep(20); return turn }
    const first = await asked("wait, dont go on yet. i want to look at something")
    expect(await desk.call("answer", { turn: first, text: "I wait here." })).toContain("nothing waits, because hold was not called")
    expect(p.store.turn(first)!.state).toBe("read")
    // It was about something else, and the same answer goes through.
    expect(await desk.call("answer", { turn: first, text: "I wait here." })).toContain("Eva reads it now")
    expect(p.store.holds()).toEqual([])
    const second = await asked("stop please")
    await desk.call("hold", { turn: second })
    const waits = desk.call("answer", { turn: second, text: "Say when." })
    expect(await p.over(second)).toMatchObject({ state: "answered", asks: [{ kind: "hold", attempt: desk.attempt }] })
    expect(p.store.holds()).toMatchObject([{ attempt: desk.attempt, state: "held", turn: second }])
    expect((await p.kernel.run({ kind: "work.release", attempt: desk.attempt, words: "" }, EVA)).ok).toBe(true)
    await waits
    // Nobody is asked about it who only wants to know something.
    const third = await asked("how far are you?")
    expect(await desk.call("answer", { turn: third, text: "Nearly there." })).toContain("Eva reads it now")
  } finally { await p.stop() }
}, 90_000)

test("a program lets go what it held itself, and nothing that a person stopped", async () => {
  const p = await parts(), DESK = programFor("desk", "eva"), OTHER = programFor("other", "eva")
  try {
    const desk = p.sit("coder-1"), hold = { kind: "work.hold", attempt: desk.attempt, words: "" } as const, release = { kind: "work.release", attempt: desk.attempt, words: "Go on." } as const
    await p.kernel.run(hold, EVA)
    // Asked first, it says the same as when it is done, and nothing of it happens.
    for (const answer of [p.kernel.would(release, DESK), await p.kernel.run(release, DESK)]) expect(answer).toMatchObject({ ok: false, needsPerson: true, id: null, note: expect.stringContaining("eva asked") })
    expect(p.kernel.would(release, EVA)).toMatchObject({ ok: true })
    expect(p.store.holds()).toMatchObject([{ state: "held", by: EVA }])
    // Her program asked, and she said yes to exactly this.
    expect(await p.kernel.run(release, DESK, { yes: EVA })).toMatchObject({ ok: true })
    expect(await desk.call("task_get")).toContain("Go on.")
    expect(await p.kernel.run(hold, DESK)).toMatchObject({ ok: true })
    expect(heldWork(p.store).size).toBe(0)
    expect((await p.kernel.run(release, OTHER)).note).toBe("desk for eva asked Mara to wait, so a person says when it goes on.")
    // Also when the same program stands in the record in the older form.
    expect(await p.kernel.run({ ...release, words: "" }, "person:desk.for.eva")).toMatchObject({ ok: true })
    expect(p.store.holds()).toEqual([])
    // Whoever only asked what would happen has told nobody anything.
    await p.kernel.run(hold, EVA)
    p.kernel.would({ ...release, words: "Leave the old address." }, EVA)
    await p.kernel.run({ ...release, words: "" }, EVA)
    expect(await desk.call("task_get")).not.toContain("Leave the old address.")
  } finally { await p.stop() }
}, 90_000)

test("what an older service or a program sends to an attempt comes as one message with its name, and the words stand nowhere else", async () => {
  const p = await parts()
  try {
    const desk = p.sit("coder-1")
    expect(await p.kernel.run({ kind: "agent.message", attempt: desk.attempt, text: "The button was green once." }, programFor("desk", "eva"))).toMatchObject({ ok: true })
    let text = ""
    while (!text.includes("green once")) { await Bun.sleep(20); text = await desk.call("task_get") }
    expect(text).toMatch(/desk> The button was green once\./)
    expect(p.store.turns(0)).toMatchObject([{ person: "desk.for.eva", state: "read" }])
    expect(await desk.call("answer", { turn: p.store.turns(0)[0]!.id, text: "It is blue on purpose." })).toContain("desk reads it now")
    expect(JSON.stringify(p.store.commands(0))).not.toContain("green once")
  } finally { await p.stop() }
}, 90_000)
