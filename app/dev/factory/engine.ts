// The engine of a made-up project, as a process that the service starts like every other. It is the real engine: only the
// models are played, by team.ts, and its computers are folders. The mock tells it over a socket of its own what shall happen.

import { join } from "node:path"
import { parseArgs } from "node:util"
import { parseProfile } from "../../../engine/src/core"
import type { Principal } from "../../../engine/src/contract"
import { createEngine, type Engine } from "../../../engine/src/engine"
import { scriptedProvider } from "../../../engine/src/harness/scripted"
import { serve, type Served } from "../../../engine/src/serve"
import { folderDriver, play, recipe } from "../../../engine/test/engine/support"
import { resolve } from "../../../factory/src/index"
import { pastClock } from "./clock"
import { idOf, SMALL_TALK, WISHES } from "./garden"
import { createStops, createTeam } from "./team"

/** Where the mock talks to it, in the folder of the service. */
export const doorOf = (home: string): string => join(home, "do.sock")

/** Nothing waits for a place here, and nothing ends while somebody looks at a screen for hours. */
const PROFILE = `
gate: all
roles:
  default: [{ harness: scripted, model: small }]
  coder: [{ harness: scripted, model: small }, { harness: scripted, model: medium }]
  senior: [{ harness: scripted, model: big }]
  reviewer: [{ harness: scripted, model: judge }]
  signer: [{ harness: scripted, model: signer }]
  rescuer: [{ harness: scripted, model: big }]
limits: { slots: 12 }
budgets: { dayUsd: 40, taskUsd: 6, attemptMinutes: 1440, attemptTurns: 2000 }
autonomy: { plan: ask, change: auto, merge: auto }`
/** A shop with a page, so that a promise is tried in a browser and leaves a picture. */
const RECIPE = { ...recipe, services: [{ name: "shop", command: ["shop"], port: 3000, ready: "/", readySeconds: 30 }] }
/** Long enough for everything that has happened, with the last of it a few minutes ago. */
const HOURS = 5.7

async function main(): Promise<void> {
  const text = { type: "string" } as const
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { project: text, home: text, state: text, socket: text, zone: text, pool: text, "computers-mb": text } })
  const home = values.home!
  const { inForce } = await resolve({ tree: positionals[0]!, home })
  const { profile: agreed } = inForce!.projects.find(({ id }) => id === values.project)!
  const clock = pastClock(HOURS)
  const stops = createStops()
  const wishes = structuredClone(WISHES)
  const team = createTeam({ engine: () => engine, now: clock.now, pass: clock.pass, stops, wishes })
  const profile = parseProfile(`${PROFILE}\nname: ${JSON.stringify(agreed.name)}\nbranch: ${JSON.stringify(agreed.branch)}`, agreed.repo, RECIPE)
  const work = play(team.cast, () => engine)
  // Whoever is written to reads it in a short session, which is no attempt at a task and has no part in the cast.
  const played: typeof work = async (actor) => {
    if (actor.spec.attempt > 0) return work(actor)
    actor.usage({ fresh: 500, output: 40, cost: 0.002 })
    actor.say("I read it, and I take it along in my next step.")
  }
  const engine: Engine = createEngine({
    // What a goal may cost when nobody says it is agreed with the factory.
    profile: { ...profile, budgets: { ...profile.budgets, goalUsd: inForce!.budgets.goalUsd } },
    state: values.state!, clock, random: () => 1, freeMb: () => 64_000, startAt: "HEAD",
    driver: team.checked(folderDriver(join(values.state!, "computers"))), userTest: team.userTest, harnesses: [scriptedProvider(played, clock)],
    crew: { seats: inForce!.crew, manner: inForce!.manner }, ...(values.zone ? { zone: values.zone } : {}),
  })
  await engine.start()
  const open = () => serve(engine, { socket: values.socket!, clock })
  let served: Served | null = await open()
  const { read } = engine

  /** Waits for something, and lets the clock run on meanwhile, so that the pauses of the engine are short. */
  async function until(what: string, done: () => boolean, ms = 40_000): Promise<void> {
    for (const end = Date.now() + ms; !done(); await Bun.sleep(10)) {
      if (Date.now() > end) throw new Error(`This never happened: ${what}.`)
      clock.pass(0.02)
    }
  }
  /** Whether it happens within a second. */
  async function soon(done: () => boolean): Promise<boolean> {
    for (const end = Date.now() + 1_000; !done(); await Bun.sleep(20)) if (Date.now() > end) return false
    return true
  }
  /** A morning in the Garden shop: what was wished for, one after the other, up to where a person is needed. */
  async function fill(by: Principal): Promise<string> {
    for (const each of WISHES) {
      // Those that stand still keep the money set aside for them. With less than this the others would wait for it.
      const made = await engine.run({ kind: "goal.create", title: each.title, body: each.text, budgetUsd: 20, origin: null }, by)
      const goal = made.id!
      const open = () => read.questions().find((question) => question.goal === goal && question.answer === null)
      await until(`the plan for "${each.title}"`, () => !!open())
      if (each.waits) continue
      clock.pass(12)
      const plan = open()!
      await engine.run({ kind: "question.answer", question: plan.id, option: plan.options[0]!.key, text: "" }, by)
      const { stand, done } = each.rests ?? { stand: 0, done: 0 }
      await until(`the rest of "${each.title}"`, () => (each.rests ? stops.count() === stand && read.tasks().filter((task) => task.goal === goal && task.status === "done").length === done : read.goal(goal)!.state === "done"))
    }
    clock.pass(HOURS * 60)
    return "goals in every state"
  }

  let told = 0
  async function tellAll(by: Principal): Promise<string> {
    const at = read.attempts(0).filter(({ outcome }) => outcome === "running")
    const refused: string[] = []
    for (const { id } of at) {
      const said = await engine.run({ kind: "agent.message", attempt: id, text: SMALL_TALK[told++ % SMALL_TALK.length]! }, by)
      if (!said.ok) refused.push(said.note)
    }
    return refused.length ? `The engine refused ${refused.length} of ${at.length}: ${refused[0]}` : `${at.length} were told something.`
  }
  const orders: Record<string, (by: Principal) => Promise<string> | string> = {
    fill,
    present: () => (clock.pass(HOURS * 60), "a new project"),
    async question() {
      const before = read.questions().length
      // Not everybody may ask, and nobody without end. Then the next one does.
      for (let left = stops.count(); left > 0; left--) {
        stops.tell("question")
        if (await soon(() => read.questions().length > before)) return "An agent asks something."
      }
      return stops.count() ? "Nobody who works now may ask any more. Answer something, or let somebody go on." : "No agent works that could ask. Make a goal first, and say yes to its plan."
    },
    go: () => (stops.tell("go") ? `One of them goes on. ${stops.count()} still wait.` : "Nobody waits."),
    /** The person tells everybody at work something, and each answers. */
    talk: (by) => tellAll(by),
    /** The engine itself tells them. A person is held back after a few messages, so this makes the long history and the load to measure under. */
    load: () => tellAll("system"),
    /** Tries a finished goal once more, and this time a promise does not hold. */
    async fail(by) {
      const goal = read.goals().findLast(({ state, title }) => state === "done" && wishes.some((wish) => wish.title === title))
      if (!goal) return "No goal is done, so no promise can fail."
      team.breakPromise(idOf(wishes.find(({ title }) => title === goal.title)!, 2))
      return (await engine.run({ kind: "validation.run", goal: goal.id }, by)).note
    },
    async silent() {
      await served?.stop()
      served = null
      return "The engine does not answer any more."
    },
    async speaks() {
      served ??= await open()
      return "The engine answers again."
    },
  }
  const door = Bun.serve({
    unix: doorOf(home),
    idleTimeout: 0,
    async fetch(request) {
      const { word, by } = (await request.json()) as { word: string; by: string }
      const order = Object.hasOwn(orders, word) ? orders[word]! : null
      try {
        return new Response(order ? await order(`person:${by}`) : `There is no "${word}".`, { status: order ? 200 : 404 })
      } catch (error) {
        return new Response((error as Error).message, { status: 500 })
      }
    },
  })
  const end = async (): Promise<void> => {
    await door.stop(true)
    await served?.stop()
    await engine.stop()
    process.exit(0)
  }
  process.once("SIGTERM", end).once("SIGINT", end)
  // The service is gone when nothing can come from it any more.
  for await (const _ of Bun.stdin.stream());
  await end()
}

if (import.meta.main) await main()
