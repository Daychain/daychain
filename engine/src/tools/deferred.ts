// Tools that are looked up when needed. Only two short ones are declared to the
// model, so a hundred tools cost no more context than two until one is used.

import type { Grant, ToolResult } from "../contract.ts"
import { bad, good } from "./result.ts"
import { s } from "./schema.ts"
import type { FactoryTool } from "./server.ts"
import { oneLine } from "../text.ts"

const mostSchemas = 3
/** Every tool of several services fits, because each takes one line of the list. */
const mostListed = 100
const mostOthers = 40
const lineLength = 100

export const searchName = "tool_search"
export const callName = "tool_call"

export const searchSchema = s.object({ query: s.text("What you want to do, or the name of a tool. Leave out to list every extra tool.", 300) }, [])
/** `args` is checked against the schema of the tool that is called, not here. */
export const callSchema = { type: "object", properties: { name: s.text("Name from tool_search.", 200), args: { type: "object", description: "Arguments as that tool's schema describes." } }, required: ["name"], additionalProperties: false }

export const searchHint = "Find extra tools for this task that are not listed here. Shows how to use the best matches."
export const callHint = "Use an extra tool that tool_search showed."

/** Shows matching tools from `tools`, which already holds only what the session may use. */
export function searchTools(tools: FactoryTool[], query: string | undefined): ToolResult {
  if (tools.length === 0) return good("There are no extra tools for this task.")
  if (query === undefined) return good(list(tools), tools.length > mostListed ? "search with a query to see the others" : null)
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const ranked = tools
    .map((tool) => ({ tool, score: score(tool, query, words) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name))
    .map((entry) => entry.tool)
  if (ranked.length === 0) return bad(`No extra tool matches. Extra tools:\n${list(tools)}`)
  const shown = ranked.slice(0, mostSchemas).map((tool) => `${tool.name}: ${tool.hint}\narguments: ${JSON.stringify(tool.schema)}`)
  const others = ranked.slice(mostSchemas)
  return good([...shown, ...(others.length === 0 ? [] : [`Also: ${others.slice(0, mostOthers).map((tool) => tool.name).join(", ")}`]), "Use one with tool_call."].join("\n\n"))
}

/** Only the first sentence. The rest comes with the schema, when somebody searches for the tool. */
const list = (tools: FactoryTool[]) => tools.slice(0, mostListed).map((tool) => `${tool.name}: ${oneLine(/^.+?[.!?](?=\s)/s.exec(tool.hint)?.[0] ?? tool.hint, lineLength)}`).join("\n")

function score(tool: FactoryTool, query: string, words: string[]): number {
  if (tool.name === query.trim()) return 1000
  const name = tool.name.toLowerCase()
  const hint = tool.hint.toLowerCase()
  return words.reduce((sum, word) => sum + (name.includes(word) ? 3 : 0) + (word.length > 2 && hint.includes(word) ? 1 : 0), 0)
}

/** Which of `tools` this session may use. A tool that is not granted does not exist for it. */
export const visible = (tools: FactoryTool[], grant: Grant) => tools.filter((tool) => grant.tools.includes(tool.name) && (tool.shownTo?.(grant) ?? true))
