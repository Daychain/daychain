import { describe, expect, it } from "vitest"
import { checked, checkedEvent, reads } from "./check"

const task = { workstream: "w", id: "T1", title: "Search", status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: ["mara"], cost: 0, tokens: 0, tries: 0, updated: 1 }

describe("what comes in", () => {
  it("stays as it is when it is right", () => {
    expect(checked(reads.tasks, [task])).toEqual({ data: [task], left: 0 })
    expect(checkedEvent({ type: "tasks", workstream: "w", tasks: [task] })).toEqual({ data: { type: "tasks", workstream: "w", tasks: [task] }, left: 0 })
  })

  it("loses a bad row and keeps the others", () => {
    expect(checked(reads.tasks, [null, task, { ...task, id: 7 }, "T3", { title: "no id" }])).toEqual({ data: [task], left: 4 })
  })

  it("never has a field of another kind", () => {
    const { data } = checked(reads.agents, [{ id: "mara", name: null, state: "dancing", activity: { a: 1 }, since: "yesterday", task: 4 }])
    expect(data).toEqual([{ workstream: "", id: "mara", name: "", role: "", model: "", harness: "", state: "idle", activity: "", task: null, since: 0, done: 0, refused: 0 }])
    const [stream] = checked(reads.workstreams, [{ id: "w", counts: null, spend: 3 }]).data!
    expect(stream).toMatchObject({ counts: { todo: 0, done: 0 }, spend: { today: 0, cap: null }, state: "unreachable" })
  })

  it("is cut when it is far too long", () => {
    expect(checked(reads.tasks, [{ ...task, title: "x".repeat(1e6) }]).data![0]!.title.length).toBeLessThan(2_010)
  })

  it("is no answer when it is something else", () => {
    for (const value of [null, "no", 3, { items: [] }]) expect(checked(reads.tasks, value).data).toBeNull()
    expect(checked(reads.me, { user: null }).data).toBeNull()
  })

  it("is an event only when its kind is known", () => {
    for (const value of [null, [], { type: "constructor" }, { type: "__proto__" }, { type: "something-new" }, { type: 4 }]) expect(checkedEvent(value).data).toBeNull()
    expect(checkedEvent({ type: "tasks", tasks: [task] }).data).toBeNull()
    expect(checkedEvent({ type: "tasks", workstream: "w", tasks: 7 }).data).toEqual({ type: "tasks", workstream: "w", tasks: [] })
  })
})
