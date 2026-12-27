import { describe, expect, it } from "vitest"
import { confirmCommand, confirmPage } from "./confirm"
import { tomorrow } from "./Later"
import { after, standing } from "./order"
import { asked } from "./samples"
import { answerWith, inside, meanwhile } from "./words"

describe("the words on the button", () => {
  it.each([
    ["Until 24 hours before", "until 24 hours before"],
    ["VAT is on top.", "VAT is on top"],
    ["I will do it", "I will do it"],
    ["  Two\n lines ", "two lines"],
    ["x".repeat(200), `${"x".repeat(79)}…`],
  ])("puts %j in a sentence", (label, says) => expect(inside(label)).toBe(says))
  it("says nothing of a choice while there is none", () => expect(answerWith(null)).toBe("Answer"))
})

describe("what goes on meanwhile", () => {
  const task = (id: string, status: string, ...blockedBy: string[]) => ({ id, status, blockedBy })
  const of = asked()
  it.each([
    ["nothing waits with it", [task("T11", "blocked"), task("T12", "running")], "Everything else in this goal goes on."],
    ["one waits with it", [task("T11", "blocked"), task("T12", "todo", "T11"), task("T13", "running")], "One other piece of this goal waits with it. Everything else goes on."],
    ["one waits for one that waits", [task("T11", "blocked"), task("T12", "todo", "T11"), task("T14", "todo", "T12"), task("T13", "running")], "2 other pieces of this goal wait with it. Everything else goes on."],
    ["all wait", [task("T11", "blocked"), task("T12", "todo", "T11")], "The rest of this goal waits for your answer."],
    ["the others are done", [task("T11", "blocked"), task("T12", "done"), task("T13", "canceled")], "It is the last piece of this goal."],
  ])("counts it: %s", (_, tasks, says) => expect(meanwhile(of, tasks, true)).toBe(says))
  it("says nothing when it is not known, and not that work goes on while the goal stands still", () => {
    expect(meanwhile(of, null, true)).toBe("")
    expect(meanwhile(of, [task("T12", "running")], false)).toBe("")
  })
})

describe("the order", () => {
  it("keeps what stood where it stood, and puts what comes in at the end", () => {
    expect(standing(["b", "c"], ["a", "c", "b"], () => false)).toEqual(["b", "c", "a"])
    expect(standing(["a", "b"], ["b"], (key) => key === "a")).toEqual(["a", "b"])
    expect(standing(["a", "b"], ["b"], () => false)).toEqual(["b"])
  })
  it("goes on to the next one below, and then to the first", () => {
    expect(after(["a", "b", "c"], "b", new Set(["a", "c"]))).toBe("c")
    expect(after(["a", "b", "c"], "c", new Set(["a", "b"]))).toBe("a")
    expect(after(["a"], "a", new Set())).toBeNull()
  })
})

describe("where a yes is given", () => {
  const page = (...ways: string[]) => confirmPage({ code: "K7QM", ways }, "factory.example:4180")
  it("is only ever the page of this factory for this request", () => {
    expect(page("https://factory.example:4180/confirm/K7QM")).toBe("https://factory.example:4180/confirm/K7QM")
    for (const other of ["https://evil.example/confirm/K7QM", "https://factory.example:4180/confirm/OTHER", "https://factory.example:4180/confirm/K7QM?next=x", "https://a:b@factory.example:4180/confirm/K7QM", "javascript:alert(1)", "http://localhost:4180/confirm/K7QM", "daychain confirm K7QM"]) expect(page(other)).toBeNull()
  })
  it("puts the command together itself, and only with a code that is one", () => {
    expect(confirmCommand({ code: "K7QM" })).toBe("daychain confirm K7QM")
    expect(confirmCommand({ code: "K7; rm" })).toBeNull()
  })
})

it("calls eight in the morning of the next day tomorrow", () => {
  const at = new Date(tomorrow(new Date(2026, 11, 31, 23, 50).getTime()))
  expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours()]).toEqual([2027, 0, 1, 8])
})
