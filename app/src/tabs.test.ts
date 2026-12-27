import { describe, expect, it } from "vitest"
import "./tab-types"
import { initialState } from "./state"
import { allTypes, nowCalled, registerTab, roomOf, splitTab, tabId, tabType, typeOf } from "./tabs"

const info = (arg = "") => ({ workstream: "w", arg, state: initialState })

describe("tab ids", () => {
  it("joins and splits a kind and its argument", () => {
    expect(tabId("goal-plan")).toBe("goal-plan")
    expect(tabId("goal-task", "T1-05.1")).toBe("goal-task:T1-05.1")
    expect(splitTab("goal-task:T1-05.1")).toEqual({ kind: "goal-task", arg: "T1-05.1" })
    expect(splitTab("goal-plan")).toEqual({ kind: "goal-plan", arg: "" })
  })

  it("keeps a colon inside the argument", () => {
    expect(splitTab("colleague:worker:2")).toEqual({ kind: "colleague", arg: "worker:2" })
  })
})

describe("the registry", () => {
  it("has the talks and the lists that the room of a project begins with", () => {
    expect(allTypes().filter((type) => type.project).map((type) => type.kind).sort()).toEqual(["everyone", "foreman", "goal-changes", "goal-plan"])
  })

  it("finds a type by a full tab id, per side", () => {
    expect(tabType("pane", "review:T1-02.2")?.kind).toBe("review")
    expect(tabType("conversation", "colleague:coder-1")?.kind).toBe("colleague")
    expect(tabType("conversation", "review:T1-02.2")).toBeNull()
    expect(tabType("pane", "nothing")).toBeNull()
  })

  it("takes a new type without touching the frame, and the later registration wins", () => {
    const View = () => null
    registerTab({ kind: "notes", where: "pane", title: () => "Notes", addLabel: "Notes", View })
    expect(tabType("pane", "notes:today")?.title(info("today"))).toBe("Notes")
    registerTab({ kind: "notes", where: "pane", title: () => "Notebook", View })
    expect(tabType("pane", "notes")?.title(info())).toBe("Notebook")
    expect(typeOf("notes")?.addLabel).toBeUndefined()
  })
})

describe("what a tab was called before", () => {
  it("opens what took its place, about the same thing", () => {
    const now = { chat: "foreman", "chat:history": "foreman", "chat:c_4": "foreman:c_4", team: "everyone", inbox: "foryou", "agent:coder-1": "colleague:coder-1", tasks: "goal-plan", "task:T1": "goal-task:T1", agents: "colleagues", changes: "goal-changes", "change:T1": "review:T1", "goal-change:T1": "review:T1", settings: "setting:project", spend: "setting:money" }
    for (const [before, after] of Object.entries(now)) {
      expect(nowCalled(before)).toBe(after)
      expect(typeOf(after), after).not.toBeNull()
    }
  })

  it("leaves alone what is there and what nobody knows", () => {
    expect(nowCalled("goal-plan:g_1")).toBe("goal-plan:g_1")
    expect(nowCalled("setting:people")).toBe("setting:people")
    expect(nowCalled("something:else")).toBe("something:else")
  })
})

describe("the room a tab stands in", () => {
  it("is the goal for a part of it, and the project for what is about all of it", () => {
    expect(roomOf("goal-plan:g_1", "home")).toBe("goal:g_1")
    expect(roomOf("goal-plan", "goal:g_1")).toBe("")
    expect(roomOf("goal-plan", "")).toBeNull()
    expect(roomOf("everyone", "home")).toBe("")
    expect(roomOf("goal-task:T1", "goal:g_1")).toBeNull()
  })
})
