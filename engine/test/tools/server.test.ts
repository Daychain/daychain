import { afterEach, describe, expect, test } from "bun:test"
import { createToolServer, type FactoryTool } from "../../src/tools/server.ts"
import { s } from "../../src/tools/schema.ts"
import { allCore, client, coder, factory, folderComputer, handClock } from "./support.ts"

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})
function hub(options: Parameters<typeof factory>[0] = {}) {
  const made = factory(options)
  cleanups.push(() => made.server.stop())
  return made
}
/** A tool that finishes when the test says so. */
function slowTool(name: string, effect: "read" | "write") {
  const waiting: (() => void)[] = []
  const tool: FactoryTool = { name, hint: "Slow.", schema: s.object({}), effect, run: () => new Promise((resolve) => waiting.push(() => resolve({ ok: true, text: `${name} done`, more: null }))) }
  return { tool, waiting }
}
const until = async (holds: () => boolean) => {
  for (let i = 0; i < 400 && !holds(); i++) await Bun.sleep(5)
  expect(holds()).toBe(true)
}

describe("who may come in", () => {
  test("the token is the only identity, and it dies with the session", async () => {
    const { server, ledger, calls } = hub()
    ledger.open(1)
    ledger.open(2)
    const one = server.open(coder(), null)
    const two = server.open(coder({ attempt: 2, task: "T2" }), null)
    expect(one.token).not.toBe(two.token)
    expect(Buffer.from(one.token, "base64url")).toHaveLength(32)
    expect((await client(one).call("task_get")).text).toBe("Task T1")
    expect((await client(two).call("task_get")).text).toBe("Task T2")
    expect(calls.map((entry) => entry.attempt)).toEqual([1, 2])
    one.close()
    expect((await client(one).raw({ jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(401)
    expect((await client(two).list()).length).toBeGreaterThan(0)
  })

  test("wrong, missing and near-miss tokens are refused", async () => {
    const { server, ledger } = hub()
    ledger.open(1)
    const session = server.open(coder(), null)
    const flipped = (session.token[0] === "A" ? "B" : "A") + session.token.slice(1)
    for (const token of ["", "x", flipped, `${session.token}x`, session.token.slice(0, -1)]) expect((await client({ ...session, token }).raw({ jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401)
    expect((await fetch(session.url, { method: "POST", body: "{}" })).status).toBe(401)
  })

  test("another host name, a browser, another path and other methods are refused", async () => {
    const { server, ledger } = hub()
    ledger.open(1)
    const { raw } = client(server.open(coder(), null))
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" }
    expect((await raw(ping)).status).toBe(200)
    expect((await raw(ping, { host: "evil.example" })).status).toBe(403)
    expect((await raw(ping, { origin: "http://127.0.0.1" })).status).toBe(403)
    expect((await raw(null, {}, "GET")).status).toBe(405)
    expect((await raw(null, {}, "DELETE")).status).toBe(405)
    expect((await fetch(new URL("/other", server.url), { method: "POST" })).status).toBe(404)
  })

  test("one attempt has one session, and later changes to its grant change nothing", async () => {
    const { server, ledger } = hub()
    ledger.open(1)
    const grant = coder({ tools: ["task_get"] })
    const { call } = client(server.open(grant, null))
    expect(() => server.open(grant, null)).toThrow("already has an open tool session")
    grant.tools.push("run")
    expect((await call("run", { check: "test" })).text).toBe("unknown tool: run")
  })
})

describe("the protocol", () => {
  test("answers what the installed clients send", async () => {
    const { server, ledger } = hub()
    ledger.open(1)
    const { rpc, raw } = client(server.open(coder(), null))
    for (const asked of ["2025-11-25", "2025-06-18"]) expect((await rpc("initialize", { protocolVersion: asked, capabilities: {}, clientInfo: {} })).result.protocolVersion).toBe(asked)
    expect((await rpc("initialize", { protocolVersion: "2099-01-01" })).result.protocolVersion).toBe("2025-11-25")
    // Claude Code asks this first and falls back to initialize on an error.
    expect((await rpc("server/discover")).error?.code).toBe(-32601)
    expect((await raw({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202)
    const tools = (await rpc("tools/list")).result.tools
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual(allCore)
    for (const tool of tools) expect(tool).toMatchObject({ description: expect.any(String), inputSchema: { type: "object" } })
  })

  test("the declared list is the same bytes for every session of a role", async () => {
    const { server, ledger } = hub()
    ledger.open(1)
    ledger.open(2)
    const lists = await Promise.all([coder(), coder({ attempt: 2, task: "T9", write: ["lib/**"], actor: "agent:coder-2" })].map(async (grant) => JSON.stringify((await client(server.open(grant, null)).rpc("tools/list")).result)))
    expect(lists[0]).toBe(lists[1]!)
  })

  test("broken requests get an error and are not run", async () => {
    const { server, ledger, calls } = hub()
    ledger.open(1)
    const { raw, call } = client(server.open(coder(), null))
    expect((await raw("{not json")).status).toBe(400)
    expect((await raw([{ jsonrpc: "2.0", id: 1, method: "ping" }])).status).toBe(400)
    expect((await raw("null")).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect((await call("read", "text")).text).toBe("The arguments must be an object.")
    expect((await call("read", { path: 5 })).text).toBe('"path" must be text.')
    expect((await call("read", { path: "a", extra: 1 })).text).toContain('"extra" is not known here')
    expect((await call("__proto__")).text).toBe("unknown tool: __proto__")
  })
})

describe("limits", () => {
  test("a request that is too large is refused, also without a stated length", async () => {
    const { server, ledger, calls } = hub({ limits: { requestBytes: 1000 } })
    ledger.open(1)
    const session = server.open(coder(), null)
    const big = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "write", arguments: { path: "src/a", content: "x".repeat(5000) } } })
    expect((await client(session).raw(big)).status).toBe(413)
    const chunked = new ReadableStream({
      start(controller) {
        for (const part of big.match(/.{1,500}/g)!) controller.enqueue(new TextEncoder().encode(part))
        controller.close()
      },
    })
    const status = await fetch(session.url, { method: "POST", headers: { authorization: `Bearer ${session.token}` }, body: chunked }).then(
      (response) => response.status,
      () => 413,
    )
    expect(status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  test("a result is cut to size and says so", async () => {
    const wordy: FactoryTool = { name: "wordy", hint: "Long.", schema: s.object({}), effect: "read", run: async () => ({ ok: true, text: "é".repeat(5000), more: null }) }
    const { server, ledger, calls } = hub({ extra: [wordy], limits: { resultBytes: 1001 } })
    ledger.open(1)
    const { call } = client(server.open(coder({ tools: ["wordy"] }), null))
    const { text } = await call("wordy")
    expect(text).toBe(`${"é".repeat(500)}\n\n[More: the result was cut; ask for a smaller part]`)
    expect(calls[0]!.bytes).toBe(1000)
  })

  test("calls per minute are limited per session and recover", async () => {
    const time = handClock()
    const { server, ledger, calls } = hub({ clock: time.clock, limits: { callsPerMinute: 3 } })
    ledger.open(1)
    ledger.open(2)
    const { call } = client(server.open(coder(), null))
    for (let i = 0; i < 3; i++) expect((await call("task_get")).ok).toBe(true)
    expect((await call("task_get")).text).toContain("Too many calls")
    expect(calls.at(-1)).toMatchObject({ denied: true })
    expect((await client(server.open(coder({ attempt: 2 }), null)).call("task_get")).ok).toBe(true)
    await time.advance(61_000)
    expect((await call("task_get")).ok).toBe(true)
  })

  test("reading runs side by side up to a limit, changing one at a time, and the line is bounded", async () => {
    const look = slowTool("look", "read")
    const change = slowTool("change", "write")
    const { server, ledger } = hub({ extra: [look.tool, change.tool], limits: { atOnce: 2, waiting: 1 } })
    ledger.open(1)
    const { call } = client(server.open(coder({ tools: ["look", "change"] }), null))
    const looks = [call("look"), call("look")]
    await until(() => look.waiting.length === 2)
    const third = call("look")
    await Bun.sleep(30)
    expect(look.waiting).toHaveLength(2)
    expect((await call("look")).text).toContain("Too many calls at once")
    const changes = [call("change"), call("change")]
    await until(() => change.waiting.length === 1)
    await Bun.sleep(30)
    expect(change.waiting).toHaveLength(1)
    change.waiting[0]!()
    await until(() => change.waiting.length === 2)
    change.waiting[1]!()
    look.waiting[0]!()
    await until(() => look.waiting.length === 3)
    look.waiting[1]!()
    look.waiting[2]!()
    for (const done of await Promise.all([...looks, third, ...changes])) expect(done.ok).toBe(true)
  })

  test("a call that waits does not run after the session closed", async () => {
    const change = slowTool("change", "write")
    const { server, ledger, calls } = hub({ extra: [change.tool] })
    ledger.open(1)
    const session = server.open(coder({ tools: ["change"] }), null)
    const { call } = client(session)
    const both = [call("change"), call("change")]
    await until(() => change.waiting.length === 1)
    await Bun.sleep(30)
    session.close()
    change.waiting[0]!()
    const answers = await Promise.all(both)
    expect(answers.map((answer) => answer.ok).sort()).toEqual([false, true])
    expect(change.waiting).toHaveLength(1)
    expect(calls.filter((entry) => entry.denied)).toHaveLength(1)
  })

  test("a slow call is kept alive as a stream, and given up on in the end", async () => {
    const time = handClock()
    const slow = slowTool("slow", "read")
    const { server, ledger, calls } = hub({ clock: time.clock, extra: [slow.tool], limits: { quietMs: 5000, callMs: 60_000 } })
    ledger.open(1)
    const { raw, call } = client(server.open(coder({ tools: ["slow"] }), null))
    const request = raw({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "slow" } })
    await until(() => slow.waiting.length === 1)
    await time.advance(5000)
    const response = await request
    expect(response.headers.get("content-type")).toBe("text/event-stream")
    await time.advance(5000)
    slow.waiting[0]!()
    const text = await response.text()
    expect(text.match(/: still working/g)).toHaveLength(2)
    expect(JSON.parse(text.split("data: ")[1]!)).toMatchObject({ id: 7, result: { isError: false, content: [{ text: "slow done" }] } })
    expect(calls[0]).toMatchObject({ ok: true, ms: 10_000 })

    const hopeless = call("slow")
    await until(() => slow.waiting.length === 2)
    for (let i = 0; i < 12; i++) await time.advance(5000)
    expect((await hopeless).text).toContain("took too long")
    expect(time.waiting()).toBe(0)
  })
})

describe("the record", () => {
  test("every call and every refusal is recorded once, without file contents", async () => {
    const box = folderComputer({ "src/a.ts": "x" }, { "npm test": { stdout: "ok" } })
    await box.ready
    cleanups.push(() => box.computer.destroy())
    const { server, ledger, calls } = hub()
    ledger.open(1)
    const { call } = client(server.open(coder(), box.computer))
    await call("write", { path: "src/a.ts", content: "TOP-SECRET" })
    await call("run", { check: "test" })
    await call("write", { path: "README.md", content: "TOP-SECRET" })
    await call("launch_missiles")
    expect(calls.map(({ tool, ok, denied }) => [tool, ok, denied])).toEqual([["write", true, false], ["run", true, false], ["write", false, true], ["launch_missiles", false, true]])
    expect(calls.map((entry) => entry.note)).toEqual(["path=src/a.ts", "check=test", "README.md is not one of the files this task may change. Allowed: src/**.", "unknown tool: launch_missiles"])
    expect(JSON.stringify(calls)).not.toContain("TOP-SECRET")
  })
})

test("a tool with a rule that would not be checked cannot be registered", () => {
  const { clock } = handClock()
  const odd: FactoryTool = { name: "odd", hint: "", schema: { type: "object", properties: { a: { type: "string", pattern: "^a" } } }, effect: "read", run: async () => ({ ok: true, text: "", more: null }) }
  const make = (core: FactoryTool[]) => () => createToolServer({ core, deferred: [], record: () => {}, over: () => false, clock })
  expect(make([odd])).toThrow('"pattern", which is not checked')
  expect(make([{ ...odd, name: "tool_call", schema: s.object({}) }])).toThrow("Two factory tools")
})
