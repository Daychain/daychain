// The engine is killed while somebody waits for an answer, in every state a turn can be in. After the start the turn is answered once, or it has
// failed with a reason, and both within its time.

import { expect, test } from "bun:test"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { createEngine, type Engine } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { bench } from "../git/helpers"
import { fastClock, folderDriver, honestUser, play, profileFor, START, story } from "../engine/support"
import { disagree, LOOKS, POINTS as BETWEEN } from "./between"
import { crewWith } from "./support"
import { deliveryFor } from "./restart"

const POINTS = ["waits", "work-read", "work-asked", "work-answered", "work-hold", "short-looking", "short-asked", "short-answered"] as const

for (const late of [false, true]) for (const point of POINTS) test(`killed at "${point}"${late ? " and started again after its time" : ""}`, async () => {
  const at = bench(START), zero = Date.now(), home = join(at.dir, "computers")
  let engine: Engine | null = null
  mkdirSync(join(at.dir, "state"), { recursive: true })
  try {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "killed.ts"), at.dir, String(zero), point], { stdout: "ignore", stderr: "pipe" })
    const [errors] = await Promise.all([new Response(child.stderr).text(), child.exited])
    expect(errors).toBe("")
    expect(child.signalCode).toBe("SIGKILL")
    expect(readFileSync(join(at.dir, "died"), "utf8")).toBe(point)
    // A clock of its own: a turn has two minutes, which is six seconds of the fast one.
    const fast = fastClock(zero, 20), ahead = late ? 130_000 : 0, clock = { now: () => fast.now() + ahead, after: fast.after }
    const next: Engine = engine = createEngine({
      profile: profileFor(at.repo), state: join(at.dir, "state"), clock, random: () => 1, freeMb: () => 4096, driver: folderDriver(home), userTest: honestUser(home), crew: crewWith(),
      harnesses: [scriptedProvider(actor => (actor.spec.attempt > 0 ? play({}, () => next)(actor) : (async () => { await actor.call("pass_on", { line: "a green button" }); actor.say("After the start.") })()), clock)],
    })
    const before = engine.read.turn("t_01J8")!, over = point.endsWith("answered") || point === "work-hold"
    expect(before.state).toBe(point === "waits" ? "waits" : over ? "answered" : point.startsWith("work") ? "read" : "looking")
    await engine.start()
    const state = () => next.read.turn("t_01J8")!, end = Date.now() + 30_000
    while (["waits", "read", "looking"].includes(state().state)) { if (Date.now() > end) throw new Error(`${JSON.stringify(state())}\n${story(engine)}`); await Bun.sleep(5) }
    const answers = engine.read.messages(0, 1000).filter(message => message.turn === "t_01J8" && message.from.startsWith("agent:")).map(message => message.body)
    if (over) {
      expect(state()).toEqual(before)
      expect(answers).toEqual([point.startsWith("work") ? "Nearly there." : "From the record."])
    } else if (late) {
      expect(state()).toMatchObject({ state: "failed", reason: "interrupted", answer: null, asks: [] })
      expect(answers).toEqual([])
    } else {
      expect(state()).toMatchObject({ state: "answered", asks: [{ kind: "pass_on", line: "a green button" }] })
      expect(answers).toEqual(["After the start."])
      expect(state().answer!.asOf!).toBeLessThan(state().until)
    }
    // Sent again by a service that never heard of the end: nothing happens twice.
    expect((await engine.run({ kind: "turn.deliver", ...deliveryFor(state().to, state().at) }, "person:eva")).ok).toBe(true)
    expect(engine.read.messages(0, 1000).filter(message => message.turn === "t_01J8" && message.from.startsWith("agent:"))).toHaveLength(answers.length)
    // No session is left behind on paper, and what was cut off counts.
    expect(engine.read.openRuns()).toEqual([])
    if (point.startsWith("short")) expect(engine.read.talkToday().usd).toBeGreaterThan(0)
    if (point === "work-hold") {
      // Her session is gone with the engine. The wish to wait is not.
      const { read } = engine
      while (read.holds()[0]!.state === "held") { if (Date.now() > end) throw new Error("It is never put down."); await Bun.sleep(5) }
      expect(read.holds()).toMatchObject([{ state: "put-down", task: "T1", by: "person:eva" }])
      await Bun.sleep(300)
      expect(read.running().filter(attempt => attempt.task === "T1")).toEqual([])
      expect((await engine.run({ kind: "work.release", attempt: read.holds()[0]!.attempt, words: "" }, "person:eva")).ok).toBe(true)
    }
    const done = Date.now() + 60_000
    while (engine.read.goals()[0]!.state !== "done") { if (Date.now() > done) throw new Error(story(engine)); await Bun.sleep(5) }
  } finally { await engine?.stop(); at.close() }
}, 180_000)

for (const point of BETWEEN) test(`killed while colleagues talk, at "${point}": the work comes to its end, and nobody looks a third time`, async () => {
  const at = bench(START), zero = Date.now(), home = join(at.dir, "computers")
  let engine: Engine | null = null
  mkdirSync(join(at.dir, "state"), { recursive: true })
  try {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "killed-between.ts"), at.dir, String(zero), point], { stdout: "ignore", stderr: "pipe" })
    const [errors] = await Promise.all([new Response(child.stderr).text(), child.exited])
    expect(errors).toBe("")
    expect(child.signalCode).toBe("SIGKILL")
    expect(readFileSync(join(at.dir, "died"), "utf8")).toBe(point)
    const clock = fastClock(zero, 20), { cast, short } = disagree(() => {})
    const next: Engine = engine = createEngine({
      profile: profileFor(at.repo, LOOKS), state: join(at.dir, "state"), clock, random: () => 1, freeMb: () => 4096, driver: folderDriver(home), userTest: honestUser(home), crew: crewWith(),
      harnesses: [scriptedProvider(actor => (actor.spec.attempt > 0 ? play(cast, () => next)(actor) : short(actor)), clock)],
    })
    await engine.start()
    const done = Date.now() + 75_000, { read } = engine
    while (read.goals()[0]!.state !== "done") { if (Date.now() > done) throw new Error(`${JSON.stringify(read.exchanges(0))}\n${story(engine)}`); await Bun.sleep(5) }
    // The finding was never lost, and nothing is left open.
    expect(read.findings("G1").map(finding => finding.state)).toEqual(["fixed"])
    expect(read.openRuns()).toEqual([])
    const talks = read.exchanges(0)
    expect(talks.filter(talk => ["talking", "look-again"].includes(talk.state))).toEqual([])
    expect(read.exchangesOn("G1", "T1").filter(talk => talk.looked).length).toBeLessThanOrEqual(1)
    expect(read.messagesOn("T1").filter(message => message.kind === "finding" && !message.exchange)).toHaveLength(1)
  } finally { await engine?.stop(); at.close() }
}, 210_000)
