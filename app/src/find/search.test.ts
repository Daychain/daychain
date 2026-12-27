import { describe, expect, it } from "vitest"
import type { Agent, Task, Workstream } from "@protocol"
import type { Factory } from "../factory"
import { emptyData } from "../state"
import { entryOf } from "./elsewhere"
import { whoIsMissing } from "./Finder"
import { asked } from "../ask/samples"
import type { Thing } from "../ask/waiting"
import type { Work } from "../goals"
import "../tab-types"
import { LIMIT, ofGoals, ofThings, readQuery, search, SIGNS, thingsOf, type Entry } from "./search"

const task = (ws: string, id: string, title: string, more: Partial<Task> = {}): Task => ({
  workstream: ws, id, title, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1, ...more,
})
const agent = (ws: string, id: string, name: string): Agent => ({ workstream: ws, id, name, role: "worker", state: "working", activity: "", task: null, since: 5 }) as unknown as Agent
const stream = (id: string, name: string): Workstream => ({ id, name, state: "running", reason: "", waiting: 0, working: 1, synced: 1 }) as unknown as Workstream
const factory = (id: string) => ({ id }) as Factory

const here = factory("here")
const none = new Map<string, number>()
const find = (parts: Entry[][], text: string, recent = none) => {
  const { kind, words } = readQuery(text)
  return search(parts, kind, words, recent)
}
const parts = thingsOf(
  here,
  [stream("w", "Payments ledger")],
  {
    w: {
      ...emptyData,
      tasks: [task("w", "T1", "Refund in full", { status: "done", updated: 10 }), task("w", "T2", "Partial refund", { updated: 30 }), task("w", "T3", "Late refund", { updated: 20 }), task("w", "T4", "Mara's list")],
      agents: [agent("w", "mara", "Mara")],
      attention: [{ id: "q1", workstream: "w", kind: "question", class: "promise", task: "T2", title: "May a refund be late?", body: "", options: [], opened: 1, resolved: null, resolvedBy: null, answer: null }],
    },
  },
  "Garden",
  false,
)

describe("what is found", () => {
  it("is narrowed by a sign, and by nothing else that was typed", () => {
    expect(new Set(SIGNS.map((each) => each.sign)).size).toBe(SIGNS.length)
    expect(find(parts, "refund").map((each) => each.kind)).toContain("waiting")
    expect(find(parts, "#refund").map((each) => each.code)).toEqual(["T1", "T2", "T3"].sort((a, b) => ["T1", "T2", "T3"].indexOf(a) - ["T1", "T2", "T3"].indexOf(b)))
    expect(find(parts, "@").map((each) => each.name)).toEqual(["Mara"])
    expect(find(parts, "+ refund").map((each) => each.key)).toEqual(["here/w/change/T1"])
    expect(find(parts, "! late").map((each) => each.name)).toEqual(["May a refund be late?"])
  })

  it("needs every word, in any order and any case", () => {
    expect(find(parts, "#REFUND partial").map((each) => each.code)).toEqual(["T2"])
    expect(find(parts, "refund nowhere")).toEqual([])
  })

  it("puts an id and the start of a name first, then what you opened lately, then the latest", () => {
    expect(find(parts, "t3")[0]!.code).toBe("T3")
    expect(find(parts, "mara")[0]!.kind).toBe("agent")
    expect(find(parts, "#late")[0]!.code).toBe("T3")
    const same = thingsOf(here, [stream("w", "W")], { w: { ...emptyData, tasks: [task("w", "A1", "Fix one", { updated: 1 }), task("w", "A2", "Fix two", { updated: 2 }), task("w", "A3", "Fix three", { updated: 3 })] } }, "", false)
    expect(find(same, "fix").map((each) => each.code)).toEqual(["A3", "A2", "A1"])
    expect(find(same, "fix", new Map([["here/w/task/A1", 0]])).map((each) => each.code)).toEqual(["A1", "A3", "A2"])
  })

  it("says where it is, and opens in its own factory when two have the same ids", () => {
    const one = [stream("w", "Ledger")]
    const data = { w: { ...emptyData, tasks: [task("w", "T1", "Same name")] } }
    const other = factory("garden")
    const both = [...thingsOf(here, one, data, "Home", true), ...thingsOf(other, one, { w: { ...emptyData, tasks: [task("w", "T1", "Same name")] } }, "Garden", true)]
    const found = find(both, "#same")
    expect(found.map((each) => each.where).sort()).toEqual(["Ledger, Garden", "Ledger, Home"])
    expect(new Set(found.map((each) => each.key)).size).toBe(2)
    expect(found.map((each) => each.open!.factory.id).sort()).toEqual(["garden", "here"])
    expect(find(both, "#garden").map((each) => each.open!.factory.id)).toEqual(["garden"])
  })
})

describe("with 5,000 things", () => {
  const words = ["refund", "ledger", "invoice", "payout", "export", "audit", "retry", "webhook", "currency", "report"]
  const tasks = Array.from({ length: 5000 }, (_, i) => task("w", `T${i}`, `${words[i % 10]} ${words[(i * 7) % 10]} number ${i}`, { updated: i }))
  const all = () => thingsOf(here, [stream("w", "Large")], { w: { ...emptyData, tasks } }, "", false)

  it("answers a key press well inside a frame", () => {
    all()
    for (const text of ["r", "re", "ref", "refu", "refund", "refund l", "refund led", "#", "t49", "nothing at all"]) {
      // The best of eight: other work on the machine makes one run slow, only the code makes all of them slow.
      const times = Array.from({ length: 8 }, () => {
        const from = performance.now()
        const found = find(all(), text)
        const took = performance.now() - from
        expect(found.length).toBeLessThanOrEqual(LIMIT)
        return took
      })
      // A frame is 16.7 ms. The list has to be drawn in it too, so the search may take a third of it.
      expect(Math.min(...times), text).toBeLessThan(6)
    }
  })

  it("keeps the same ones in the same order as if all were sorted", () => {
    const recent = new Map([["here/w/task/T10", 0], ["here/w/task/T4000", 1]])
    for (const text of ["r", "refund", "#", "#re"]) {
      const { kind, words: each } = readQuery(text)
      const every = search(all(), kind, each, recent, Infinity)
      expect(every.length).toBeGreaterThan(LIMIT)
      expect(find(all(), text, recent)).toEqual(every.slice(0, LIMIT))
    }
    // What was opened lately comes first, however old it is.
    expect(find(all(), "#refund", recent).slice(0, 2).map((each) => each.key)).toEqual([...recent.keys()])
  })

  it("makes no entry again for a thing that did not change", () => {
    const before = all()[2]!
    const next = [...tasks]
    next[7] = { ...tasks[7]!, title: "changed" }
    const after = thingsOf(here, [stream("w", "Large")], { w: { ...emptyData, tasks: next } }, "", false)[2]!
    expect(after.filter((each, i) => each !== before[i])).toHaveLength(1)
  })
})

describe("what may be missing from the results", () => {
  it("tells no answer yet, not loaded and not signed in apart", () => {
    expect(whoIsMissing([], [], [])).toBe("")
    expect(whoIsMissing(["Garden"], [], [])).toBe("Garden has not answered yet.")
    expect(whoIsMissing([], ["Garden", "Attic"], [])).toBe("Not everything of Garden and Attic could be loaded, so something may be missing.")
    expect(whoIsMissing([], ["Attic"], ["Garden"])).toBe("Not everything of Attic could be loaded, so something may be missing. You are not signed in to Garden.")
  })
})

describe("how forgiving it is", () => {
  const at = (parts: Entry[][], text: string, from: { factory: string; ws: string } | null = null, close = false) => {
    const { kind, words } = readQuery(text)
    return search(parts, kind, words, none, LIMIT, from, close)
  }
  const long = thingsOf(here, [stream("w", "Ledger"), stream("v", "Garden")], {
    w: { ...emptyData, tasks: [task("w", "T-0022", "Refund in full", { status: "done", updated: 90 }), task("w", "T-0122", "Refund a part", { updated: 5 })] },
    v: { ...emptyData, tasks: [task("v", "T-0022", "Refund the plants", { updated: 99 })] },
  }, "", false)

  it("finds an id without the signs in it", () => {
    expect(at(long, "T0022").map((each) => each.code)).toEqual(["T-0022", "T-0022"])
    expect(at(long, "t0122")[0]!.name).toBe("Refund a part")
  })

  it("forgives one letter when nothing fits exactly, and only in a word long enough to tell", () => {
    expect(at(parts, "refnd")).toEqual([])
    expect(at(parts, "refnd", null, true).map((each) => each.code)).toEqual(expect.arrayContaining(["T1", "T2", "T3"]))
    for (const typed of ["refudn", "refunnd", "rexund"]) expect(at(parts, typed, null, true).length, typed).toBeGreaterThan(0)
    expect(at(parts, "xefund", null, true)).toEqual([])
    expect(at(parts, "lat", null, true).every((each) => each.words.includes("lat"))).toBe(true)
  })

  it("puts what is here before what is elsewhere, and what is open before what is done", () => {
    expect(at(long, "refund", { factory: "here", ws: "w" }).map((each) => each.name)).toEqual(["Refund a part", "Refund in full", "Refund the plants"])
    expect(at(long, "refund", { factory: "here", ws: "v" })[0]!.name).toBe("Refund the plants")
  })

  it("shows a change with its task, and by itself only under its own sign", () => {
    expect(at(parts, "refund in full").map((each) => each.kind)).toEqual(["task"])
    expect(at(parts, "+refund in full").map((each) => each.kind)).toEqual(["change"])
  })
})

describe("what the service finds by its words", () => {
  const known = { app: { get: () => ({ workstreams: [stream("w", "Ledger")], data: { w: { ...emptyData, tasks: [task("w", "T1", "Refund in full")] } } }) }, seat: { get: () => ({ name: "Garden" }) }, id: "here" } as unknown as Factory
  const hit = (over: object) => ({ kind: "message", id: "m1", project: "w", title: "", part: "We refund within a day.", at: 5, ...over }) as Parameters<typeof entryOf>[1]

  it("becomes an entry that opens the page it stands on", () => {
    expect(entryOf(known, hit({}), false)).toMatchObject({ kind: "text", name: "We refund within a day.", note: "Message", where: "Ledger", open: { ws: "w", id: "everyone" } })
    expect(entryOf(known, hit({ kind: "decision", title: "Refunds" }), true)).toMatchObject({ name: "Refunds", note: "Decision: We refund within a day.", where: "Ledger, Garden", open: { ws: null, id: "foryou" } })
  })

  it("is left out when it stands in the list already, or is of a workstream nobody told this person of", () => {
    const titles = new Map([["here/w/T1", "Refund in full"]])
    expect(entryOf(known, hit({ kind: "task", id: "T1", title: "Refund in full", part: "Refund in full" }), false, "Garden", titles)).toBeNull()
    // What was found inside of it is told nowhere else.
    expect(entryOf(known, hit({ kind: "change", id: "T1", title: "Refund in full", part: "src/refund.ts" }), false, "Garden", titles)).toMatchObject({ name: "Refund in full", note: "Change: src/refund.ts", open: { id: "review:T1" } })
    expect(entryOf(known, hit({ project: "secret" }), false)).toBeNull()
  })
})

describe("the short names of the service", () => {
  const known = { app: { get: () => ({ workstreams: [stream("w", "Ledger")], data: {} }) }, seat: { get: () => ({ name: "Garden" }) }, id: "here" } as unknown as Factory
  const hit = (over: object) => entryOf(known, { kind: "message", id: "m1", project: "w", title: "", part: "", at: 5, ...over } as Parameters<typeof entryOf>[1], false, "Garden", new Map([["here/w/T6", "The sum"], ["here/w/G2", "The basket"]]))!
  it("become titles, or go", () => {
    expect(hit({ title: "Tester 1 in T6", part: "The sum is right in T6." })).toMatchObject({ name: "Tester 1 in “The sum”", note: "Message: The sum is right in T6." })
    expect(hit({ title: "Tester 1 in T99", part: "Hello" }).name).toBe("Tester 1")
    expect(hit({ kind: "decision", title: "Added 1 repair tasks to G2", part: "VAL-BASKET-004: The sum was 20.50." })).toMatchObject({ name: "Added 1 repair tasks to “The basket”", note: "Decision: The sum was 20.50." })
  })
})

describe("goals and questions", () => {
  const work = (id: string, title: string, state: string): Work =>
    ({ factory: here, project: { id: "w", name: "Garden shop" }, goal: { id, project: "w", title, text: "So that nobody has to phone", state, questions: 0, tasks: { all: 1, done: 0 }, created: 1, updated: 1 }, tasks: [], agents: [], picture: null }) as unknown as Work
  const goals = ofGoals([work("G1", "Customers move an appointment", "done"), work("G2", "Move the opening hours", "running")], () => "Garden shop")

  it("are found by their title and by what was asked, and open as one thing", () => {
    expect(find([goals], "*phone").map((each) => each.name)).toEqual(["Move the opening hours", "Customers move an appointment"])
    expect(find([goals], "move")[0]).toMatchObject({ kind: "goal", where: "Garden shop", open: { ws: "w", id: "goal-result:G2" } })
  })

  it("stand with the words that Home has for them, and lead there", () => {
    const thing = { kind: "question", key: "here/question/w/Q1", factory: here, place: "", since: 4, question: asked({ title: "May a refund be late?" }) } as Thing
    const [entry] = ofThings([thing], () => ({ title: "May a refund be late?", says: "A promise to your customers" }))
    expect(entry).toMatchObject({ kind: "waiting", name: "May a refund be late?", state: "waiting", open: { id: "home" } })
    expect(find([[entry!]], "! promise")).toEqual([entry])
  })
})
