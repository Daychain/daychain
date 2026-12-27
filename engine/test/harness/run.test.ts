import { afterEach, describe, expect, test } from "bun:test"
import type { Grant, HarnessProvider } from "../../src/contract.ts"
import { createChannel } from "../../src/harness/channel.ts"
import { type Actor, scriptedProvider } from "../../src/harness/scripted.ts"
import { runSession } from "../../src/harness/run.ts"
import { coder, factory, folderComputer, handClock } from "../tools/support.ts"

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

const handover = { status: "done", blockedBecause: "", handoff: { summary: "Did it.", done: ["a"], notDone: [], issues: [], files: ["src/a.ts"], next: "Review." } }
const forever = (actor: Actor) => new Promise<void>((resolve) => actor.signal.addEventListener("abort", () => resolve()))
const until = async (holds: () => boolean) => {
  for (let i = 0; i < 400 && !holds(); i++) await Bun.sleep(5)
  expect(holds()).toBe(true)
}

async function start(play: ((actor: Actor) => Promise<void>) | HarnessProvider, grant: Partial<Grant> = {}, limits = { minutes: 10, turns: 5, usd: 1 }) {
  const time = handClock()
  const box = folderComputer({ "src/a.ts": "one" }, { "npm test": { exitCode: 1, stdout: "red", ms: 42 } })
  await box.ready
  const hub = factory({ clock: time.clock })
  cleanups.push(hub.server.stop, box.computer.destroy)
  const provider = typeof play === "function" ? scriptedProvider(play, time.clock) : play
  const options = { provider, server: hub.server, ledger: hub.ledger, clock: time.clock, grant: coder(grant), computer: box.computer, pick: { harness: "scripted", model: "none", effort: "" }, system: "", brief: "", limits }
  return { ...hub, ...box, time, options, run: runSession(options) }
}

describe("how a session ends", () => {
  test("with the agent's own handover, in which the commands are the engine's", async () => {
    const { run, time, ledger } = await start(async (agent) => {
      await agent.call("run", { check: "test" })
      agent.usage({ fresh: 10, cached: 20, output: 5, cost: 0.25 })
      expect((await agent.call("finish", handover)).ok).toBe(true)
      await forever(agent)
    })
    await until(() => ledger.of(1).over)
    await time.advance(300)
    expect(await run.done).toEqual({
      end: "done",
      detail: "",
      blockedOn: null,
      handoff: { attempt: 1, ...handover.handoff, commands: [{ command: ["npm", "test"], exitCode: 1, ms: 42 }], derived: false },
      cost: 0.25,
      tokens: { fresh: 10, cached: 20, output: 5 },
      turns: 1,
      ms: 300,
    })
    expect(time.waiting()).toBe(0)
    expect(() => ledger.of(1)).toThrow()
  })

  test("blocked, with the agent's reason", async () => {
    const { run } = await start(async (agent) => void (await agent.call("finish", { ...handover, status: "blocked", blockedBecause: "The task asks for two opposite things." })))
    expect(await run.done).toMatchObject({ end: "blocked", detail: "The task asks for two opposite things.", handoff: { derived: false } })
  })

  test("without a handover the engine writes one from what it saw", async () => {
    const { run } = await start(async (agent) => {
      await agent.call("write", { path: "src/b.ts", content: "x" })
      await agent.call("run", { check: "test" })
      agent.say("I think ")
      agent.say("it is fine.")
    })
    const { end, handoff } = await run.done
    expect(end).toBe("no_finish")
    expect(handoff).toMatchObject({ derived: true, done: [], files: ["src/b.ts"], commands: [{ command: ["npm", "test"], exitCode: 1 }] })
    expect(handoff.summary).toContain("I think it is fine.")
    expect(handoff.notDone).toHaveLength(1)
  })

  test("two wrong handovers end it", async () => {
    const { run, ledger, time } = await start(async (agent) => {
      await agent.call("finish", {})
      await agent.call("finish", { status: "done" })
      await forever(agent)
    })
    await until(() => ledger.of(1).over)
    await time.advance(300)
    expect(await run.done).toMatchObject({ end: "no_finish", detail: "Its handover was not in the right form, twice.", handoff: { derived: true } })
  })

  test("an answer with nothing in it is the provider's fault, also after work; silence with something behind it is the agent's", async () => {
    const ended = async (play: (actor: Actor) => Promise<void>) => (await start(play)).run.done
    // No reply at all, a reply without a word, and one that comes after real work.
    for (const nothing of [async () => {}, async (agent: Actor) => agent.usage({ fresh: 900 }), async (agent: Actor) => { agent.usage({ fresh: 900, output: 30 }); await agent.call("read", { path: "src/a.ts" }); agent.usage({ fresh: 950 }) }])
      expect(await ended(nothing)).toMatchObject({ end: "unavailable", detail: "The model answered with nothing: no words, no step and no tokens." })
    // It thought, or its provider counts no tokens but it did something.
    for (const something of [async (agent: Actor) => agent.usage({ fresh: 900, output: 30 }), async (agent: Actor) => void (await agent.call("read", { path: "src/a.ts" })), async (agent: Actor) => { agent.usage({ fresh: 900 }); agent.say("I am done.") }, async (agent: Actor) => { agent.usage({ fresh: 900, output: 30 }); agent.usage({ cost: 0.01 }) }])
      expect(await ended(something)).toMatchObject({ end: "no_finish" })
  })

  test("a harness that breaks is not the task's fault", async () => {
    const { run } = await start(async () => Promise.reject(new Error("segfault")))
    expect(await run.done).toMatchObject({ end: "crashed", detail: "segfault", handoff: { derived: true, issues: [{ what: "segfault" }] } })
  })
})

describe("limits", () => {
  test("minutes", async () => {
    const { run, time } = await start(forever)
    await time.advance(9 * 60_000)
    await time.advance(61_000)
    expect(await run.done).toMatchObject({ end: "limit", detail: "It worked longer than the 10 minutes it was allowed.", ms: 601_000 })
  })

  test("money and turns, counted as they are spent", async () => {
    const dear = await start(async (agent) => {
      agent.usage({ output: 1, cost: 0.9 })
      agent.usage({ output: 1, cost: 0.2 })
      await forever(agent)
    })
    expect(await dear.run.done).toMatchObject({ end: "limit", cost: 1.1, detail: "It spent more than the $1 it was allowed." })
    const long = await start(async (agent) => {
      for (let i = 0; i < 6; i++) agent.usage({ output: 1 })
      await forever(agent)
    })
    expect(await long.run.done).toMatchObject({ end: "limit", turns: 6 })
    const corrected = await start(async (agent) => {
      for (let i = 0; i < 5; i++) agent.usage({ output: 1 })
      agent.usage({ cost: 0.5 })
    })
    expect(await corrected.run.done).toMatchObject({ end: "no_finish", turns: 5, cost: 0.5 })
  })

  test("a handover that was accepted counts, also when a limit is reached afterwards", async () => {
    const { run } = await start(async (agent) => {
      await agent.call("finish", handover)
      for (let i = 0; i < 9; i++) agent.usage({ output: 1 })
      await forever(agent)
    })
    expect((await run.done).end).toBe("done")
  })
})

describe("stopping and steering", () => {
  test("a message reaches the agent", async () => {
    const { run } = await start(async (agent) => {
      while (agent.heard.length === 0) await Bun.sleep(2)
      agent.say(`heard: ${agent.heard[0]}`)
    })
    await run.send("Use tabs.")
    expect((await run.done).handoff.summary).toContain("heard: Use tabs.")
  })

  test("stopping closes the tools at once, before the process is gone", async () => {
    let token = { url: "", token: "" }
    const events = createChannel<any>()
    const stubborn: HarnessProvider = {
      id: "stubborn",
      probe: async () => ({ ok: true, reason: "", version: "1", steer: false, metered: false, toolsOff: true }),
      start(spec) {
        token = spec.tools
        return { events, send: async () => {}, stop: () => new Promise(() => {}) }
      },
    }
    const { run, time, text } = await start(stubborn)
    const stopping = run.stop("Enough.")
    const late = await fetch(token.url, { method: "POST", headers: { authorization: `Bearer ${token.token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "write", arguments: { path: "src/a.ts", content: "late" } } }) })
    expect(late.status).toBe(401)
    expect(await text("src/a.ts")).toBe("one")
    // It never reacts, and still the engine is not kept waiting for more than ten seconds.
    await time.advance(10_000)
    await stopping
    expect(await run.done).toMatchObject({ end: "stopped", detail: "Enough.", ms: 10_000 })
  })

  test("the same attempt cannot run twice at once, and a failed start leaves nothing open", async () => {
    const { run, options, ledger, server } = await start(forever)
    expect(() => runSession(options)).toThrow("already has an open session")
    await run.stop("x")
    await run.done
    const broken = { ...options, provider: { ...options.provider, start: () => { throw new Error("no") } } }
    expect(() => runSession(broken)).toThrow("no")
    ledger.open(1)
    server.open(options.grant, null).close()
  })
})
