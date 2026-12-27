import { expect, test } from "bun:test"
import { answerOf, sorted } from "../src/answer"
import { codes, ends } from "../src/trouble"

test("one form for every end", () => {
  expect(answerOf("check", { data: { a: 1 } })).toEqual({ ok: true, command: "check", code: 0, data: { a: 1 }, error: null })
  for (const [name, code] of Object.entries(codes)) if (code) expect(answerOf("x", { code, data: null })).toEqual({ ok: false, command: "x", code, data: null, error: { message: `${ends[name as keyof typeof codes]}.`, next: null } })
  expect(new Set(Object.values(codes)).size).toBe(Object.keys(codes).length)
})

test("what a factory answers: the data is what the API gives, and the rest stands beside it", () => {
  expect(sorted({ data: { factory: "home", project: "shop", data: { items: [] }, version: "v1", mark: null } })).toEqual({ code: 0, data: { items: [] }, beside: { factory: "home", project: "shop", version: "v1", mark: null } })
  expect(sorted({ data: { items: [1] } })).toEqual({ code: 0, data: { items: [1] }, beside: {} })
  const ask = { code: "K7QM" }, problem = { code: "limit", detail: "Over.", next: "Wait." }
  expect(sorted({ code: 3, data: { factory: "home", ask } })).toEqual({ code: 3, data: null, error: { message: "A person has to say yes first.", next: "daychain confirm K7QM" }, beside: { factory: "home", ask } })
  // The words of the command win, because it knows which factory was meant. The name of the error stays.
  expect(sorted({ code: 1, data: { factory: "home", problem, error: { message: "Over.", next: "daychain sign-in" } } })).toEqual({ code: 1, data: null, error: { message: "Over.", next: "daychain sign-in", code: "limit" }, beside: { factory: "home" } })
  expect(sorted({ code: 1, data: { trial: { possible: false, problem } } })).toEqual({ code: 1, data: null, error: { message: "Over.", next: "Wait.", code: "limit" }, beside: { trial: { possible: false, problem } } })
  expect(sorted({ code: 4, data: { data: { reached: false } } }).error).toBeUndefined()
})
