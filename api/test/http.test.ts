// The calls over HTTP, as the app, a script and a page of somebody else send them.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { HEADERS, LIMITS, type SignIn } from "../contract"
import { all, isBuilt, operation, type Name } from "../operations"
import { routeOf } from "../src/http"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, anna: SignIn, goal = ""
beforeAll(async () => {
  s = await startStand({ engine: true, addresses: ["https://factory.example.com"] })
  anna = await s.person("owner")
  goal = (await s.as("owner").call("goals.create", { project: GREETER, title: "Greet people", budgetUsd: 20 })).id
}, 60_000)
afterAll(() => s.stop())

/** The address of an operation, with what belongs in it. */
const pathOf = (name: Name, input: Record<string, string>, query = ""): string => { const rest = { ...input }, path = operation(name).http!.path.replace(/\{(\w+)\}/g, (_, field: string) => { const value = rest[field]!; delete rest[field]; return encodeURIComponent(value) }), more = [new URLSearchParams(rest).toString(), query].filter(Boolean).join("&"); return `${path.slice(1)}${more ? `?${more}` : ""}` }
const TASKS = pathOf("tasks.list", { project: DEMO })

describe("addresses", () => {
  test("every operation has its own, and what stands there by name comes before what takes anything", () => {
    for (const [name, it] of all) if (it.http) {
      const path = it.http.path.replace(/\{[^}]+\}/g, "a%2Fb"), found = routeOf(it.http.method, path)
      expect([name, found?.name]).toEqual([name, name])
      for (const value of Object.values(found!.params)) expect(value).toBe("a/b")
    }
    expect(routeOf("GET", "/nothing/here")).toBeNull()
    expect(routeOf("DELETE", "/projects")).toBeNull()
  })
  test("another method and another path say what would be right", async () => {
    const wrong = await s.bare("POST", "projects/demo", { as: anna, body: {} })
    expect([wrong.status, (await wrong.json() as any).detail]).toEqual([404, "This address is for GET, and you sent POST."])
    expect(await (await s.bare("GET", "nothing", { as: anna })).json()).toMatchObject({ code: "not-found", status: 404 })
  })
  test("what is not ours is left to the rest of the service", async () => {
    for (const path of ["/", "/api/state", "/api/v10/projects", "/mcpx", "/oauthx"]) expect(await (await s.bare("GET", path)).text()).toBe("Not one of ours.")
  })
})

describe("who is at the line", () => {
  test("without a sign-in, with a wrong one, and with one that ended", async () => {
    for (const headers of [{}, { authorization: "Bearer nonsense" }, { authorization: `Bearer dcp_${"a".repeat(43)}` }, { authorization: "Basic abc" }] as Record<string, string>[]) {
      const answer = await s.bare("GET", "projects", { headers })
      expect(answer.status).toBe(401)
      expect(answer.headers.get("content-type")).toBe("application/problem+json")
      expect(answer.headers.get("www-authenticate")).toContain("Bearer")
      expect(await answer.json()).toMatchObject({ code: "signed-out", request: answer.headers.get(HEADERS.request) })
    }
    const signIn = await s.program(), { program } = await s.as(signIn).call("me.get", {})
    await s.as("owner").call("programs.stop", { program: program!.id })
    expect((await s.bare("GET", "projects", { as: signIn })).status).toBe(401)
  })
  test("whether the factory is there can be asked by everybody", async () => expect(await (await s.bare("GET", "health")).json()).toMatchObject({ ok: true }))
  test("a page of somebody else gets nothing, also with a sign-in, and our own page does", async () => {
    for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { origin: "null" }] as Record<string, string>[]) expect((await s.bare("GET", "projects", { as: anna, headers })).status).toBe(403)
    for (const headers of [{ origin: s.url }, { origin: "https://factory.example.com" }, { origin: s.url, "sec-fetch-site": "same-origin" }] as Record<string, string>[]) expect((await s.bare("GET", "projects", { as: anna, headers })).status).toBe(200)
  })
  test("what only this computer may do is not done for a page", async () => {
    const body = { kind: "script", says: "a page", check: "B".repeat(43) }
    expect(await (await s.bare("POST", "programs/request", { body, headers: { origin: s.url } })).json()).toMatchObject({ code: "only-here" })
    expect((await s.bare("POST", "programs/request", { body })).status).toBe(200)
  })
  test("the sign-in of a program opens nothing of the rest of the service", async () => {
    const signIn = await s.program()
    expect(s.people.byToken(signIn.token)).toBeNull()
  })
})

describe("what comes in", () => {
  test("text in the address becomes what the schema wants", async () => {
    const answer = await s.bare("GET", `${TASKS}?limit=3&waiting=false&status=todo&status=done`, { as: anna }), page = await answer.json() as any
    expect(answer.status).toBe(200)
    expect(page.items).toHaveLength(3)
    for (const item of page.items) expect(["todo", "done"]).toContain(item.status)
    expect(await (await s.bare("GET", `${TASKS}?limit=many`, { as: anna })).json()).toMatchObject({ code: "wrong", at: "limit" })
    expect(await (await s.bare("GET", `${TASKS}?nonsense=1`, { as: anna })).json()).toMatchObject({ code: "wrong", at: "nonsense" })
  })
  test("a body has to be JSON, and an object, and not too long", async () => {
    const send = (body: string, headers: Record<string, string> = {}): Promise<Response> => s.bare("POST", "work/pause", { as: anna, body, headers })
    expect((await send("a=1", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(400)
    expect((await send("{")).status).toBe(400)
    expect((await send("[1]")).status).toBe(400)
    expect((await send(JSON.stringify({ note: "x".repeat(LIMITS.bodyBytes) }))).status).toBe(413)
    // The same without saying how long it is.
    const stream = new ReadableStream({ start(to) { for (let i = 0; i < 20; i++) to.enqueue(new TextEncoder().encode("x".repeat(100_000))); to.close() } })
    expect((await fetch(`${s.url}/api/v1/work/pause`, { method: "POST", headers: { authorization: `Bearer ${anna.token}`, "content-type": "application/json", [HEADERS.key]: crypto.randomUUID() }, body: stream })).status).toBe(413)
  })
  test("the address and the input cannot say two things", async () => {
    expect(await (await s.bare("POST", pathOf("goals.cancel", { project: GREETER, goal }), { as: anna, body: { goal: "G99" } })).json()).toMatchObject({ code: "wrong", at: "goal" })
  })
})

describe("what goes out", () => {
  test("a version that can be sent back, and nothing new when nothing changed", async () => {
    const path = pathOf("tasks.get", { project: DEMO, task: "T0-01.1" }), first = await s.bare("GET", path, { as: anna }), etag = first.headers.get("etag")!, { task } = await first.json() as any
    expect(etag.startsWith(`"${task.version}.`)).toBe(true)
    const again = await s.bare("GET", path, { as: anna, headers: { "if-none-match": etag } })
    expect([again.status, await again.text()]).toEqual([304, ""])
    expect((await s.bare("GET", path, { as: anna, headers: { "if-none-match": '"other"' } })).status).toBe(200)
    expect((await s.bare("GET", `${path}?fields=task.id`, { as: anna, headers: { "if-none-match": etag } })).status).toBe(200)
  })
  test("the version that somebody saw protects against overwriting, however it is written", async () => {
    const { caller } = await s.programOf("owner"), id = caller.program.id, seen = await s.bare("GET", `programs/${id}`, { as: anna }), etag = seen.headers.get("etag")!, less = { ...caller.program.grant, limits: { ...caller.program.grant.limits, callsPerMinute: 60 } }
    const change = (tag: string, grant: object): Promise<Response> => s.bare("POST", `programs/${id}/change`, { as: anna, body: { grant }, headers: { "if-match": tag } })
    expect((await change(etag, less)).status).toBe(200)
    expect(await (await change(etag, { ...less, limits: { ...less.limits, callsPerMinute: 30 } })).json()).toMatchObject({ code: "changed" })
  })
  test("fewer fields, in lists too", async () => {
    const page = await (await s.bare("GET", `${TASKS}?limit=2&fields=items.*.id,next`, { as: anna })).json() as any
    expect(page.items).toEqual([{ id: page.items[0].id }, { id: page.items[1].id }])
    expect(page.next).not.toBeNull()
  })
  test("trying says what would happen, and changes nothing", async () => {
    const before = s.world!.engine.read.goals().length, answer = await s.bare("POST", pathOf("goals.create", { project: GREETER }), { as: anna, body: { title: "Only a try", budgetUsd: 3 }, headers: { [HEADERS.try]: "1" } })
    expect(answer.status).toBe(200)
    expect(await answer.json()).toMatchObject({ possible: true, asks: false, would: [expect.stringContaining("Only a try")], costs: expect.stringContaining("$3") })
    expect(s.world!.engine.read.goals()).toHaveLength(before)
  })
  test("a request for a yes is a 202 with where to go", async () => {
    const signIn = await s.program({ may: ["run"], role: "owner" }), answer = await s.bare("POST", pathOf("limits.set", { project: GREETER }), { as: signIn, body: { dayUsd: 70 } }), ask = await answer.json() as any
    expect([answer.status, ask.state]).toEqual([202, "open"])
    expect(ask.ways).toContain(`https://factory.example.com/confirm/${ask.code}`)
  })
  test("a file comes with its digest, and nothing in it can run", async () => {
    await s.world!.ended(goal)
    const proof = (await s.as("owner").call("proof.list", { project: GREETER, goal })).items[0]!, answer = await s.as("owner").any("proof.get", { project: GREETER, run: proof.run, proof: proof.id })
    if (answer.got !== "file") throw new Error(JSON.stringify(answer))
    const bytes = new Uint8Array(await new Response(answer.body).arrayBuffer())
    expect(new Bun.CryptoHasher("sha256").update(bytes).digest("hex")).toBe(answer.sha256)
    expect(answer.bytes).toBe(bytes.length)
    const bare = await s.bare("GET", pathOf("proof.get", { project: GREETER, run: proof.run, proof: proof.id }), { as: anna })
    expect(bare.headers.get("content-security-policy")).toContain("sandbox")
    expect(bare.headers.get("content-disposition")).toBe("attachment")
    expect(bare.headers.get("x-content-type-options")).toBe("nosniff")
    await bare.body?.cancel()
  }, 30_000)
  test("one that is not built is a 501 with what it waits for", async () => {
    const [name, it] = all.find(([name, it]) => it.at === "service" && !isBuilt(it) && it.http?.method === "GET" && !it.http.path.replace("{project}", "").includes("{") && !Object.keys(it.in.properties ?? {}).some(field => field !== "project" && it.in.required?.includes(field)) && !Object.hasOwn(s.people.handlers, name))!
    const answer = await s.bare("GET", it.http!.path.slice(1).replace("{project}", DEMO), { as: anna })
    expect([name, answer.status, (await answer.json() as any).code]).toEqual([name, 501, "not-built"])
  })
})

test("a file goes up as it is, and is there only for whoever sent it", async () => {
  const bytes = new Uint8Array(300_000).map((_, i) => (i * 7) % 251), file = await s.as("owner").send({ name: "shop.tar.gz", for: "project" }, new Blob([bytes]))
  expect(file.bytes).toBe(bytes.length)
  expect(file.sha256).toBe(new Bun.CryptoHasher("sha256").update(bytes).digest("hex"))
  const path = s.api.sent(file.file, s.caller("owner"))!
  expect(new Uint8Array(await Bun.file(path).arrayBuffer())).toEqual(bytes)
  expect(s.api.sent(file.file, s.caller("member"))).toBeNull()
})
test("a fault inside says a number and not what broke", async () => {
  const { sql } = s.store, before = s.log.length
  sql.run("ALTER TABLE task RENAME TO task_away")
  try {
    const answer = await s.bare("GET", TASKS, { as: anna }), body = await answer.json() as any
    expect([answer.status, body.code]).toEqual([500, "broken"])
    expect(JSON.stringify(body)).not.toContain("task_away")
    expect(JSON.stringify(body)).not.toMatch(/no such|SQL|\/Volumes/)
    expect(s.log.slice(before).join("\n")).toContain(body.request)
  } finally { sql.run("ALTER TABLE task_away RENAME TO task") }
})
