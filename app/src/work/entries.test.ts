import { describe, expect, it } from "vitest"
import type { Factory } from "../factory"
import type { Work } from "../goals"
import { ALL, asText, entryOfGoal, entryOfTask, filtered, grouped, groupOf, GROUPS, isFiltered, isShown, placeKey, sorted, type Entry, type Shown, type Task } from "./entries"

const factory = (id: string) => ({ id }) as Factory
const [here, away] = [factory("here"), factory("away")]
const shop = { id: "shop", name: "Garden shop" }
const mara = { id: "coder-1", name: "Mara", role: "coder", state: "working", task: "T1", activity: "" }
const goal = (id: string, title: string, more: object = {}): Work["goal"] => ({ id, project: "shop", title, text: title, state: "running", questions: 0, tasks: { all: 1, done: 0 }, by: { kind: "person", id: "anna", name: "Anna" }, created: 1, updated: 1, ...more }) as Work["goal"]
const task = (id: string, title: string, more: object = {}): Task => ({ id, project: "shop", goal: "G1", title, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], tries: 0, updated: 1, ...more }) as unknown as Task
const lineOf = (of: Work["goal"], more: Partial<Work> = {}): Entry => entryOfGoal({ factory: here, project: shop, goal: of, tasks: [], agents: [], picture: null, ...more })
const names = (entries: readonly Entry[]) => entries.map(({ title }) => title)

const working = lineOf(goal("G1", "Customers can move an appointment", { created: 5 }), { tasks: [task("T1", "The old time opens again", { status: "in_progress", stage: "code", agents: ["coder-1"] })] as never, agents: [mara] as never })
const asks = lineOf(goal("G2", "A bill for who does not show up", { state: "planned", questions: 1, created: 3 }))
const over = lineOf(goal("G3", "Booking on a phone", { state: "done", created: 9 }))
const elsewhere = lineOf(goal("G4", "Another shop", { state: "paused", created: 7 }), { factory: away })
const all = [over, elsewhere, asks, working]
const show = (more: Partial<Shown>) => ({ ...ALL, ...more })

describe("the list of everything", () => {
  it("has a group for every state there can be, so nothing falls out of the page", () => {
    expect(all.map(groupOf)).toEqual(["done", "paused", "waiting", "working"])
    expect(new Set(GROUPS.flatMap(({ of }) => of)).size).toBe(GROUPS.flatMap(({ of }) => of).length)
    // One that this version does not know stands first, where somebody sees it.
    expect(groupOf({ ...over, state: "something new" as never })).toBe("waiting")
  })

  it("says what waits first, and the newest first among the same", () => {
    expect(names(sorted(all, "state"))).toEqual(names([asks, working, elsewhere, over]))
    expect(names(sorted(all, "new"))).toEqual(names([over, elsewhere, working, asks]))
    expect(names(sorted(all, "name"))).toEqual(["A bill for who does not show up", "Another shop", "Booking on a phone", "Customers can move an appointment"])
    expect(names(sorted(all, "people"))[0]).toBe(working.title)
  })

  it("finds a goal by any word of it and of its tasks, in any order", () => {
    expect(names(filtered(all, show({ words: "MOVE customers" })))).toEqual([working.title])
    expect(names(filtered(all, show({ words: "old time" })))).toEqual([working.title])
    expect(filtered(all, show({ words: "customers nowhere" }))).toEqual([])
  })

  it("is narrowed by state, by factory, by project and by who is at it", () => {
    expect(names(filtered(all, show({ state: "waiting" })))).toEqual([asks.title])
    expect(names(filtered(all, show({ place: placeKey("away") })))).toEqual([elsewhere.title])
    // The same project at another factory is another project.
    expect(filtered(all, show({ place: placeKey("here", "shop") }))).toHaveLength(3)
    expect(names(filtered(all, show({ who: "Mara" })))).toEqual([working.title])
    expect([ALL, show({ sort: "name", by: "one" }), show({ words: " " }), show({ who: "Mara" })].map(isFiltered)).toEqual([false, false, false, true])
  })

  it("keeps two factories apart that have a project of the same name", () => {
    const groups = grouped(all, "place", ({ factory: { id }, project }) => `${project.name} at ${id}`, "Goals")
    expect(groups.map(({ title, entries }) => [title, entries.length])).toEqual([["Garden shop at away", 1], ["Garden shop at here", 3]])
    expect(grouped(all, "one", () => "", "Goals")).toHaveLength(1)
    expect(grouped([], "one", () => "", "Goals")).toEqual([])
  })

  it("names a task before another by its title and not by its id", () => {
    const known = new Map([["T1", "“The old time opens again”"]])
    const next = entryOfTask({ factory: here, project: shop }, task("T2", "A mail with the new time", { blockedBy: ["T1"] }), [], known)
    expect(next.says).toContain("The old time opens again")
    expect(next.says).not.toContain("T1")
  })

  it("can be taken along as text", () => {
    expect(asText([asks])).toBe(`${asks.title}: waits for you. ${asks.says}`)
  })

  it("does not take a kept list that it cannot read", () => {
    expect(isShown(ALL)).toBe(true)
    for (const bad of [null, 3, {}, { ...ALL, state: "melted" }, { ...ALL, sort: "colour" }, { ...ALL, by: "moon" }, { ...ALL, words: 4 }]) expect(isShown(bad)).toBe(false)
  })
})
