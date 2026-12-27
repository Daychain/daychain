// The door for agents at the real service: real people, a real record, and a real engine whose models are scripted. What the other tests of the
// door show with a stand-in has to be so here too.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { ERAS, httpWire, McpClient, type Era } from "./mcp-client"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let stand: Inner
beforeAll(async () => { stand = await startStand({ engine: true, addresses: [] }) }, 30_000)
afterAll(async () => { await stand?.stop() }, 30_000)

const enter = async (era: Era, may: string[] = ["look", "work", "run"]): Promise<McpClient> => { const { token } = await stand.program({ may: may as never }); return await new McpClient(httpWire(request => fetch(request), `${stand.url}/mcp`, { authorization: `Bearer ${token}` }), era).connect() }

test("nobody gets in without a sign-in, and is told where it is made", async () => {
  const answer = await fetch(`${stand.url}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" })
  expect(answer.status).toBe(401)
  const at = /resource_metadata="([^"]+)"/.exec(answer.headers.get("www-authenticate") ?? "")![1]!, about = await (await fetch(at)).json() as { authorization_servers: string[] }
  expect((await (await fetch(`${about.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json() as { code_challenge_methods_supported: string[] }).code_challenge_methods_supported).toEqual(["S256"])
})

for (const era of ERAS) test(`the tools answer from the real record, in ${era}`, async () => {
  const client = await enter(era), of = async (name: string, args: object): Promise<string> => { const { text, isError } = await client.tool(name, args as never); expect([name, args, isError, isError ? text : ""]).toEqual([name, args, false, ""]); expect(text.length).toBeLessThan(6_000); return text }
  expect((await client.request("tools/list") as { tools: unknown[] }).tools.length).toBe(11)
  const status = await of("status", {}), question = /demo:q:[\w:-]+/.exec(status)![0]
  // What the factory's own agents wrote never stands there as if we had said it.
  expect(await of("show", { what: "question", id: question, project: DEMO })).toContain("from outside")
  const mark = /ev_\w+/.exec(status)![0]
  await of("status", { since: mark }); await of("messages", { project: DEMO }); await of("find", { words: "merge a change" })
  expect(await of("read", { steps: [{ as: "tasks", call: "tasks.list", input: { project: DEMO, limit: 3 }, hide: true }, { as: "one", each: "tasks.items", call: "tasks.get", input: { project: DEMO, task: { $: "each.id" } }, keep: ["id", "status"] }] })).toContain("one = ")
  await client.close()
})

test("a goal from its first sentence to the end", async () => {
  const client = await enter("2026-07-28"), started = await client.tool("start_goal", { project: GREETER, title: "Greets in Dutch", budgetUsd: 5 }), goal = /goal (G\d+)/.exec(started.text)![1]!
  let text = ""
  for (let i = 0; i < 6 && !/It is so/.test(text); i++) ({ text } = await client.tool("wait", { for: goal, project: GREETER, until: "done", seconds: 10 }))
  expect(text).toContain("It is so: done.")
  await client.close()
}, 60_000)

test("what only a person may decide waits for their yes, and the program hears of it", async () => {
  const client = await enter("2025-11-25"), question = /demo:q:[\w:-]+/.exec((await client.tool("status")).text)![0], shown = (await client.tool("show", { what: "question", id: question, project: DEMO })).text
  const seen = /\b[\w-]{43}\b/.exec(shown)![0], given = await client.tool("answer", { project: DEMO, question, seen, text: "Leave it as it is." }), code = /daychain confirm ([A-Z0-9]{4})/.exec(given.text)![1]!
  expect(given.text).toContain("Nothing was done yet"); expect(given.text).toContain("You cannot")
  const waits = client.tool("wait", { for: code, seconds: 20 })
  await stand.settle(code)
  const { text } = await waits
  expect(text).toContain("It is so: done."); expect(text).toContain("Leave it as it is."); expect(text.length).toBeLessThan(500)
}, 40_000)

test("a program that may only look changes nothing, and one that was stopped is out at once", async () => {
  const looks = await enter("2025-11-25", ["look"]), no = await looks.tool("start_goal", { project: GREETER, title: "Something else", budgetUsd: 1 })
  expect(no.isError || /person/.test(no.text)).toBe(true); expect(no.text).not.toMatch(/goal G\d+ draft/)
  const programs = await stand.as("owner").call("programs.list", {}) as { items: { id: string; state: string }[] }
  for (const it of programs.items.filter(one => one.state === "on")) await stand.as("owner").call("programs.stop", { program: it.id }, { key: crypto.randomUUID() })
  await expect(looks.tool("status")).rejects.toMatchObject({ status: 401 })
})
