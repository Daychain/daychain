// Which addresses may stand in the frame, how a copy is read, how big its window is, and what the film and the notes say.

import { describe, expect, it } from "vitest"
import { pointsOf } from "../goal/points"
import { agent, check, picture, plan, POINTS, seen, task } from "../goal/samples"
import { ofTask } from "./kept"
import { differs, oldAndNew } from "./pairs"
import { isPlace, picturesOf, placeSaid } from "./place"
import { copyOf, MINUTES } from "./running"
import { addressOf, RIGHTS } from "./safe"
import { lengthOf, scenesOf } from "./scenes"
import { titleOf } from "./send"
import { fits } from "./Stage"

const APP = "http://127.0.0.1:4180/#/f/here"
describe("the address of a copy", () => {
  it("is shown when it is one of its own", () => {
    expect(addressOf("http://127.0.0.1:5072/basket", APP, ["127.0.0.1:4180"])).toEqual({ url: "http://127.0.0.1:5072/basket" })
    expect(addressOf("https://copy.example.org/", "tauri://localhost", [])).toEqual({ url: "https://copy.example.org/" })
  })
  it("is never the app or a factory, under any of its names", () => {
    for (const url of ["http://127.0.0.1:4180/", "http://localhost:4180/x", "http://[::1]:4180/", "http://127.0.0.2:4180/"]) expect(addressOf(url, APP, []), url).toEqual({ no: "ours" })
    expect(addressOf("http://127.0.0.1:4300/", APP, ["127.0.0.1:4300"])).toEqual({ no: "ours" })
    expect(addressOf("https://factory.example.org/copy", "https://app.example.org/", ["factory.example.org/studio"])).toEqual({ no: "ours" })
    expect(addressOf("https://app.example.org:443/", "https://app.example.org/", [])).toEqual({ no: "ours" })
  })
  it("is only a page, and has no name and password in it", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///etc/hosts", "blob:http://127.0.0.1:5072/1", "//127.0.0.1:5072", "", null, 7, "http://a:b@127.0.0.1:5072/"]) expect(addressOf(url, APP, []), String(url)).toEqual({ no: "bad" })
  })
  it("leads nowhere from another computer when it is one of the factory's own", () => expect(addressOf("http://127.0.0.1:5072/", "https://app.example.org/", [])).toEqual({ no: "far" }))
  it("gets no right to leave its frame, open windows, ask something or load files down", () => {
    expect(RIGHTS.split(" ").sort()).toEqual(["allow-forms", "allow-same-origin", "allow-scripts"])
  })
})

describe("a copy", () => {
  it("is read with care: what the factory does not say is not made up", () => {
    expect(copyOf({ url: "http://127.0.0.1:5072/" }, 1_000, APP, [])).toEqual({ url: "http://127.0.0.1:5072/", opened: 1_000, at: null, ends: 1_000 + MINUTES * 60_000, starts: [], start: null, day: null, days: false })
    expect(copyOf("http://127.0.0.1:5072/", 1_000, APP, [])).toMatchObject({ url: "http://127.0.0.1:5072/" })
    expect(copyOf({ address: "http://127.0.0.1:5072/", at: 500, ends: 9_000, starts: [{ id: "empty", name: "Empty" }, { id: 3 }, null], start: "empty", days: true, day: "2027-01-02" }, 1_000, APP, [])).toMatchObject({ at: 500, ends: 9_000, starts: [{ id: "empty", name: "Empty" }], start: "empty", days: true, day: "2027-01-02" })
  })
  it("without a safe address is none, and says why", () => {
    expect(copyOf({ url: "http://127.0.0.1:4180/" }, 1, APP, [])).toMatchObject({ why: { what: expect.stringContaining("address of the factory itself") } })
    expect(copyOf(null, 1, APP, [])).toMatchObject({ why: { what: expect.stringContaining("no address") } })
  })
})

describe("the window of the product", () => {
  it("is as wide as the thing that it stands for, and drawn smaller where there is less room", () => {
    expect(fits("phone", 700)).toEqual({ wide: 390, high: 664, scale: 1 })
    expect(fits("tablet", 410)).toEqual({ wide: 820, high: 1_050, scale: 0.5 })
    expect(fits("computer", 640)).toEqual({ wide: 1_280, high: 800, scale: 0.5 })
    expect(fits("computer", 2_400).wide).toBe(1_600)
  })
  it("is no higher than its pane, but never too low to use it", () => {
    expect(fits("phone", 700, 700).high).toBe(530)
    expect(fits("phone", 700, 300).high).toBe(480)
  })
  it("on a phone is as wide as the phone", () => expect(fits("phone", 358, 0, true)).toEqual({ wide: 358, high: 664, scale: 1 }))
})

const proof = [seen("e-1"), seen("e-3"), seen("e-3b", { at: 2_100 }), seen("e-log", { kind: "log" })]
const verdicts = check.verdicts.map((each) => (each.assertion === "VAL-3" ? { ...each, proof: ["e-3", "e-3b", "e-log"] } : each))
const last = { ...check, verdicts }
const points = pointsOf({ ...picture({ validation: last }), plan, proof })
describe("the film", () => {
  const scenes = scenesOf(points, POINTS)
  it("has a step for every picture, and one for a point without any", () => {
    expect(scenes.map(({ point, seen: one, part }) => [point.id, one?.id ?? null, part])).toEqual([["VAL-1", "e-1", null], ["VAL-2", null, null], ["VAL-3", "e-3", { at: 1, of: 2 }], ["VAL-3", "e-3b", { at: 2, of: 2 }]])
  })
  it("stays long enough to read, and not for ever", () => {
    for (const each of scenes) expect(lengthOf(each)).toBeGreaterThan(3_000)
    expect(lengthOf({ ...scenes[0]!, point: { ...scenes[0]!.point, title: "word ".repeat(400) } })).toBe(14_000)
  })
})

describe("the pictures", () => {
  it("begin with what does not hold, each once", () => {
    expect(picturesOf(points).map(({ seen: { id } }) => id)).toEqual(["e-3", "e-3b", "e-1"])
    const twice = points.map((point) => ({ ...point, proof: [seen("same")] }))
    expect(picturesOf(twice)).toHaveLength(1)
  })
  it("stand beside how it was, with what was seen then", () => {
    const old = seen("o-1", { run: "run-0", at: 900, sha256: "other", assertion: "VAL-1" })
    const now = [seen("e-1", { assertion: "VAL-1" }), seen("e-3", { assertion: "VAL-3" })]
    const then = [{ id: "run-0", verdicts: [{ assertion: "VAL-1", result: "pass", observed: "It was so.", proof: ["o-1"] }] }] as unknown as Parameters<typeof oldAndNew>[3]
    const pairs = oldAndNew(points, [...now, old], last, then)
    expect(pairs.map(({ point, before, after, then: said }) => [point.id, before.id, after.id, said])).toEqual([["VAL-1", "o-1", "e-1", "It was so."]])
    expect(differs(pairs[0]!)).toBe(true)
    expect(differs({ ...pairs[0]!, before: { ...old, sha256: "sha-e-1" } })).toBe(false)
    expect(oldAndNew(points, now, last, then)).toEqual([])
    expect(oldAndNew(points, proof, null, then)).toEqual([])
  })
})

describe("a place", () => {
  const product = { on: "product", x: 0.4, y: 0.62, size: "phone", wide: 390, high: 664 } as const
  const shot = { on: "picture", x: 0.5, y: 0.1, picture: "e-3", run: "run-1", sha256: "s", at: 5, title: "The sum is right", n: 3 } as const
  it("is said in words that somebody else can follow", () => {
    expect(placeSaid(product, String)).toBe("In the running product, in the size of a phone (390 by 664), 40% from the left and 62% from the top of the window.")
    expect(placeSaid(shot, (at) => `at ${at}`)).toBe("In the picture of point 3, “The sum is right” from at 5, 50% from the left and 10% from the top.")
  })
  it("that was kept is only believed when it is whole", () => {
    expect([product, shot].every(isPlace)).toBe(true)
    for (const bad of [null, {}, { ...product, size: "watch" }, { ...product, x: Number.NaN }, { ...shot, sha256: 3 }]) expect(isPlace(bad)).toBe(false)
  })
})

describe("a note", () => {
  it("says what became of it", () => {
    const team = [agent("coder-1", { name: "Mara", state: "working", task: "T9" })]
    expect(ofTask(undefined, team).says).toBe("Sent")
    expect(ofTask(task("T9", { status: "done", stage: "merged" }), team)).toMatchObject({ state: "done", look: true })
    expect(ofTask(task("T9", { status: "in_progress", stage: "coding", agents: ["coder-1"] }), team).says).toBe("Mara has it")
  })
  it("is called by its first sentence", () => {
    expect(titleOf(" The sum is wrong. It counts what is sold out.")).toBe("The sum is wrong.")
    expect(titleOf("word ".repeat(60)).length).toBeLessThanOrEqual(120)
  })
})
