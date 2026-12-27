import { describe, expect, it } from "vitest"
import { heardBy, layEntries, notesIn, type Remark } from "./desk"
import { pairsFor } from "./Look"
import { newDraft, onFile, WHOLE, type Draft, type Sent } from "./notes"
import { attempt, remark } from "./samples"
import { triesOf } from "./Tries"

const onLine = (line: number, text: string): Draft => ({ ...newDraft({ file: "a.ts", from: line, to: line, old: false, near: line, quote: "" }), text, open: false })
const remarks = (...all: object[]) => all as Remark[]
const sent = (...back: Draft[]): Sent => ({ at: 5_000, seen: "s1", kept: {}, back }) as unknown as Sent

describe("where notes stand", () => {
  it("is their line, the head of their file, or all of the change", () => {
    const all = layEntries([onLine(4, "mine"), { ...newDraft(onFile("a.ts")), text: "file" }, { ...newDraft(WHOLE), text: "all" }], null, remarks(remark("c_1", { file: "a.ts", line: 4 }), remark("c_2")))
    expect(all.get("a.ts\nn4")?.map((each) => each.is)).toEqual(["remark", "draft"])
    expect(all.get("a.ts")?.map((each) => each.is)).toEqual(["draft"])
    expect(all.get("")?.map((each) => each.is)).toEqual(["remark", "draft"])
    expect(notesIn(all, "a.ts")).toBe(3)
    expect(notesIn(all, "a.t")).toBe(0)
  })

  it("puts every answer below the first remark, in the order they were written", () => {
    const all = layEntries([], null, remarks(remark("c_1"), remark("c_3", { replyTo: "c_2", at: 30 }), remark("c_2", { replyTo: "c_1", at: 20 }), remark("c_4", { replyTo: "c_1", at: 40 })))
    expect(all.get("")).toHaveLength(1)
    const [first] = all.get("")!
    expect(first!.is === "remark" && first!.answers.map((each) => each.id)).toEqual(["c_2", "c_3", "c_4"])
  })

  it("never loses an answer whose remark is not there", () => {
    expect(layEntries([], null, remarks(remark("c_9", { replyTo: "c_1" }))).get("")).toHaveLength(1)
  })

  it("shows a note that went back with the change until the service has it, and not twice", () => {
    const note = onLine(4, "Why true?")
    expect(layEntries([], sent(note), []).get("a.ts\nn4")?.map((each) => each.is)).toEqual(["sent"])
    expect(layEntries([], sent(note), remarks(remark("c_1", { file: "a.ts", line: 4, body: "Why true?" }))).get("a.ts\nn4")?.map((each) => each.is)).toEqual(["remark"])
  })
})

describe("who heard of a remark", () => {
  const team = [{ id: "coder-1", name: "Theo" }, { id: "reviewer-1", name: "Noor" }]
  it("is said by name, and never made up", () => {
    expect(heardBy(null, team)).toBeNull()
    expect(heardBy("reviewer-1, attempt 9", team)).toBe("Noor")
    expect(heardBy("coder-1, attempt 8; reviewer-1, attempt 9", team)).toBe("Theo and Noor")
    expect(heardBy("coder-7, attempt 8", team)).toBe("Whoever was at it")
  })
})

describe("the tries", () => {
  it("are only those of whoever makes it, the first one first", () => {
    const all = [attempt(9), attempt(8, { step: "reviewer" }), attempt(7)] as unknown as Parameters<typeof triesOf>[0]
    expect(triesOf(all).map((each) => each.id)).toEqual([7, 9])
  })
})

describe("the old and the new picture", () => {
  const shot = (id: string, at: number, assertion = "VAL-1") => ({ id, at, assertion, kind: "screenshot" })
  it("are the last one from before the work and the newest one after it", () => {
    const seen = [shot("old", 10), shot("before", 90), shot("during", 150), shot("now", 210), shot("other", 220, "VAL-2")] as unknown as Parameters<typeof pairsFor>[1]
    const pairs = pairsFor([{ id: "VAL-1", title: "It moves" }, { id: "VAL-2", title: "It says so" }, { id: "VAL-3", title: "No picture" }], seen, 100, 200)
    expect(pairs.map((pair) => [pair.point, pair.before?.id ?? null, pair.after.id])).toEqual([["VAL-1", "before", "now"], ["VAL-2", null, "other"]])
  })
})
