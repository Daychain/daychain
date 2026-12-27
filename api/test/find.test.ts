import { expect, test } from "bun:test"
import { isBuilt, operation, operationNames, type Name } from "../operations"
import { findOperations, stem } from "../src/find"

const first = (words: string, n = 3): Name[] => findOperations(words, { among: operationNames }).slice(0, n).map(it => it.name)

/** As people ask, and what they mean. */
const asked: [string, Name][] = [
  ["undo a merge", "changes.undo"], ["who is working", "agents.list"], ["retry a failed task", "tasks.retry"], ["stop everything", "work.pause"], ["how much did it cost today", "spending.get"],
  ["what does each goal cost", "spending.split"], ["split the spending by goal", "spending.split"], ["pause the work", "work.pause"], ["continue the work", "work.resume"], ["show the diff", "changes.diff"], ["cancel a goal", "goals.cancel"],
  ["deploy to production", "releases.go_live"], ["roll back the release", "releases.roll_back"], ["open a pull request", "publishing.open"], ["invite a colleague", "invites.create"], ["add an api key", "secrets.set"],
  ["every monday check the dependencies", "automations.create"], ["schedule a weekly run", "automations.create"], ["which model is used by reviewers", "routing.get"], ["change the daily budget", "limits.set"], ["daily limit", "limits.set"], ["project daily limit", "limits.set"], ["what is wrong with the factory", "trouble.list"],
  ["why is this task stuck", "tasks.why"], ["read what the agents said", "messages.list"], ["tell an agent something", "agents.message"], ["what waits for me", "asks.list"], ["approve a merge", "merges.approve"],
  ["see a screenshot", "proof.list"], ["who did what", "records.list"], ["make a backup", "backups.create"], ["connect slack", "connectors.add"], ["install a plugin", "plugins.install"],
  ["what did the agents decide", "decisions.list"], ["run the tests", "checks.run"], ["remember this", "memory.write"], ["give work from my computer to the factory", "work.hand_over"], ["block a program", "programs.stop"],
  ["pause only one goal", "goals.pause"], ["change the budget of a goal", "goals.change"], ["take back an answer I gave", "questions.correct"], ["put a question aside", "questions.put_aside"], ["what did it cost per goal", "spending.split"], ["cost per goal", "spending.split"], ["agreed behaviours shown to work", "validations.list"], ["proof of a goal", "validations.list"], ["read a file of the project", "projects.read"], ["put the product live", "releases.go_live"], ["what should be better", "improvements.list"],
  ["report a bug", "signals.report"], ["something is broken", "signals.report"], ["put many improvements aside at once", "improvements.sort"], ["what should be fixed next", "improvements.list"], ["repair things automatically", "improvements.set"], ["read issues from github", "issues.list"], ["what did the factory learn", "lessons.list"],
  ["what changed since yesterday", "events.since"], ["change a setting", "settings.set"], ["add a repository", "projects.create"], ["is there an update", "updates.check"], ["send events to my server", "webhooks.create"],
]
test("what people ask for is among the first three", () => {
  expect(asked.filter(([words, name]) => !first(words).includes(name)).map(([words, name]) => `${words}: ${name}, but ${first(words, 5).join(" ")}`)).toEqual([])
})
test("and mostly it is the very first", () => { expect(asked.filter(([words, name]) => first(words, 1)[0] === name).length).toBeGreaterThanOrEqual(Math.floor(asked.length * 0.6)) })

/** What a Codex looked for when it had to write to a colleague, and what it then had to find. */
test.skipIf(!isBuilt(operation("messages.post")))("writing to somebody is found by the words that people have for it", () => {
  for (const words of ["message", "say", "ask Mara", "write to a colleague", "tell an agent something", "talk to somebody", "send a message", "reply"]) expect([words, first(words, 2).includes("messages.post")]).toEqual([words, true])
  for (const words of ["messages", "room", "read a room", "what was said"]) expect([words, first(words, 3).includes("messages.list")]).toEqual([words, true])
  expect(first("room").includes("channels.list")).toBe(true)
  expect(first("what became of my wish", 1)).toEqual(["messages.get"])
})

test("an exact name wins, in every way of writing it", () => {
  for (const words of ["tasks.retry", "tasks:retry", "tasks retry"]) expect(first(words, 1)).toEqual(["tasks.retry"])
  expect(first("work hand-over", 1)).toEqual(["work.hand_over"])
})
test("only among what may be found", () => {
  expect(findOperations("undo a merge", { among: ["tasks.get"] }).map(it => it.name)).toEqual([])
  expect(findOperations(null, { among: operationNames, area: "goals." }).every(it => it.name.startsWith("goals."))).toBe(true)
  expect(findOperations("goal", { among: operationNames, effect: "reads" }).some(it => it.name === "goals.create")).toBe(false)
  expect(findOperations("", { among: operationNames }).length).toBe(operationNames.length)
})
test("nonsense finds nothing, and nothing breaks", () => {
  expect(first("qqqq zzzz")).toEqual([])
  for (const words of ["", "   ", "???", "constructor __proto__", "a".repeat(5_000)]) expect(Array.isArray(first(words))).toBe(true)
  expect(stem("retries")).toBe(stem("retry"))
})
