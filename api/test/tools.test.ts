import { expect, test } from "bun:test"
import { isName, operation, target } from "../operations"
import { instructions, listed, tools, toolsNow } from "../operations/tools"
import { hasWay, isBuilt } from "../operations"

test("few tools, and their descriptions stay small", () => {
  expect(tools.length).toBe(11)
  const text = JSON.stringify(toolsNow().map(listed))
  // About four characters a token: under 4,000 tokens for everything a factory can do.
  expect(text.length).toBeLessThan(16_000)
  expect(tools.filter(tool => tool.always).length).toBeLessThanOrEqual(5)
  expect(tools.filter(tool => tool.does.length > 420).map(tool => tool.name)).toEqual([])
  for (const tool of tools) expect(tool.name).toMatch(/^[a-z_]{2,20}$/)
})

test("the first part of the instructions stands by itself", () => {
  expect(instructions.split("\n\n")[0]!.length).toBeLessThanOrEqual(512)
  expect(instructions.length).toBeLessThan(2_000)
})

test("schemas are what clients take", () => {
  for (const tool of tools) {
    const { inputSchema } = listed(tool) as { inputSchema: Record<string, unknown> }
    expect(inputSchema.type).toBe("object")
    for (const word of ["anyOf", "oneOf", "allOf", "$ref"]) expect(inputSchema[word]).toBeUndefined()
    expect(JSON.stringify(inputSchema)).not.toContain("#/models/")
  }
})

test("a tool calls operations that exist, that agents may have, and that do what the tool says", () => {
  for (const tool of tools) for (const { field, value, call } of tool.calls) {
    const properties = target(tool.in).properties!
    if (field) expect(properties[field]).toBeDefined()
    if (value) expect(target(properties[field!]!).enum).toContain(value)
    if (call === "any") continue
    expect(isName(call)).toBe(true)
    expect(hasWay(operation(call), "agent")).toBe(true)
    if (tool.effect === "reads") expect(operation(call).effect).toBe("reads")
  }
})

test("what is not built is not shown", () => {
  const review = toolsNow(name => name !== "changes.send_back" && isBuilt(operation(name))).find(tool => tool.name === "review")!
  expect(target(review.in).properties!.verdict!.enum).toEqual(["approve", "merge", "remark"])
  // `to` comes when the service takes messages for everybody. Until then only an agent at work hears something.
  expect(target(toolsNow().find(tool => tool.name === "say")!.in).properties!.to !== undefined).toBe(isBuilt(operation("messages.post")))
  // Nothing of a tool works: the tool is not there.
  expect(toolsNow(name => name !== "goals.create").some(tool => tool.name === "start_goal")).toBe(false)
  expect(toolsNow(() => false).map(tool => tool.name)).toEqual(["change"])
})
