import { afterEach, describe, expect, test } from "bun:test"
import { forTerminal } from "../../src/validate/terminal.ts"
import { openToolServer, type ToolServer } from "../../src/validate/tool-server.ts"
import { openClient } from "./support.ts"

const servers: ToolServer[] = []
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
})

function open(call: (name: string) => Promise<string> = async () => "done") {
  const calls: string[] = []
  const server = openToolServer({
    tools: [{ name: "look", description: "Looks.", schema: { type: "object" } }],
    async call(name) {
      calls.push(name)
      return { ok: true, text: await call(name) }
    },
  })
  servers.push(server)
  const ask = (method: string, headers: Record<string, string> = {}, body: unknown = { jsonrpc: "2.0", id: 1, method, params: { name: "look" } }) =>
    fetch(server.url, { method: "POST", headers: { authorization: `Bearer ${server.token}`, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) })
  return { server, calls, ask }
}

describe("the tools of a check", () => {
  test("are for whoever has the token and came first, and for nobody after that", async () => {
    const { server, calls, ask } = open()
    expect((await ask("tools/call")).status).toBe(403)
    expect((await ask("initialize", { authorization: "Bearer wrong" })).status).toBe(401)
    expect((await ask("initialize", { authorization: "" })).status).toBe(401)
    const { ask: known } = await openClient(server)
    expect((await known("tools/list")).tools).toEqual([{ name: "look", description: "Looks.", inputSchema: { type: "object" } }])
    // Somebody who found the token later can neither join nor pass for the first one.
    expect((await ask("initialize")).status).toBe(403)
    for (const method of ["tools/list", "tools/call"]) for (const headers of [{}, { "mcp-session-id": "guessed" }] as Record<string, string>[]) expect((await ask(method, headers)).status).toBe(403)
    expect(calls).toEqual([])
    await known("tools/call", { name: "look" })
    expect(calls).toEqual(["look"])
  })

  test("cannot be reached from a page in a browser, under another name or from another machine", async () => {
    const { server, ask } = open()
    expect((await ask("initialize", { origin: "http://127.0.0.1" })).status).toBe(403)
    expect((await ask("initialize", { host: "attacker.example" })).status).toBe(403)
    expect(new URL(server.url).hostname).toBe("127.0.0.1")
    expect(server.url).not.toContain(server.token)
    expect((await fetch(server.url, { headers: { authorization: `Bearer ${server.token}` } })).status).toBe(405)
  })

  test("take one call at a time, in the order they came", async () => {
    const order: string[] = []
    const { server } = open(async (name) => {
      order.push(`${name} starts`)
      await Bun.sleep(name === "first" ? 100 : 0)
      order.push(`${name} ends`)
      return name
    })
    const { use } = await openClient(server)
    const answers = await Promise.all([use("first"), use("second")])
    expect(answers.map(({ text }) => text)).toEqual(["first", "second"])
    expect(order).toEqual(["first starts", "first ends", "second starts", "second ends"])
  })

  test("do nothing any more once they are closed, also for a call that was waiting", async () => {
    let release = () => {}
    const { server, calls } = open((name) => (name === "slow" ? new Promise((resolve) => (release = () => resolve("late"))) : Promise.resolve("done")))
    const { use } = await openClient(server)
    const both = Promise.allSettled([use("slow"), use("waiting")])
    while (calls.length === 0) await Bun.sleep(5)
    await server.close()
    release()
    expect((await both).map(({ status }) => status)).toEqual(["rejected", "rejected"])
    expect(calls).toEqual(["slow"])
    expect(use("look")).rejects.toThrow()
  })

  test("survive what is not a request, and a tool that breaks", async () => {
    const { server, ask } = open(() => Promise.reject(new Error("/private/place")))
    const { use } = await openClient(server)
    expect((await ask("", {}, "{")).status).toBe(400)
    for (const body of ["null", "[]", "3"]) expect((await ask("", {}, body)).status).toBe(403)
    expect((await ask("", {}, "x".repeat(2 * 1024 ** 2))).status).toBe(413)
    const { ok, text } = await use("look")
    expect(ok).toBe(false)
    expect(text).not.toContain("/private/place")
  })
})

test("what is printed cannot control the terminal or pass for our own lines", () => {
  const hostile = "a\x1b]52;c;aGk=\x07\x1b[2J\r\nPASS  VAL-LIST-001\tall hold\x9b1m\u202eabc\rOver"
  const printed = forTerminal(hostile)
  expect(printed).not.toMatch(/[\0-\x08\x0b-\x1f\x7f-\x9f\u202e]/)
  expect(printed).toContain("\n  PASS  VAL-LIST-001\tall hold")
  expect(forTerminal("héllo → 日本")).toBe("héllo → 日本")
})
