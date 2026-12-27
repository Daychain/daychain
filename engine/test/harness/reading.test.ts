// How the programs' output is read, and what the lock check notices.

import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { processStart } from "../../src/git/lock.ts"
import { claudeDialect, claudeProvider } from "../../src/harness/claude.ts"
import { minimalEnv, startChild } from "../../src/harness/child.ts"
import { codexDialect, defaultFeatures, lockedCatalog } from "../../src/harness/codex.ts"
import { lockFault, toolNames } from "../../src/harness/lock.ts"
import { piDialect } from "../../src/harness/pi.ts"
import { payAsItGoes, type Price } from "../../src/harness/program.ts"
import { systemClock } from "../../src/tools/clock.ts"
import { handClock } from "../tools/support.ts"

const { clock } = handClock()

describe("claude", () => {
  const init = (tools: string[], status = "connected") => ({ type: "system", subtype: "init", tools, mcp_servers: [{ name: "daychain", status }] })

  test("a session with any tool of its own, or without ours, is stopped", () => {
    expect(claudeDialect(clock).read(init(["mcp__daychain__read"]))).toEqual([])
    expect(claudeDialect(clock).read(init(["mcp__daychain__read", "Bash"]))).toMatchObject([{ type: "unlocked", detail: expect.stringContaining("Bash") }])
    expect(claudeDialect(clock).read(init(["mcp__other__read"]))).toMatchObject([{ type: "unlocked" }])
    expect(claudeDialect(clock).read(init([], "failed"))).toMatchObject([{ type: "unlocked", detail: expect.stringContaining("could not reach") }])
  })

  test("a used-up plan is unavailable, with the program's own words", () => {
    // Shape taken from a real refusal.
    const refusal = { type: "result", subtype: "success", is_error: true, api_error_status: 429, terminal_reason: "api_error", total_cost_usd: 0, result: "You've hit your weekly limit" }
    expect(claudeDialect(clock).read(refusal)).toEqual([{ type: "final", why: "unavailable", detail: "You've hit your weekly limit" }])
    expect(claudeDialect(clock).read({ type: "result", subtype: "error_max_budget_usd", is_error: true, total_cost_usd: 1 })).toMatchObject([{ type: "usage", cost: 1 }, { type: "final", why: "limit" }])
  })

  test("the total cost is only counted once", () => {
    const dialect = claudeDialect(clock)
    const cost = (total: number) => dialect.read({ type: "result", subtype: "success", total_cost_usd: total, result: "" }).filter((reading) => reading.type === "usage")
    expect([cost(0.25), cost(0.75), cost(0.75)]).toMatchObject([[{ cost: 0.25 }], [{ cost: 0.5 }], []])
  })
})

test("each reply is paid for when it comes, and the total at the end only adds what is missing", () => {
  const run = (total: number, price: Price | null) => {
    const { read } = claudeDialect(clock), charge = payAsItGoes(price)
    const reply = [{ type: "stream_event", event: { type: "message_start", message: { usage: { input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 } } } }, { type: "stream_event", event: { type: "message_delta", usage: { output_tokens: 100_000 } } }]
    return [...reply, ...reply, { type: "result", subtype: "success", total_cost_usd: total, result: "" }].flatMap(read).flatMap((reading) => (reading.type === "usage" ? charge(reading) ?? [] : [])).map(({ cost }) => Number(cost.toFixed(6)))
  }
  const price = { fresh: 1, cached: 0.1, output: 5 }
  expect(run(4, price)).toEqual([1.6, 1.6, 0.8])
  expect(run(3, price)).toEqual([1.6, 1.6])
  expect(run(3, null)).toEqual([0, 0, 3])
})

test("codex and pi are stopped when they act by themselves", () => {
  const codex = codexDialect(clock, null)
  for (const type of ["command_execution", "file_change", "web_search", "something_new"]) expect(codex.read({ type: "item.started", item: { id: "1", type } })).toMatchObject([{ type: "unlocked" }])
  expect(codex.read({ type: "item.completed", item: { id: "1", type: "mcp_tool_call", server: "other", tool: "x" } })).toMatchObject([{ type: "unlocked" }])
  expect(codex.read({ type: "item.started", item: { id: "1", type: "mcp_tool_call", server: "daychain", tool: "read" } })).toEqual([])
  // What a real Codex reports when the model lists resources. That asks our own server and no other, so it is no reason to end the session.
  const listing = (server: string, tool: string) => codex.read({ type: "item.started", item: { id: "1", type: "mcp_tool_call", server, tool } })
  for (const tool of ["list_mcp_resources", "list_mcp_resource_templates"]) expect([listing("codex", tool), listing("daychain", tool)]).toEqual([[], []])
  expect([listing("codex_apps", "list_mcp_resources"), listing("codex", "read_mcp_resource")]).toEqual([[{ type: "unlocked", detail: "Codex used something of its own: mcp_tool_call list_mcp_resources of codex_apps." }], [{ type: "unlocked", detail: "Codex used something of its own: mcp_tool_call read_mcp_resource of codex." }]])
  expect(piDialect(clock).read({ type: "tool_execution_start", toolCallId: "1", toolName: "bash" })).toMatchObject([{ type: "unlocked" }])
  expect(piDialect(clock).read({ type: "tool_execution_start", toolCallId: "1", toolName: "mcp__daychain__run" })).toEqual([])
})

test("claude and pi say which model really answered", () => {
  const start = (model: string) => ({ type: "stream_event", event: { type: "message_start", message: { model, usage: {} } } })
  expect(claudeDialect(clock).read(start("other-model-5"))).toEqual([{ type: "model", name: "other-model-5" }])
  const said = (over: object) => ({ type: "message_end", message: { role: "assistant", model: "asked", usage: {}, ...over } })
  // pi only says so when it was another one.
  expect(piDialect(clock).read(said({ responseModel: "other-model-5" }))).toMatchObject([{ type: "model", name: "other-model-5" }, { type: "usage" }])
  expect(piDialect(clock).read(said({}))).toMatchObject([{ type: "usage" }])
})

test("codex usage is priced when a price is known", () => {
  const [usage] = codexDialect(clock, { fresh: 10, cached: 1, output: 100 }).read({ type: "turn.completed", usage: { input_tokens: 300_000, cached_input_tokens: 200_000, output_tokens: 10_000 } })
  expect(usage).toEqual({ type: "usage", fresh: 100_000, cached: 200_000, output: 10_000, cost: 2.2 })
})

test("codex features and built-in tools are switched off by what the version itself lists", () => {
  expect(defaultFeatures("shell_tool    stable    true\nold    removed    true\nnew thing    under development    false\nexotic    under development    true\n")).toEqual(["shell_tool", "exotic"])
  expect(JSON.parse(lockedCatalog('{"v":1,"models":[{"slug":"a","shell_type":"unified_exec","apply_patch_tool_type":"freeform","tool_mode":"code_mode_only"}]}'))).toMatchObject({ v: 1, models: [{ slug: "a", shell_type: "disabled", apply_patch_tool_type: null, tool_mode: null }] })
})

describe("the lock check", () => {
  const converse = (tools: unknown, path = "/v1/messages") => async (gateway: { url: string }) => {
    await (await fetch(gateway.url + path, { method: "POST", body: JSON.stringify(tools) })).text()
    return ""
  }
  const ours = { name: "mcp__daychain__probe" }

  test("passes only when the factory's tools are the only ones", async () => {
    const check = (body: unknown, path?: string) => lockFault({ clock: systemClock(), harmless: ["message_user/request_user_input"], converse: converse(body, path) })
    expect(await check({ tools: [ours] })).toBeNull()
    expect(await check({ tools: [ours, { name: "Bash" }] })).toContain("of its own: Bash")
    expect(await check({ tools: [] })).toContain("did not offer the factory's tools")
    // Tools can be sent inside a message and in groups, as newer codex models do.
    const grouped = (name: string) => ({ input: [{ type: "additional_tools", tools: [{ type: "namespace", name: "functions", tools: [{ type: "custom", name }] }, { type: "namespace", name: "mcp__daychain", tools: [{ name: "probe" }] }, { type: "namespace", name: "message_user", tools: [{ name: "request_user_input" }] }] }] })
    expect(await check(grouped("exec"), "/v1/responses")).toContain("of its own: exec")
    expect(await check({ tools: [{ type: "function", function: ours }] }, "/v1/chat/completions")).toBeNull()
    expect(await check({ tools: [{ type: "web_search" }, ours] })).toContain("web_search")
  })

  test("a program that never asks a model does not pass", async () => {
    expect(await lockFault({ clock: systemClock(), harmless: [], converse: async () => "It broke." })).toBe("It did not get as far as asking a model. It broke.")
  })

  test("names keep their group, so a harmless name elsewhere is not enough", () => {
    const names = new Set<string>()
    toolNames({ tools: [{ name: "a", tools: [{ name: "b", tools: [{ name: "c" }] }] }] }, "", names)
    expect([...names]).toEqual(["a/b/c"])
  })
})

test("a program gets only the environment it needs", () => {
  expect(minimalEnv({ HOME: "/h", PATH: "/bin", AWS_SECRET_ACCESS_KEY: "x", GITHUB_TOKEN: "y" })).toEqual({ HOME: "/h", PATH: "/bin" })
})

describe("what an engine that was killed left behind", () => {
  const spawn = (command: string[]) => Bun.spawn(command, { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true })
  const cases = [
    ["is ended and its folder removed", (pid: number) => ({ pid, started: processStart(pid) }), { pid: 999_999, started: "x" }, true],
    ["but not a process that only has the same number", (pid: number) => ({ pid, started: "Mon Jan 1 00:00:00 2024" }), { pid: 999_999, started: "x" }, false],
    ["and never the session of an engine that still runs", (pid: number) => ({ pid, started: processStart(pid) }), { pid: process.pid, started: processStart(process.pid) }, false],
  ] as const
  for (const [what, program, engine, ends] of cases) test(what, async () => {
    const scratch = mkdtempSync(join(tmpdir(), "daychain-left-")), dir = join(scratch, "claude-old"), left = spawn(["/bin/sleep", "20"])
    try {
      mkdirSync(dir)
      writeFileSync(join(dir, "session.json"), JSON.stringify({ engine, program: program(left.pid) }))
      mkdirSync(join(scratch, "claude-new"))
      // The program itself is not even installed: cleaning up comes first.
      await claudeProvider({ command: ["no-such-program"], env: { PATH: "/usr/bin" }, scratch, clock: systemClock() }).probe()
      if (ends) await left.exited
      expect(left.signalCode === "SIGKILL").toBe(ends)
      expect(existsSync(dir)).toBe(engine.pid === process.pid)
      expect(existsSync(join(scratch, "claude-new"))).toBe(true)
    } finally {
      left.kill()
      rmSync(scratch, { recursive: true })
    }
  }, 10_000)
})

test("a process that ended and was never collected counts as gone", async () => {
  const parent = Bun.spawn(["/bin/sh", "-c", "/bin/sh -c 'exit 0' & echo $!; exec /bin/sleep 20"], { stdout: "pipe" })
  const { value } = await parent.stdout.getReader().read(), pid = Number(new TextDecoder().decode(value))
  await Bun.sleep(100)
  // It still answers to its number.
  expect(() => process.kill(pid, 0)).not.toThrow()
  expect(processStart(pid)).toBe("gone")
  expect(processStart(parent.pid)).not.toBe("gone")
  parent.kill()
})

test("killing a program also ends what it started, even when it ignores a polite request", async () => {
  // A length of its own, so that a sleep of another run is not mistaken for this one.
  const nap = `sleep 6${Math.random().toFixed(9).slice(1)}`
  const child = startChild({ command: ["/bin/sh", "-c", `trap '' TERM; (trap '' TERM; exec ${nap}) & echo up; wait; ${nap}`], cwd: "/", env: {}, clock: systemClock() })
  const lines = child.lines[Symbol.asyncIterator]()
  expect((await lines.next()).value).toBe("up")
  const at = Date.now()
  await child.kill()
  expect(Date.now() - at).toBeLessThan(4000)
  await Bun.sleep(50)
  const left = Bun.spawnSync(["ps", "-axo", "args="]).stdout.toString().split("\n")
  expect(left.filter((line) => line.includes(nap))).toEqual([])
  expect((await lines.next()).done).toBe(true)
})
