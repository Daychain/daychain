import { describe, expect, it } from "vitest"
import { formatRoute, parseRoute, readBootHash, takeToken } from "./address"

describe("parseRoute", () => {
  it("reads the workstream and both tabs", () => {
    expect(parseRoute("#/w/ledger/c/agent:worker-3/p/task:T1-03.2")).toEqual({ ws: "ledger", conv: "agent:worker-3", pane: "task:T1-03.2" })
  })

  it("leaves missing parts empty so they fall back to the home tabs", () => {
    expect(parseRoute("")).toEqual({ ws: null, conv: "", pane: "" })
    expect(parseRoute("#/w/ledger")).toEqual({ ws: "ledger", conv: "", pane: "" })
  })

  it("reads a page and a goal, and writes them the same way", () => {
    expect(parseRoute("#/f/here/r/work")).toEqual({ factory: "here", ws: null, room: "work", conv: "", pane: "" })
    expect(parseRoute("#/f/here/w/shop/r/goal:G1/c/goal-plan:G1")).toMatchObject({ ws: "shop", room: "goal:G1", conv: "goal-plan:G1" })
    for (const link of ["#/f/here/r/work", "#/f/here/w/shop/r/goal:G1", "#/f/here/w/shop/r/goal:G1/c/goal-plan:G1", "#/f/here/r/home/c/task:T1/o/shop"]) expect(formatRoute(parseRoute(link))).toBe(link)
    // Home is the empty address, and a link of before the rooms means the project as it was.
    expect(parseRoute("#/").room).toBeUndefined()
    expect(parseRoute("#/w/shop/c/task:T1").room).toBeUndefined()
  })

  it("ignores a part that cannot be decoded", () => {
    expect(parseRoute("#/w/%E0%A4%A/c/chat")).toEqual({ ws: null, conv: "chat", pane: "" })
  })

  it("round-trips ids that need escaping", () => {
    const route = { ws: "a b/c", conv: "chat:s 1", pane: "task:T1/2" }
    expect(parseRoute(formatRoute(route))).toEqual(route)
  })
})

describe("formatRoute", () => {
  it("has a short form when no workstream is chosen", () => {
    expect(formatRoute({ ws: null, conv: "chat", pane: "tasks" })).toBe("#/")
  })

  it("keeps the colon in a tab id readable", () => {
    expect(formatRoute({ ws: "ledger", conv: "chat", pane: "task:T1-03.2" })).toBe("#/w/ledger/c/chat/p/task:T1-03.2")
  })
})

describe("readBootHash", () => {
  it("takes the token and the shell flag out and keeps the place", () => {
    expect(readBootHash("#token=abc&shell=1")).toEqual({ token: "abc", shell: true, rest: "" })
    expect(readBootHash("#/w/demo/c/chat&shell=1")).toEqual({ token: null, shell: true, rest: "#/w/demo/c/chat" })
    expect(readBootHash("#/w/demo/c/chat&token=a%2Bb")).toEqual({ token: "a+b", shell: false, rest: "#/w/demo/c/chat" })
  })

  it("leaves an ordinary address alone", () => {
    expect(readBootHash("#/w/demo/c/chat/p/tasks")).toEqual({ token: null, shell: false, rest: "#/w/demo/c/chat/p/tasks" })
    expect(readBootHash("")).toEqual({ token: null, shell: false, rest: "" })
  })

  it("treats an empty token as none", () => {
    expect(readBootHash("#token=").token).toBeNull()
  })
})

describe("takeToken", () => {
  it("signs in a device that has no token", () => {
    expect(takeToken(null, "new")).toEqual({ token: "new", offered: null })
    expect(takeToken(null, null)).toEqual({ token: null, offered: null })
  })

  it("never lets a token from the address replace the one in use before it is checked", () => {
    expect(takeToken("held", "x")).toEqual({ token: "held", offered: "x" })
    expect(takeToken("held", "held")).toEqual({ token: "held", offered: null })
    expect(takeToken("held", null)).toEqual({ token: "held", offered: null })
  })
})
