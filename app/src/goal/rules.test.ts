// The rules of a goal without a screen: what is green, what comes next, and how the record becomes words.

import { describe, expect, it } from "vitest"
import type { Item } from "../calls"
import { checksOf, standsChange, wordsOfMaker, type Change } from "./made"
import { sayGoal } from "./now"
import { pointsOf, provenIn, whoTried } from "./points"
import { saidIn } from "./said"
import { beginWith, talkOf, type Chat } from "./title"
import { agent, anna, check, colleague, picture, plan, seen, task } from "./samples"
import { groupOf, leftAlone, nextOf, pointsFor, teamOf } from "./steps"
import { doing, namesOf, pointsSaid, standsTask, tidy, toldOf } from "./words"

const proof = [seen("e-1"), seen("e-3")]
const points = (more: Parameters<typeof picture>[0] = {}, goal: Parameters<typeof picture>[1] = {}, there: typeof proof | null = proof) => pointsOf({ ...picture(more, goal), plan, proof: there })

describe("a point", () => {
  it("is green only when it held and there is something to look at", () => {
    const [first, second, third] = points()
    expect([first!.state, first!.how, first!.at]).toEqual(["done", "Tried in a browser", 2_000])
    expect(second!.state).not.toBe("done")
    expect(second!.how).toBe("Nothing shows it")
    expect([third!.state, third!.how]).toEqual(["wrong", "It does not hold"])
    expect(provenIn(points())).toBe(1)
  })

  it("is not green while what was seen is not here, or belongs to another try", () => {
    expect(provenIn(points({}, {}, null))).toBe(0)
    expect(points({}, {}, null)[0]!.how).toBe("What was seen is not here")
    expect(provenIn(points({}, {}, [seen("e-1", { run: "run-0" })]))).toBe(0)
  })

  it("that nobody tried is never more than made, also when the goal says that it is done", () => {
    for (const state of ["running", "validating", "done", "done_with_exceptions", "canceled", "paused"] as const) expect(provenIn(points({ validation: null }, { state }))).toBe(0)
    expect(points({ validation: null })[0]!.how).toBe("Made, not tried yet")
    expect(points({ validation: null }, { state: "done" })[0]!.how).toBe("Nobody tried it")
  })

  it("does not say that it is being made while the goal stands still", () => {
    const tasks = [task("T4", { status: "in_progress", stage: "code" }), task("T5")]
    expect(points({ validation: null, tasks }).map(({ how }) => how)).toEqual(["Being made", "Being made", "Not started"])
    expect(points({ validation: null, tasks }, { state: "paused" })[0]!.how).toBe("Begun, and stands still")
  })

  it("that did not hold is repaired, then waits to be tried again, and is not green before that", () => {
    const repair = (more: object) => points({ tasks: [task("T4", { status: "done" }), task("T5", { updated: 3_000, ...more })] })[2]!
    expect([repair({ status: "in_progress" }).state, repair({ status: "in_progress" }).how]).toEqual(["wrong", "Being repaired"])
    expect([repair({ status: "done" }).state, repair({ status: "done" }).how]).toEqual(["in_review", "Repaired, not tried again yet"])
  })

  it("names who tried it only when the record leaves no doubt", () => {
    const one = { step: "user_tester", agent: "user-tester-1", started: 1_400, ended: 2_100 }
    expect(whoTried(check, [one])).toBe("user-tester-1")
    expect(whoTried(check, [one, { ...one, agent: "user-tester-2" }])).toBeNull()
    expect(whoTried(check, [{ ...one, step: "coder" }])).toBeNull()
  })
})

describe("how a goal is", () => {
  const say = (more: Parameters<typeof picture>[0] = {}, goal: Parameters<typeof picture>[1] = {}, known = true) => {
    const read = picture(more, goal)
    return sayGoal({ goal: read.goal, points: pointsOf({ ...read, plan, proof: known ? proof : null }), known, tasks: read.tasks, agents: [], names: namesOf(read) })
  }
  it("does not say that everything holds when it does not", () => {
    expect(say()).toBe("“The sum is right” does not hold yet. It is repaired next.")
    expect(say({}, { state: "done" })).toBe("It is finished, but not every point has something to look at.")
    expect(say({}, { state: "done" }, false)).toBe("It is finished.")
  })
  it("leads to the question while it stands still, and has no ids in what the engine says", () => {
    expect(say({}, { state: "paused", questions: 1, reason: 'The engine says: "x"' })).toBe("It stands still, and goes on when you have decided.")
    expect(say({}, { state: "paused", reason: 'The engine says: "T5 failed at VAL-3."' })).toBe("It stands still. “Piece T5” failed at point 3.")
  })
})

describe("the plan", () => {
  it("puts nothing under later that somebody is at", () => {
    expect(groupOf(task("T1"), true)).toBe("now")
    expect(groupOf(task("T1"), false)).toBe("then")
    expect(groupOf(task("T1", { status: "in_progress", waiting: true }), false)).toBe("waits")
  })
  it("tells the first three in the order of the record, and then that everything is tried", () => {
    const tasks = ["T9", "T7", "T8", "T1"].map((id) => task(id))
    expect(nextOf(tasks, [], false)).toEqual(["Piece T9", "Piece T7", "Piece T8"])
    expect(nextOf(tasks.slice(0, 1), [], true)).toEqual(["Piece T9", "Every point is tried again, the way a customer would do it."])
  })
  it("knows for which points a piece is, and which nobody would make without it", () => {
    expect(pointsFor("T4", plan, picture().contract!.assertions)).toEqual([1, 2])
    expect(leftAlone("T5", plan, picture().tasks)).toEqual(["VAL-3"])
    expect(leftAlone("T5", [...plan, { task: "T4", spec: { fulfils: ["VAL-3"] } } as never], picture().tasks)).toEqual([])
  })
  it("knows whose goal it is, those at work first", () => {
    const all = [agent("coder-1"), agent("coder-2", { state: "working", task: "T5" }), agent("coder-3")]
    expect(teamOf(picture().tasks, all).map(({ id }) => id)).toEqual(["coder-2", "coder-1"])
  })
  it("says of a piece that somebody is at it only when somebody is", () => {
    const one = task("T1", { status: "in_progress", stage: "code" })
    expect(standsTask(one, new Map(), "Coder 2", true)).toEqual({ state: "working", says: "Coder 2 makes it" })
    expect(standsTask(one, new Map(), null, true)).toEqual({ state: "in_progress", says: "Waits for somebody who makes it" })
    expect(standsTask(task("T1", { blockedBy: ["T4", "T5"] }), namesOf(picture()), null, true).says).toBe("After “Piece T4” and “Piece T5”")
  })
})

describe("the record in words", () => {
  const names = namesOf(picture())
  it("has no ids, commits and quotes of the engine", () => {
    expect(tidy('The engine says: "Merged into agents as eadc4519."', names)).toBe("Merged into agents.")
    expect(tidy("t4 waits for VAL-2, and VAL-99 for nothing.", names)).toBe("T4 waits for point 2, and a point for nothing.")
    expect(tidy("12.00 euro and 1234567 plants stay", names)).toBe("12.00 euro and 1234567 plants stay")
  })
  it("has no id of who stopped a try, and no reason where there is none", () => {
    expect(toldOf({ outcome: "stopped", detail: "person:anna: no reason given" })).toBe("")
    expect(toldOf({ outcome: "stopped", detail: "person:anna: Wrong: it was the old page." })).toBe("Wrong: it was the old page.")
    expect(toldOf({ outcome: "accepted", detail: "note:x: stays" })).toBe("note:x: stays")
  })
  it("names points and what a colleague does", () => {
    expect([pointsSaid([2]), pointsSaid([3, 1]), pointsSaid([4, 1, 2])]).toEqual(["point 2", "points 1 and 3", "points 1, 2 and 4"])
    expect(doing(agent("coder-1", { state: "working", task: "T5" }), names)).toBe("Makes “Piece T5”")
    expect(doing(agent("coder-1"), names)).toBe("Free now")
  })
})

describe("a change", () => {
  const change = (more: Partial<Change> = {}) => standsChange({ state: "in_review", judges: [], files: [{ path: "a.ts", part: "change" }], ...more } as unknown as Change)
  it("does not say that somebody reads it before somebody does", () => {
    expect(change().says).toBe("Nobody else has read it yet")
    expect(change({ judges: [{ who: colleague("reviewer-1", "Reviewer 1"), verdict: "running" }] as never }).says).toBe("Reviewer 1 reads it now")
    expect(change({ judges: [{ who: colleague("reviewer-1", "Reviewer 1"), verdict: "rejected" }] as never })).toEqual({ state: "wrong", says: "Reviewer 1 sent it back" })
  })
  it("takes the words of the last maker whose work was taken, and the checks of the last try", () => {
    const tries = [
      { id: 1, step: "coder", outcome: "accepted", detail: "First." },
      { id: 3, step: "coder", outcome: "rejected", detail: "Third." },
      { id: 2, step: "coder", outcome: "accepted", detail: "Second." },
    ] as unknown as Item<"attempts.list">[]
    expect(wordsOfMaker(tries)).toBe("Second.")
    expect(checksOf([{ commands: [] }, { commands: [{ exit: 0 }, { exit: 1 }] }, { commands: [{ exit: 0 }] }] as never)).toEqual({ ran: 2, bad: 1 })
    expect(checksOf([])).toBeNull()
  })
})

describe("the talk", () => {
  const message = (id: string, thread: string, more: object = {}) => ({ id, project: "shop", thread, channel: null, kind: "note", from: colleague("coder-1", "Coder 1"), to: [], body: `Words of ${id}`, evidence: [], at: 1_200, ...more }) as unknown as Item<"messages.list">
  const all = (messages: Item<"messages.list">[], chat: Item<"chats.get">[] = []) => saidIn({ read: picture(), messages, chat, checks: [check], changes: [], nameOfAgent: (id) => id })

  it("is only about this goal, in the order in which it happened", () => {
    expect(all([message("m2", "T5", { at: 1_300 }), message("m1", "T4"), message("m3", "T99"), message("m4", "general")]).map(({ key }) => key)).toEqual(["wish", "agreed", "m1", "m2", "run-1"])
  })
  it("shows what the record has twice in one moment once, and what was said again later twice", () => {
    expect(all([message("m1", "T4", { body: "Again." }), message("m2", "T4", { body: "Again." }), message("m3", "T4", { body: "Again.", at: 1_201 })]).filter(({ is }) => is === "said")).toHaveLength(3)
  })
  it("finds the talk with the foreman by its first line, and shows only what the person wrote", () => {
    const title = "Customers can cancel an order themselves within an hour after they made it"
    const first = beginWith(title, "In euro, please.")
    expect(talkOf([{ title: "Something else" }, { title: `About “${title}”`.slice(0, 59).trimEnd() + "…" }] as Chat[], title)).toBeDefined()
    expect(talkOf([{ title: "Something else" }] as Chat[], title)).toBeUndefined()
    const read = picture({}, { title })
    const said = saidIn({ read, messages: [], chat: [{ id: "c1", from: anna, body: first, at: 1_400, state: "done" }] as never, checks: [], changes: [], nameOfAgent: (id) => id }).find(({ key }) => key === "c1")
    expect(said).toMatchObject({ text: "In euro, please." })
  })
  it("calls whoever leads the work by the first name, and nobody else", () => {
    const from = (id: string, name: string) => ({ id: `c-${id}`, from: colleague(id, name), body: "Yes.", at: 1_400, state: "done" }) as never
    const names = all([], [from("orchestrator", "Orchestrator"), from("coder-7", "Orchestrator")]).flatMap((each) => (each.is === "said" && each.key.startsWith("c-") ? [each.who.name] : []))
    expect(names).toEqual(["Quin", "Orchestrator"])
  })
})
