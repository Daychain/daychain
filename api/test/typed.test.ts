// Sentences of the service name commands. At a terminal they have to be commands that work, and lead to the factory that was asked.

import { expect, test } from "bun:test"
import { all, commandName, commandsAt, errors, isName, needs, nextTyped, type ErrorCode, type Name } from "../operations"
import { problemOf, Refused } from "../src/refuse"

const typed = new Set(all.filter(([, it]) => it.except.command === undefined).flatMap(([name, it]) => [commandName(name), ...(it.command.short ? [it.command.short] : [])]).concat("help"))

test("for every error there is a sentence without the name of a call, and each command in it is one", () => {
  for (const code of Object.keys(errors) as ErrorCode[]) for (const name of ["goals.create", "factory.status", null] as const) {
    const says = nextTyped(code, errors[code].next, name)
    expect([code, says, [...says.matchAll(/\b([a-z]+\.[a-z_]+)\b/g)].map(found => found[1]!).filter(isName), /[{}`]|Idempotency|\bcall\b/.test(says)]).toEqual([code, says, [], false])
    for (const [, command] of says.matchAll(/daychain ([a-z]+(?:[:-][a-z]+)*)/g)) expect([code, command, typed.has(command!)]).toEqual([code, command, true])
  }
  expect(nextTyped("not-found", errors["not-found"].next, "goals.get")).toBe("daychain goals:list shows what is there.")
  expect(nextTyped("wrong", errors.wrong.next, "goals.create")).toBe("daychain help goals:create shows what it takes.")
  const give = "An owner can give it with: daychain programs:give codex goals.create. Do not look for another way around it."
  expect(nextTyped("not-allowed", give, null)).toBe(give)
  expect(nextTyped("not-now", "Read it with goals.get, or look into `plans.get`.", null)).toBe("Read it with daychain goals:get, or look into daychain plans:get.")
})

test("the next step comes from the field that was wrong, and a final answer has none", () => {
  const next = (name: Name, more: { at?: string; next?: string }, code: ErrorCode = "not-found"): string => { const { next, at } = problemOf(new Refused(code, "No.", more), "req_1"); return nextTyped(code, next, name, at) }
  expect(next("settings.set", { at: "project" })).toBe("daychain projects:list shows what is there.")
  expect(next("tasks.create", { at: "goal" })).toBe("daychain goals:list shows what is there.")
  expect(next("limits.set", { at: "person" })).toBe("daychain people:list shows what is there.")
  expect(next("projects.read", { at: "path", next: "projects.files shows what is in the project." })).toBe("daychain projects:files shows what is in the project.")
  expect(next("projects.read", { next: "" }, "refused")).toBe("")
})

test("a command in a sentence of ours leads to the factory that was asked, and somebody's text stays as it is", () => {
  expect(commandsAt("Answer it with: daychain answer Q3 --project shop", null)).toBe("Answer it with: daychain answer Q3 --project shop")
  expect(commandsAt("Answer it with: daychain answer Q3 --project shop", "garden")).toBe("Answer it with: daychain answer --at garden Q3 --project shop")
  expect(commandsAt("daychain confirm K7QM", "Anna's garden")).toBe("daychain confirm --at 'Anna'\\''s garden' K7QM")
  expect(commandsAt("- \"Try daychain answer Q3 twice\" waits. Answer it with: daychain answer Q4\n- daychain asks:list", "b")).toBe("- \"Try daychain answer Q3 twice\" waits. Answer it with: daychain answer --at b Q4\n- daychain asks:list --at b")
  // It is about this computer, or has the factory in it already.
  for (const same of ["daychain up starts it.", "daychain factories:list shows them.", "daychain answer Q3 --at home", "The daychain way"]) expect(commandsAt(same, "garden")).toBe(same)
})

test("what waits says why in a plain sentence, and not what has to be written in which file", () => {
  for (const [id, need] of Object.entries(needs)) if (!need.done) expect([id, /^[A-Z][^/;—{}`]{20,140}\.$/.test(need.says)]).toEqual([id, true])
})
