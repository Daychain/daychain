// What happened: in the right order, once each, also over a break, and only for whoever may see it. And waiting for something without a stream.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GOOD } from "../../engine/test/engine/support"
import { LIMITS, type StreamItem } from "../contract"
import type { Output } from "../operations"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, ahead = 0
// A goal whose title begins with "Waited" gets a plan that nobody can use, so it stands still and needs a person. Any other goal after the first one finds
// nothing left to change, and is done at once.
beforeAll(async () => { s = await startStand({ engine: { cast: { plan: seat => (/Waited/.test(seat.spec.brief) ? { tasks: [] } : GOOD.plan(seat)) } }, beatMs: 60, now: () => Date.now() + ahead }) }, 60_000)
afterAll(() => s.stop())

type Event = Output<"events.stream">
/** Reads a stream until `enough`, and hangs up. */
async function follow(o: { as: Parameters<Inner["as"]>[0]; input?: object; enough(events: Event[], items: StreamItem[]): boolean; ms?: number; meanwhile?: () => Promise<unknown> }): Promise<{ events: Event[]; items: StreamItem[] }> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), o.ms ?? 10_000), events: Event[] = [], items: StreamItem[] = [], answer = await s.as(o.as).any("events.stream", o.input ?? {}, { signal: stop.signal })
  if (answer.got !== "stream") throw new Error(JSON.stringify(answer))
  const going = (async () => { for await (const item of answer.events) { items.push(item); if ("data" in item) events.push(item.data as Event); if (o.enough(events, items)) break } })().catch(error => { if (!stop.signal.aborted) throw error })
  await o.meanwhile?.()
  await going
  clearTimeout(timer)
  stop.abort()
  return { events, items }
}
const markNow = async (): Promise<string> => (await s.as("owner").call("records.list", { limit: 1 })).mark!
const goal = async (title: string): Promise<string> => (await s.as("owner").call("goals.create", { project: GREETER, title, budgetUsd: 5 })).id

test("a goal can be followed from its start to its end, each event once and in order", async () => {
  const after = await markNow(), { events } = await follow({ as: "owner", input: { after }, enough: events => events.some(event => event.type === "goal.done"), meanwhile: () => goal("Followed") })
  const numbers = events.map(event => Number(event.mark.split("_")[2]))
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
  expect(new Set(numbers).size).toBe(numbers.length)
  expect(events.map(event => event.type)).toEqual(expect.arrayContaining(["goal.changed", "task.merged", "goal.done"]))
  // Read afterwards in one answer it is the same.
  const since = await s.as("owner").call("events.since", { mark: after, limit: 500 })
  expect(since.items.slice(0, events.length)).toEqual(events)
  expect(since.words.length).toBeGreaterThan(10)
}, 20_000)
test("after a break in the middle it goes on where it stopped, and nothing is missing or there twice", async () => {
  const after = await markNow()
  await goal("In two halves")
  const first = await follow({ as: "owner", input: { after }, enough: events => events.length >= 4 })
  await s.again()
  const second = await follow({ as: "owner", input: { after: first.events.at(-1)!.mark }, enough: events => events.some(event => event.type === "goal.changed" && /finished/.test(event.says)), ms: 20_000 })
  expect(second.events.length).toBeGreaterThan(20)
  const whole = (await s.as("owner").call("events.since", { mark: after, limit: 500 })).items, both = [...first.events, ...second.events]
  expect(whole.slice(0, both.length)).toEqual(both)
}, 30_000)
test("the events of an engine are read on from their place after a start, and not a second time", async () => {
  const count = async (): Promise<number> => (s.api as unknown as object, (await import("bun:sqlite")).Database.open(`${s.home}/service/api.db`, { readonly: true }).query("SELECT COUNT(*) n FROM event WHERE type = 'goal.done'").get() as { n: number }).n
  const before = await count()
  expect(before).toBeGreaterThan(0)
  await s.again()
  await Bun.sleep(300)
  expect(await count()).toBe(before)
})
test("what only the service sees is told like everything else, and what is for one person only to that person and to owners", async () => {
  const after = await markNow(), { id } = await s.as("member").call("me.get", {}).then(({ person }) => person), seen = async (as: Parameters<Inner["as"]>[0]) => (await s.as(as).call("events.since", { mark: after })).items.map(({ type, id }) => ({ type, id }))
  s.api.tell({ type: "trouble.began", project: null, id: "docker", says: "Docker does not answer." })
  s.api.tell({ type: "chat.answered", project: GREETER, id: "c_1", says: "The Orchestrator answered in a conversation.", only: { people: [id], program: null } })
  expect(await seen("viewer")).toEqual([{ type: "trouble.began", id: "docker" }])
  expect(await seen("member")).toEqual([{ type: "trouble.began", id: "docker" }, { type: "chat.answered", id: "c_1" }])
})
test("what was said in a closed room is told to its people alone, and no owner is one by being an owner", async () => {
  const after = await markNow(), { id } = await s.as("member").call("me.get", {}).then(({ person }) => person), seen = async (as: Parameters<Inner["as"]>[0]) => (await s.as(as).call("events.since", { mark: after })).items.map(({ type, id }) => ({ type, id }))
  s.api.tell({ type: "message.posted", project: GREETER, id: "m_1", says: "Somebody wrote in a room that is not open.", only: { people: [id], program: null, closed: true } })
  expect(await seen("owner")).toEqual([])
  expect(await seen("member")).toEqual([{ type: "message.posted", id: "m_1" }])
})
test("a mark that is too old, or from somewhere else, is told and not passed over", async () => {
  const old = await markNow()
  expect(await s.as("owner").any("events.since", { mark: "ev_zzzz_1" })).toMatchObject({ got: "problem", problem: { code: "gone" } })
  const { items } = await follow({ as: "owner", input: { after: "ev_zzzz_1" }, enough: (_, items) => items.some(item => "gap" in item) })
  expect(items.filter(item => !("still" in item))[0]).toMatchObject({ gap: true })
  // Two weeks later what came after the mark is not kept any more.
  await goal("Old news")
  await s.as("owner").call("events.wait", { of: "factory", until: "changed", after: old, seconds: 5 })
  // The engine of the test lives faster than we do.
  ahead += LIMITS.eventMs + 24 * 3_600_000
  await s.again()
  expect(await s.as("owner").any("events.since", { mark: old })).toMatchObject({ got: "problem", problem: { code: "gone" } })
  ahead = 0
  await s.again()
})
test("a quiet stream says that it is still there", async () => {
  const response = await fetch(`${s.url}/api/v1/events`, { headers: { authorization: `Bearer ${(await s.person("owner")).token}` } }), reader = response.body!.getReader()
  expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/event-stream"])
  let text = ""
  while (!text.includes(": still")) text += new TextDecoder().decode((await reader.read()).value)
  expect(text.startsWith(": here\n\n")).toBe(true)
  await reader.cancel()
})
test("a program hears only of its projects, and of requests only its own", async () => {
  const one = await s.program({ projects: [DEMO] }), other = await s.programOf("owner", { may: ["run"], role: "owner" }), after = await markNow()
  const { events } = await follow({ as: one, input: { after }, enough: events => events.length >= 1, ms: 700, async meanwhile() { await goal("Not for everybody"); await s.api.call(other.caller, "limits.set", { project: DEMO, dayUsd: 99 }, { key: "ask-for-a-limit" }); await s.api.call(other.caller, "limits.set", { project: GREETER, dayUsd: 99 }, { key: "ask-for-a-limit-2" }) } })
  expect(events.filter(event => event.project === GREETER || event.type.startsWith("ask."))).toEqual([])
  expect((await s.as(other.signIn).call("events.since", { mark: after, types: ["ask."] })).items.map(event => event.type)).toEqual(["ask.made"])
  // Vera is no owner, and it is not her program.
  expect((await s.as("viewer").call("events.since", { mark: after, types: ["ask."] })).items).toEqual([])
})
test("a program that is shut out hears nothing more from that moment", async () => {
  const { caller, signIn } = await s.programOf("owner"), answer = await fetch(`${s.url}/api/v1/events`, { headers: { authorization: `Bearer ${signIn.token}` } }), reader = answer.body!.getReader()
  await reader.read()
  await s.as("owner").call("programs.stop", { program: caller.program.id })
  let text = ""
  for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value) }
  expect(text).not.toContain("goal.")
})

describe("waiting for something", () => {
  test("it answers when a goal needs a person, and at once when it is so already", async () => {
    const id = await goal("Waited for"), began = Date.now(), end = await s.as("owner").call("events.wait", { of: id, project: GREETER, seconds: 20 })
    expect(end).toMatchObject({ reached: true, state: "needs-you", words: expect.stringContaining("stands still") })
    const again = Date.now()
    expect(await s.as("owner").call("events.wait", { of: id })).toMatchObject({ reached: true, state: "needs-you" })
    expect(Date.now() - again).toBeLessThan(500)
    expect(again - began).toBeLessThan(15_000)
    // It stands with everything else that waits on somebody.
    expect((await s.as("owner").call("factory.status", {})).waiting).toContainEqual(expect.objectContaining({ kind: "approval", id, you: true }))
    await s.as("owner").call("goals.cancel", { project: GREETER, goal: id })
    expect(await s.as("owner").call("events.wait", { of: id, until: "done" })).toMatchObject({ reached: true, state: "failed" })
  }, 30_000)
  test("after its time it says how things stand", async () => {
    const { caller, signIn } = await s.programOf("owner", { may: ["run"], role: "owner" }), ask = await s.api.call(caller, "limits.set", { project: GREETER, dayUsd: 120 }, { key: "wait-for-this-one" })
    if (ask.got !== "ask") throw new Error(JSON.stringify(ask))
    expect(await s.as(signIn).call("events.wait", { of: ask.ask.code, seconds: 1 })).toMatchObject({ reached: false, state: "waiting" })
    const waiting = s.as(signIn).call("events.wait", { of: ask.ask.id, seconds: 20 })
    await s.settle(ask.ask.code)
    expect(await waiting).toMatchObject({ reached: true, state: "done", words: expect.stringContaining("said yes") })
  }, 30_000)
  test("many can wait at the same time, and whoever hangs up is forgotten", async () => {
    const id = await goal("Waited for by many"), stop = new AbortController(), left = s.as("owner").any("events.wait", { of: id, until: "changed", seconds: 30 }, { signal: stop.signal }).catch(error => (error as Error).name)
    const waits = Array.from({ length: 30 }, () => s.as("owner").call("events.wait", { of: id, project: GREETER, seconds: 20 }))
    stop.abort()
    for (const end of await Promise.all(waits)) expect(end).toMatchObject({ reached: true, state: "needs-you" })
    await left
  }, 30_000)
  test("something that is not there is said at once", async () => expect(await s.as("owner").any("events.wait", { of: "G999", seconds: 5 })).toMatchObject({ got: "problem", problem: { code: "not-found" } }))
})
