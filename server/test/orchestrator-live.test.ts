// One conversation with a real model. It costs money and needs its program and sign-in, so it only runs when somebody asks for it:
//
//   DAYCHAIN_LIVE=codex:gpt-5.5 bun test orchestrator-live
//
// The factory in it is the example, so nothing real can change.

import { expect, test } from "bun:test"
import { join } from "node:path"
import { loadConfig } from "../src/config"
import { startService } from "../src/service"
import type { ChatMessage } from "../../shell/connect/contract/client-contract"
import { tempDir } from "./helpers"
import { until } from "./service.harness"
import { createToken } from "../src/auth"
import { writeFileSync } from "node:fs"

const [harness = "", model = ""] = (process.env.DAYCHAIN_LIVE ?? "").split(":")

test.skipIf(!harness || !model)("a real model finds out how things stand, says it in plain words and does what it was asked to", async () => {
  const home = tempDir()
  writeFileSync(join(home, "config.json"), JSON.stringify({ workstreams: [{ id: "demo", name: "Garden shop", engine: "fixture" }] }))
  const service = startService({ config: loadConfig({ DAYCHAIN_HOME: home }), port: 0, bind: "127.0.0.1", appDir: join(home, "none"), version: "1", vault: false, env: process.env, models: { picks: [{ harness, model, effort: "" }] } })
  const { token } = createToken(service.store, { label: "Test", role: "owner", user: "Anna" }, Date.now())
  const call = async (path: string, body?: object): Promise<any> => (await fetch(`${service.url}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  try {
    await until(async () => (await call("/api/workstreams")).length)
    const chat = await call("/api/chat/sessions", { workstream: "demo" })
    const ask = async (text: string): Promise<ChatMessage> => {
      const { reply } = await call(`/api/chat/sessions/${chat.id}/messages`, { text }), last = await until(async () => { const one = (await call(`/api/chat/sessions/${chat.id}/messages`)).find(({ id }: ChatMessage) => id === reply.id) as ChatMessage; return one.state === "streaming" ? null : one }, "The answer", 180_000)
      console.log(`\nAnna: ${text}\nOrchestrator (${last.model}, $${last.cost.toFixed(4)}, ${last.steps.map(step => step.tool).join(" ") || "without a look"}):\n${last.body}${last.error ? `\nERROR ${last.error}` : ""}${last.proposals.map(card => `\n  [card] ${card.title} ${card.text}`).join("")}`)
      expect(last).toMatchObject({ state: "done", error: "" })
      return last
    }
    await ask("Is there anything you need from me?")
    const paused = await ask("Hold everything for now, I want to look at the prices first.")
    expect(paused.steps.map(({ tool }) => tool)).toContain("work.pause")
    expect((await call("/api/workstreams"))[0].state).toBe("paused")
    expect((await ask("Fine, go on.")).proposals.map(({ kind }) => kind)).toEqual(["resume"])
  } finally { await service.stop() }
}, 600_000)
