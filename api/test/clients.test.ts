// The first messages of real clients, as they were recorded on 27 December 2026 with a server that only listens, and what our door answers.

import { expect, test } from "bun:test"
import type { Rpc } from "../contract"
import { garden, NOW } from "./garden"
import { optionsFor, stdioWire } from "./mcp-client"

const META = "io.modelcontextprotocol/"
const meta = (client: object, abilities: object, more: object = {}): object => ({ ...more, _meta: { [`${META}protocolVersion`]: "2026-07-28", [`${META}clientInfo`]: client, [`${META}clientCapabilities`]: abilities } })
const CLAUDE = [{ name: "claude-code", title: "Claude Code", version: "2.1.358", description: "Anthropic's agentic coding tool", websiteUrl: "https://claude.com/claude-code" }, { roots: { listChanged: true }, elicitation: { form: {}, url: {} } }] as const
const OPENCODE = [{ name: "opencode", version: "2.5.1" }, { elicitation: { form: {}, url: {} }, roots: {}, extensions: { [`${META}events`]: {} } }] as const
const CODEX = { capabilities: { experimental: { "codex/auth-change": {} }, extensions: { "codex/connection-lease": {} }, elicitation: { form: {}, url: {} } }, clientInfo: { name: "codex-mcp-client", title: "Codex", version: "0.177.4" } }
const LISTEN = { notifications: { toolsListChanged: true, promptsListChanged: true, resourcesListChanged: true } }

async function play(messages: object[]): Promise<Rpc[]> {
  const wire = stdioWire(optionsFor(garden()), { now: () => NOW })
  wire.raw(messages.map(it => `${JSON.stringify({ jsonrpc: "2.0", ...it })}\n`).join(""))
  await Bun.sleep(60)
  await wire.close()
  return wire.out.map(line => JSON.parse(line) as Rpc)
}
const of = (said: Rpc[], id: string | number): any => said.find(it => it.id === id && !it.method)

test("Claude Code 2.1.358 and OpenCode 2.5.1: the newest protocol, a line for news before anything else, names and numbers mixed", async () => {
  for (const [client, abilities] of [CLAUDE, OPENCODE]) {
    const said = await play([
      { id: "server-discover-probe-1", method: "server/discover", params: meta(client, abilities) }, { id: "listen:0", method: "subscriptions/listen", params: meta(client, abilities, LISTEN) }, { id: 0, method: "server/discover", params: meta(client, abilities) },
      { id: 1, method: "tools/list", params: meta(client, abilities) }, { id: 2, method: "prompts/list", params: meta(client, abilities) }, { id: 3, method: "tools/call", params: meta(client, abilities, { name: "status", arguments: {} }) }, { method: "notifications/cancelled", params: meta(client, abilities, { requestId: "listen:0" }) },
    ])
    expect(of(said, "server-discover-probe-1").result).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18"], cacheScope: "private" })
    expect(of(said, 1).result.tools.length).toBe(11); expect(of(said, 2).result.prompts.length).toBe(3); expect(of(said, 3).result.content[0].text).toContain("Garden shop works on 2 goals")
    // The list of tools never changes while the door is open, so it promises nothing about it.
    const heard = said.find(it => it.method === "notifications/subscriptions/acknowledged")!
    expect(heard.params).toEqual({ notifications: {}, _meta: { [`${META}subscriptionId`]: "listen:0" } })
    // The four that Claude Code has in front of the model from the start. The others it looks up.
    expect(of(said, 1).result.tools.filter((it: any) => it._meta?.["anthropic/alwaysLoad"]).map((it: any) => it.name)).toEqual(["status", "start_goal", "wait", "find"])
  }
})

test("Codex 0.177.4: asks for the newest first, and falls back to 2025-06-18 with a server that does not know it", async () => {
  const first = await play([{ id: 0, method: "server/discover", params: meta(CODEX.clientInfo, CODEX.capabilities) }, { id: 1, method: "tools/list", params: meta(CODEX.clientInfo, CODEX.capabilities) }])
  expect(of(first, 0).result.supportedVersions[0]).toBe("2026-07-28"); expect(of(first, 1).result.tools.length).toBe(11)
  const older = await play([{ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", ...CODEX } }, { method: "notifications/initialized" }, { id: 2, method: "tools/list", params: { _meta: { progressToken: 0 } } }, { id: 3, method: "tools/call", params: { _meta: { progressToken: 1, threadId: "x" }, name: "wait", arguments: { for: "G12" } } }])
  expect(of(older, 1).result.protocolVersion).toBe("2025-06-18"); expect(of(older, 2).result.tools.length).toBe(11); expect(of(older, 3).result.content[0].text).toContain("needs you")
})
