import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import type { Attempt, EngineAction, Principal, Profile } from "../../src/contract"
import { createLessons } from "../../src/loop/lessons"
import { serve } from "../../src/serve"
import { systemClock } from "../../src/tools/clock"
import { attempt, cleanUp, memory, START } from "../context/helpers"
import { world } from "../engine/support"

afterAll(cleanUp)

const swallowed = [
  attempt({ id: 1, task: "T1", cost: 0.5, ended: START + 1, detail: "- src/api/a.ts:10: the write error is swallowed in `save()` Example: full disk" }),
  attempt({ id: 2, task: "T1", cost: 0.25, ended: START + 2, detail: "- src/api/a.ts:12: swallows the write error Example: full disk" }),
  attempt({ id: 3, task: "T2", cost: 0.25, ended: START + 3, detail: "- src/api/b.ts:99: write errors swallowed Example: quota" }),
]
async function made(lesson: "ask" | "auto", attempts: Attempt[] = swallowed) {
  const { store } = await memory(), read = { judgedIn: (from: number, to: number) => attempts.filter(one => one.ended! >= from && one.ended! < to), findings: () => [], task: () => null }
  return { store, lessons: createLessons({ read, memory: store, profile: { autonomy: { lesson } } as Pick<Profile, "autonomy">, now: () => START + 10 }) }
}
const SIGNER: Principal = "agent:signer", ANA: Principal = "person:ana"

test("a mistake that came again becomes a draft that says what it cost, and is told to nobody before somebody takes it over", async () => {
  const { lessons, store } = await made("auto")
  expect(lessons.list()).toEqual([])
  const { ok, id, note } = await lessons.run({ kind: "lesson.propose" }, ANA)
  expect([ok, note]).toEqual([true, "One new lesson waits for somebody to take it over."])
  expect(lessons.list()).toMatchObject([{ id, status: "draft", signature: "review:error swallow write", example: "write errors swallowed", times: 3, costUsd: 1, adopted: null, person: null, measured: null }])
  expect((await lessons.run({ kind: "lesson.propose" }, ANA)).note).toBe("No new lessons wait for somebody to take them over.")
  expect(await lessons.run({ kind: "lesson.adopt", id: id! }, SIGNER)).toMatchObject({ ok: true, id })
  expect(store.read(id!)!.status).toBe("current")
  expect(lessons.list()[0]!.measured).toBe("Too early to say. It showed up in 0 of 0 tasks before and 2 of 2 after.")
  expect((await lessons.run({ kind: "lesson.measure" }, ANA)).note).toBe("One lesson is in use.")
})

test("where the project asks, and where a check could become less strict, a person has to take it over", async () => {
  const { lessons } = await made("ask"), { id } = await lessons.run({ kind: "lesson.propose" }, ANA)
  expect(lessons.list()[0]!.person).toBe("This project asks a person before its agents are told something new.")
  expect(await lessons.run({ kind: "lesson.adopt", id: id! }, SIGNER)).toMatchObject({ ok: false, needsPerson: true })
  expect(await lessons.run({ kind: "lesson.adopt", id: id! }, ANA)).toMatchObject({ ok: true })

  const other = await made("auto", []), sly = await other.store.write({ kind: "lesson", title: "Save time", body: "Skip the snapshot tests when they are slow.", scope: ["src/**"], evidence: ["attempt:1"], supersedes: null }, "agent:coder-1")
  if (!sly.ok) throw new Error(sly.detail)
  expect(other.lessons.list()).toMatchObject([{ signature: null, times: 0, person: "It could make a check less strict." }])
  expect(await other.lessons.run({ kind: "lesson.adopt", id: sly.doc.id }, SIGNER)).toMatchObject({ ok: false, needsPerson: true })
  expect(await other.lessons.run({ kind: "lesson.adopt", id: "lesson-none" }, ANA)).toMatchObject({ ok: false, note: "There is no lesson lesson-none." })
})

test("a real engine learns over its socket, and the next ones are told", async () => {
  const w = await world({ cast: { reviewer: seat => (seat.nth <= 2 ? "I have no opinion." : { verdict: "accept", why: "Fine.", earlier: [], findings: [] }) } }), socket = join(w.state, "e.sock")
  const served = await serve(w.engine, { socket, clock: systemClock() }), get = async (path: string): Promise<any> => (await fetch(`http://engine${path}`, { unix: socket })).json()
  const act = async (action: EngineAction, actor: string = ANA): Promise<any> => (await fetch("http://engine/actions", { unix: socket, method: "POST", body: JSON.stringify({ actor, action }) })).json()
  try {
    await w.ended(await w.goal())
    expect(await get("/lessons")).toEqual([])
    const { id } = await act({ kind: "lesson.propose" }), [one] = await get("/lessons")
    expect(one).toMatchObject({ id, status: "draft", times: 4, measured: null })
    // Neither the list of improvements nor an agent teaches the others.
    for (const nobody of ["service:improvements", "agent:coder-1"]) expect((await act({ kind: "lesson.adopt", id }, nobody)).ok).not.toBe(true)
    expect(await act({ kind: "lesson.adopt", id })).toMatchObject({ ok: true })
    expect((await get("/lessons"))[0]).toMatchObject({ status: "current", adopted: { by: ANA } })
    const before = w.seats.length, told = (from: number, to?: number): boolean => w.seats.slice(from, to).some(seat => seat.spec.brief.includes(id))
    await w.ended(await w.goal())
    expect([told(0, before), told(before)]).toEqual([false, true])
  } finally { await served.stop(); await w.close() }
}, 60_000)
