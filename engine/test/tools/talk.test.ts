import { afterEach, describe, expect, test } from "bun:test"
import type { Grant } from "../../src/contract.ts"
import type { FactoryTool } from "../../src/tools/server.ts"
import { QUESTION } from "../../src/core/rules.ts"
import { world } from "../core/helpers"
import { s } from "../../src/tools/schema.ts"
import { client, coder, factory, folderComputer } from "./support.ts"

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})
async function session(grant: Partial<Grant> = {}, options: Parameters<typeof factory>[0] = {}, canned: Parameters<typeof folderComputer>[1] = {}) {
  const hub = factory(options)
  const box = folderComputer({ "src/a.ts": "x" }, canned)
  await box.ready
  cleanups.push(() => hub.server.stop(), () => box.computer.destroy())
  const log = hub.ledger.open(1)
  return { ...hub, ...box, log, ...client(hub.server.open(coder(grant), box.computer)) }
}

describe("run", () => {
  test("runs a named check, shows how it ended, and keeps what the engine saw", async () => {
    const { call, ran, log } = await session({}, {}, { "npm test": { exitCode: 1, stdout: "1 failed", stderr: "warning", ms: 1234 } })
    expect(await call("run", { check: "test" })).toEqual({ ok: false, text: "Exit code 1 after 1.2 s.\n--- stdout\n1 failed\n--- stderr\nwarning" })
    expect(ran).toEqual([["npm", "test"]])
    expect(log.commands).toEqual([{ command: ["npm", "test"], exitCode: 1, ms: 1234 }])
  })

  test("only named checks, unless the grant allows any command", async () => {
    const limited = await session()
    expect((await limited.call("run", { command: ["cat", "/etc/passwd"] })).text).toContain("Only named checks")
    expect(limited.calls[0]!.denied).toBe(true)
    expect((await limited.call("run", { check: "constructor" })).text).toContain("no check called")
    expect((await limited.call("run", { check: "test", command: ["ls"] })).ok).toBe(false)
    expect((await limited.call("run", {})).ok).toBe(false)
    expect([limited.ran, limited.log.commands]).toEqual([[], []])
    const free = await session({ run: "any" }, {}, { "echo $(id) && ls": { stdout: "literal" } })
    expect((await free.call("run", { command: ["echo", "$(id) && ls"] })).text).toContain("literal")
    expect(free.ran).toEqual([["echo", "$(id) && ls"]])
  })

  test("is unknown when nothing may be run, and cannot be a way to see hidden source", async () => {
    const none = await session({ run: "none" })
    expect(await none.list()).not.toContain("run")
    expect((await none.call("run", { check: "test" })).text).toBe("unknown tool: run")
    const blind = await session({ run: "any", source: false })
    expect((await blind.call("run", { command: ["cat", "src/a.ts"] })).text).toContain("may not see the source")
    expect(blind.ran).toEqual([])
  })

  test("keeps the start and the end of long output, and says when time ran out", async () => {
    const { call } = await session({}, {}, { "npm test": { stdout: `FIRST${"x".repeat(50_000)}LAST`, exitCode: null, timedOut: true } })
    const { ok, text } = await call("run", { check: "test", seconds: 7 })
    expect(ok).toBe(false)
    expect(text).toContain("not finished after 7 s")
    expect(text).toContain("FIRST")
    expect(text).toContain("LAST")
    expect(text.length).toBeLessThan(17_000)
    expect((await call("run", { check: "test", seconds: 100_000 })).text).toContain("at most 900")
  })
})

describe("say", () => {
  test("is written by the session itself, whatever the model claims", async () => {
    const { call, messages } = await session()
    const words = { to: ["Zelda"], about: "The greeting", text: "Half done.", answer: false }
    expect((await call("say", words)).ok).toBe(true)
    expect(messages).toEqual([{ from: "agent:coder-1", task: "T1", ...words }])
    expect((await call("say", { ...words, from: "person:owner" })).ok).toBe(false)
    expect((await call("say", { ...words, kind: "decision" })).ok).toBe(false)
    expect(messages).toHaveLength(1)
  })

  test("is there only for whom the grant allows it", async () => {
    const none = await session({ sayTo: "none" })
    expect((await none.call("say", { to: ["Zelda"], about: "The greeting", text: "x", answer: false })).text).toBe("unknown tool: say")
    expect(none.messages).toEqual([])
  })
})

describe("ask", () => {
  const options = [{ label: "Yes", leadsTo: "We ship." }, { label: "No", leadsTo: "We wait." }]

  test("an engineering question is answered and never reaches a person", async () => {
    const { call, questions, asked } = await session()
    for (const about of ["engineering", "scope", "dependency", "sensitive_path", "task_budget", "operations"]) expect((await call("ask", { question: "Which helper?", class: about, advice: "a", options })).text).toBe("Use the existing helper.")
    expect(questions).toEqual([])
    expect(asked).toHaveLength(6)
  })

  test("a person's decision needs advice and options, and is limited per session", async () => {
    const { call, questions, calls } = await session()
    expect((await call("ask", { question: "Ship it?", class: "release" })).text).toContain("give your advice")
    expect((await call("ask", { question: "Ship it?", class: "release", advice: "Yes", options: options.slice(0, 1) })).ok).toBe(false)
    expect(questions).toEqual([])
    expect((await call("ask", { question: "Ship it?", class: "release", advice: "Yes", options })).text).toContain("question Q1")
    expect(questions[0]).toMatchObject({ class: "release", advice: "Yes", options: [{ key: "a", label: "Yes" }, { key: "b" }] })
    await call("ask", { question: "Pay?", class: "spend_limit", advice: "No", options })
    expect((await call("ask", { question: "Again?", class: "legal", advice: "No", options })).text).toContain("as often as it may")
    expect(questions).toHaveLength(2)
    expect(calls.at(-1)!.denied).toBe(true)
  })

  test("no colleague answers in a person's place when the question could not be put to one", async () => {
    const { call, asked } = await session({}, { raise: async () => ({ refused: "A person answered this already: No." }) })
    const answer = await call("ask", { question: "May we use this licence?", class: "legal", advice: "Yes", options })
    expect(answer).toMatchObject({ ok: false, text: expect.stringContaining("answered this already: No.") })
    expect(asked).toEqual([])
  })

  test("what fits the tool also fits the kernel", async () => {
    const { call, questions } = await session(), long = (max: number) => "a".repeat(max)
    const most = { question: long(QUESTION.question), class: "legal", advice: long(QUESTION.advice), options: Array.from({ length: QUESTION.options }, () => ({ label: long(QUESTION.label), leadsTo: long(QUESTION.leadsTo) })) }
    expect((await call("ask", most)).ok).toBe(true)
    const w = world(), { tasks } = await w.running()
    expect(w.kernel.ask({ ...questions[0]!, task: tasks[0]!, goal: null }, "agent:coder-1")).toMatchObject({ needsPerson: true })
    for (const over of [{ question: `${most.question}a` }, { advice: `${most.advice}a` }, { options: [...most.options, most.options[0]!] }]) expect((await call("ask", { ...most, ...over })).ok).toBe(false)
  })
})

describe("finish", () => {
  const good = { status: "done", blockedBecause: "", handoff: { summary: "Did it.", done: ["a"], notDone: [], issues: [], files: ["src/a.ts"], next: "" } }

  test("ends the session: nothing works afterwards", async () => {
    const { call, log, text } = await session()
    expect((await call("finish", good)).ok).toBe(true)
    await log.ended
    expect(log.finish).toMatchObject({ status: "done", handoff: { summary: "Did it." } })
    expect((await call("write", { path: "src/a.ts", content: "late" })).text).toBe("This session has ended.")
    expect((await call("finish", { ...good, handoff: { ...good.handoff, summary: "Changed." } })).ok).toBe(false)
    log.end(null)
    expect([await text("src/a.ts"), log.finish!.handoff.summary]).toEqual(["x", "Did it."])
  })

  test("a wrong answer gets its fault back once, and then the session is over", async () => {
    const first = await session()
    expect((await first.call("finish", { ...good, handoff: { ...good.handoff, done: "a" } })).text).toBe('Not accepted: "handoff.done" must be a list. Correct it and call finish once more.')
    expect(first.log.over).toBe(false)
    expect((await first.call("finish", good)).ok).toBe(true)
    const second = await session()
    await second.call("finish", {})
    expect((await second.call("finish", { ...good, status: "maybe" })).text).toContain("The session ends here")
    expect([second.log.over, second.log.finish]).toEqual([true, null])
  })

  test("a tester whose tests pass at once is told once, while it can still do something about it", async () => {
    const passes = { "npm test": { exitCode: 0 } }, held = [{ what: "The list is sorted", path: "src/a.ts", find: "sort()", put: "" }]
    const a = await session({ role: "tester", write: ["test/**"] }, {}, passes)
    await a.call("run", { check: "test" })
    expect((await a.call("finish", good)).text).toContain('hand the tests over with "holds"')
    expect([a.log.over, a.log.faults]).toEqual([false, 0])
    expect((await a.call("finish", { ...good, holds: held })).ok).toBe(true)
    expect(a.log.finish!.holds).toEqual(held)
    // It may insist. Then the machine looks for itself.
    const b = await session({ role: "tester" }, {}, passes)
    await b.call("run", { check: "test" }); await b.call("finish", good)
    expect((await b.call("finish", good)).ok).toBe(true)
    // Tests that fail, or somebody else's part, raise no doubt.
    const red = await session({ role: "tester" }, {}, { "npm test": { exitCode: 1 } }), coded = await session({}, {}, passes)
    for (const one of [red, coded]) { await one.call("run", { check: "test" }); expect((await one.call("finish", good)).ok).toBe(true) }
  })

  test("status and reason must agree", async () => {
    const a = await session()
    expect((await a.call("finish", { ...good, status: "blocked" })).text).toContain("must say why")
    expect((await a.call("finish", { ...good, status: "blocked", blockedBecause: "The task contradicts itself." })).ok).toBe(true)
    const b = await session()
    expect((await b.call("finish", { ...good, blockedBecause: "x" })).text).toContain("must be empty")
  })
})

describe("tools on demand", () => {
  const make = (name: string, hint: string, seen: unknown[] = []): FactoryTool => ({
    name,
    hint,
    schema: s.object({ query: s.text("SCHEMA-MARK") }),
    effect: "read",
    async run(_, args) {
      seen.push(args)
      return { ok: true, text: `${name} ran`, more: null }
    },
  })

  test("are not declared, are found with their schema, and run under the same rules", async () => {
    const seen: unknown[] = []
    const deferred = [make("memory_search", "Search what earlier agents learned.", seen), make("browser_open", "Open the product in a browser."), ...Array.from({ length: 100 }, (_, i) => make(`other_${i}`, "Something else."))]
    const { call, rpc, calls } = await session({ tools: ["tool_search", "tool_call", "memory_search", ...deferred.slice(2).map((tool) => tool.name)] }, { deferred })
    const declared = JSON.stringify((await rpc("tools/list")).result)
    expect(declared).not.toContain("SCHEMA-MARK")
    expect(declared.length).toBeLessThan(1200)
    const found = (await call("tool_search", { query: "what did earlier agents learn" })).text
    expect(found).toStartWith("memory_search: Search what earlier agents learned.")
    expect(found).toContain("SCHEMA-MARK")
    expect((await call("tool_search", { query: "browser" })).text).not.toContain("browser_open")
    expect(await call("tool_call", { name: "memory_search", args: { query: "x" } })).toEqual({ ok: true, text: "memory_search ran" })
    expect((await call("tool_call", { name: "memory_search", args: { query: 1 } })).text).toBe('"query" must be text.')
    expect((await call("tool_call", { name: "browser_open", args: { query: "x" } })).text).toBe("unknown tool: browser_open")
    expect(seen).toEqual([{ query: "x" }])
    expect(calls.slice(-3).map(({ tool, ok, denied }) => [tool, ok, denied])).toEqual([["memory_search", true, false], ["memory_search", false, false], ["browser_open", false, true]])
  })

  test("tool_call must itself be granted, and does not reach itself", async () => {
    const without = await session({ tools: ["read"] })
    expect((await without.call("tool_call", { name: "read", args: { path: "src/a.ts" } })).text).toBe("unknown tool: tool_call")
    const withIt = await session()
    expect((await withIt.call("tool_call", { name: "tool_call", args: {} })).text).toBe("unknown tool: tool_call")
    expect((await withIt.call("tool_call", { args: {} })).text).toBe('"name" is missing.')
    expect((await withIt.call("tool_search", {})).text).toContain("no extra tools")
  })
})
