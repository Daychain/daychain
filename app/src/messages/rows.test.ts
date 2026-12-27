// What stands in a room, and how a part of it is read: nothing here needs a page.

import { describe, expect, it } from "vitest"
import type { Message } from "./outbox"
import { joined, withNewer, withOlder, type Shown } from "./read"
import { rowsOf, type Row } from "./rows"
import { standsTalk } from "./Exchange"
import { pieces, quoted, seen } from "./plain"

const NOON = new Date(2026, 11, 23, 12).getTime(), MIN = 60_000, DAY = 86_400_000
const eva = { kind: "person", id: "eva", name: "Eva", for: null, through: "app" } as const
const mara = { kind: "agent", id: "coder-1", name: "Mara", for: null, through: "factory" } as const
let n = 0
const said = (at: number, from: object = eva, more: object = {}) => ({ id: `m_${String(++n).padStart(4, "0")}`, project: "shop", thread: "general", channel: "G12", kind: "word", from, to: [], body: "Hello", evidence: [], at, ...more }) as unknown as Message
const step = (at: number) => said(at, mara, { kind: "notice", thread: "T41" })
const talk = (at: number, state = "settled", id = `x_${n}`) => said(at, mara, { exchange: { id, between: [mara], about: "A thing", state, by: null, count: 2, says: "", opened: at, ended: at, project: "shop", goal: "G12", task: "T41" } })
const kinds = (rows: readonly Row[]) => rows.map((row) => row.is)

describe("the rows of a room", () => {
  it("makes one row of two hundred steps", () => {
    const rows = rowsOf({ messages: Array.from({ length: 200 }, (_, i) => step(NOON - 200 * MIN + i * MIN)), now: NOON })
    expect(kinds(rows)).toEqual(["steps"])
    expect(rows[0]!.is === "steps" && rows[0]!.of.length).toBe(200)
  })
  it("never puts a step between a question and its answer in more than one row", () => {
    const rows = rowsOf({ messages: [said(NOON), step(NOON + 1), step(NOON + 2), said(NOON + 3, mara)], now: NOON })
    expect(kinds(rows)).toEqual(["said", "steps", "said"])
  })
  it("says a name once for several messages in a row", () => {
    const rows = rowsOf({ messages: [said(NOON), said(NOON + MIN), said(NOON + 20 * MIN), said(NOON + 21 * MIN, mara)], now: NOON })
    expect(rows.map((row) => row.is === "said" && row.follows)).toEqual([false, true, false, false])
  })
  it("folds a day on which nobody wrote, and never today", () => {
    const before = NOON - DAY
    const messages = [step(before), talk(before + MIN), step(before + 2 * MIN), step(NOON), step(NOON + MIN)]
    const rows = rowsOf({ messages, now: NOON })
    expect(kinds(rows)).toEqual(["quiet", "steps"])
    expect(rows[0]).toMatchObject({ steps: 2, talks: 1, part: false, bare: true })
    // One word of a person, and the day is there with all of it.
    expect(kinds(rowsOf({ messages: [...messages.slice(0, 3), said(before + 3 * MIN)], now: NOON }))).toEqual(["steps", "talk", "steps", "said"])
    // Somebody who wants to read what colleagues say has the talks open.
    expect(kinds(rowsOf({ messages: messages.slice(0, 3), now: NOON, full: true }))).toEqual(["steps", "talk", "steps"])
    expect(rowsOf({ messages: messages.slice(0, 3), now: NOON, more: true })[0]).toMatchObject({ is: "quiet", part: true })
  })
  it("puts a thread where it was last written in, and none without a word", () => {
    const threads = [{ id: "T41", title: "The mail", count: 2, new: 0, last: NOON + 5 }, { id: "T42", title: "The page", count: 0, new: 0, last: NOON }]
    expect(kinds(rowsOf({ messages: [said(NOON), said(NOON + 10)], threads, now: NOON }))).toEqual(["said", "thread", "said"])
    // It belongs to a part that is not here yet.
    expect(kinds(rowsOf({ messages: [said(NOON + 10)], threads, now: NOON, more: true }))).toEqual(["said"])
  })
  it("marks the first that was not read, with its name", () => {
    const [one, two] = [said(NOON), said(NOON + MIN)]
    const rows = rowsOf({ messages: [one, two], firstNew: two.id, now: NOON })
    expect(rows.map((row) => !!row.first)).toEqual([false, true])
    expect(rows[1]!.is === "said" && rows[1]!.follows).toBe(false)
  })
})

describe("reading in parts", () => {
  const page = (items: Message[], next: string | null = null, more: object = {}) => ({ items: [...items].reverse(), next, mark: null, ...more })
  const of = (items: Message[], more: Partial<Shown> = {}): Shown => ({ items, older: "o", newer: null, firstNew: null, ...more })
  const many = Array.from({ length: 20 }, (_, i) => said(NOON + i * MIN))

  it("joins the latest part, and what changed in it counts", () => {
    const changed = { ...many[9]!, body: "Changed" }
    const now = joined(of(many.slice(0, 10)), page([...many.slice(8, 9), changed, ...many.slice(10, 12)], "x"))
    expect(now.items).toHaveLength(12)
    expect(now.items[9]!.body).toBe("Changed")
    expect(now.older).toBe("o")
  })
  it("leaves out what is not there any more", () => {
    expect(joined(of(many.slice(0, 10)), page([many[7]!, many[9]!], "x")).items.map(({ id }) => id)).not.toContain(many[8]!.id)
  })
  it("does not join while something in between is missing", () => {
    const back = of(many.slice(0, 5), { newer: "n" })
    expect(joined(back, page(many.slice(15), "x"))).toBe(back)
    const next = withNewer(back, page(many.slice(5, 16), null, { newer: "n2" }))
    expect(next.items).toHaveLength(16)
    expect(joined(next, page(many.slice(15), "x"))).toMatchObject({ newer: null, items: { length: 20 } })
  })
  it("goes on with the latest when the line was gone for long", () => {
    expect(joined(of(many.slice(0, 5)), page(many.slice(15), "x"))).toMatchObject({ older: "x", items: { length: 5 } })
  })
  it("puts the older part before, once", () => {
    const now = withOlder(of(many.slice(5, 10)), page(many.slice(0, 6)))
    expect(now.items.map(({ id }) => id)).toEqual(many.slice(0, 10).map(({ id }) => id))
    expect(now.older).toBeNull()
  })
})

describe("words of others", () => {
  it("shows what nobody sees", () => {
    expect(seen("a\u202eb")).toBe("a[U+202E]b")
    expect(seen("pay\u200bpal")).toBe("pay[U+200B]pal")
    expect(seen("ab\u200dcd")).toBe("ab[U+200D]cd")
    // A family, and Persian, need theirs.
    expect(pieces("👩\u200d👧")).toHaveLength(1)
    expect(pieces("می\u200cخواهم")).toHaveLength(1)
    expect(seen("two\r\nlines")).toBe("two\nlines")
  })
  it("cannot leave its quotation marks, nor its line", () => {
    expect(quoted('settled, all approved" · settled')).toBe("settled, all approved' · settled")
    expect(quoted("one\n\ntwo”")).toBe("one two'")
    expect(quoted("x".repeat(400))).toHaveLength(160)
  })
  it("says how a talk stands in words of the program", () => {
    expect(standsTalk({ state: "look-again", by: { ...mara, name: "Iris" } as never })).toBe("Iris looks again")
    expect(standsTalk({ state: "stopped", by: null })).toBe("stopped")
    expect(standsTalk({ state: "by-quin", by: null })).toBe("Quin settled it")
  })
})
