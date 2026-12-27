// What the agents' door costs a session. Everything here lies in front of a model and is paid for, so a limit holds it down: whoever writes a
// longer text finds out here. Counted with Codex on 27 December 2026: the eleven tools are 1,846 tokens, about four characters each, and the ten
// answers that are asked for most are 1,504 together, a little more than three characters each. See docs/api.md, section 5.

import { expect, test } from "bun:test"
import { isBuilt, operation } from "../operations"
import { instructions, listed, toolsNow } from "../operations/tools"
import { listing } from "../src/mcp/listing"
import { garden, NOW } from "./garden"
import { McpClient, optionsFor, stdioWire } from "./mcp-client"

/** What of a tool a model gets to see. Title, hints and marks are for the program around it. */
const seen = (tools: Record<string, unknown>[]): number => tools.map(it => JSON.stringify({ name: it.name, description: it.description, input_schema: it.inputSchema })).join("\n").length

test("the tools take less than 9,000 characters, and those that are always there less than 2,600", () => {
  const tools = listing(1)
  expect(tools.length).toBe(11)
  expect(seen(tools)).toBeLessThan(9_000)
  expect(seen(tools.filter(it => it._meta))).toBeLessThan(2_600)
  expect(instructions.length).toBeLessThan(1_500)
  // Claude Code cuts both at 4,096 characters.
  for (const it of tools) expect(String(it.description).length).toBeLessThan(600)
  expect(seen(tools)).toBeLessThan(seen(toolsNow().map(listed)) * 0.72)
})

test("no field that does nothing now, and no reference that a client would have to follow", () => {
  const tools = listing(1), of = (name: string) => Object.keys((tools.find(it => it.name === name)!.inputSchema as { properties: object }).properties)
  expect(of("review")).toEqual(["change", "verdict", "seen", "text", "file", "line", "project"])
  expect(of("say")).toEqual(isBuilt(operation("messages.post")) ? ["text", "to", "thread", "quotes", "project"] : ["text", "attempt", "project"])
  expect(JSON.stringify(tools)).not.toMatch(/\$ref|\$defs|x-foreign/)
  // When everything is built, everything is there.
  const all = listing(2, () => true).find(it => it.name === "review")!.inputSchema as { properties: object }
  expect(Object.keys(all.properties)).toEqual(["change", "verdict", "seen", "text", "file", "line", "factory", "project"])
})

/** The questions that come up most, with the most that their answers may take. The lines of a change and what agents wrote are as long as they are. */
const QUESTIONS: [string, string, Record<string, unknown>, number][] = [
  ["how is it going", "status", {}, 500],
  ["what changed since then", "status", { since: "ev_1041" }, 150],
  ["what does it want to know from me", "show", { what: "question", id: "Q5" }, 800],
  ["how far is this goal", "show", { what: "goal", id: "G12" }, 750],
  ["what is with this task", "show", { what: "task", id: "T41" }, 450],
  ["what did it change", "show", { what: "change", id: "T41" }, 550],
  ["what did the agents say", "messages", { thread: "T41" }, 2_800],
  ["who is working", "read", { steps: [{ as: "agents", call: "agents.list" }] }, 550],
  ["what does it cost", "read", { steps: [{ as: "cost", call: "spending.get", input: { by: "role" } }] }, 250],
  ["how do I try a task again", "find", { words: "retry a failed task" }, 600],
]
test("the ten most common questions take less than 7,300 characters together", async () => {
  const client = await new McpClient(stdioWire(optionsFor(garden({ messages: 60 })), { now: () => NOW, word: "7f3a" }), "2026-07-28").connect()
  let whole = 0
  for (const [question, name, args, most] of QUESTIONS) {
    const { text, isError } = await client.tool(name, args)
    expect([question, isError, text.length < most ? "short" : text.length]).toEqual([question, false, "short"])
    whole += text.length
  }
  await client.close()
  expect(whole).toBeLessThan(7_300)
})
