// From "who asks?" to an answer with the real vault: a person signs in at a stand-in, in
// each of the three ways, and an agent uses the service without ever having the token.
// Needs the client package.

import { afterAll, expect, test } from "bun:test"
import { stage } from "../../../vault/test/stage"
import type { ConnectorEntry } from "../../contract"
import { openConnectors, signInFor, tryConnector, uses, usesOfTrial } from "../../src"
import { findSignIn } from "../../src/connect/signin"
import { around, clean, client as missing, context, grant, live, resolved } from "./help"
import { served, TOOLS, words } from "./servers"

const ends: (() => unknown)[] = []
afterAll(async () => { for (const end of ends.reverse()) await end(); clean() })
const url = "https://mcp.tool.example/mcp", person = "person:robin" as const
const entry: ConnectorEntry = { url, "x-daychain": { key: { secret: "TOOL", put: { header: "authorization", before: "Bearer " } }, tools: { find: "read", save: "ask" } } }

for (const way of ["browser", "paste", "code"] as const) test.skipIf(missing !== null)(`from "who asks?" to an answer, signed in by ${way}`, async () => {
  const server = served("new", { call: ({ name }) => words(`${name} done`) }), tokens = new Set<string>(), auth = "https://auth.tool.example", seen: string[] = []
  let n = 0, approved = false
  const s = await stage({
    "mcp.tool.example": async (got, request) => {
      if (got.path.startsWith("/.well-known/oauth-protected-resource")) return Response.json({ resource: url, authorization_servers: [auth], scopes_supported: ["read"] })
      if (got.path.startsWith("/.well-known")) return new Response("", { status: 404 })
      if (!tokens.has(got.headers["authorization"]?.replace("Bearer ", "") ?? "")) return new Response("who?", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="https://mcp.tool.example/.well-known/oauth-protected-resource/mcp"` } })
      return server.serve(new Request(url, { method: got.method, headers: request.headers, ...(got.method === "POST" ? { body: got.body } : {}) }))
    },
    "auth.tool.example": got => {
      seen.push(`${got.method} ${got.path.split("?")[0]}`)
      if (got.path.startsWith("/.well-known/oauth-authorization-server")) return Response.json({ issuer: auth, authorization_endpoint: `${auth}/authorize`, token_endpoint: `${auth}/token`, registration_endpoint: `${auth}/register`, device_authorization_endpoint: `${auth}/device`, code_challenge_methods_supported: ["S256"], response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code"], token_endpoint_auth_methods_supported: ["none"], authorization_response_iss_parameter_supported: true })
      if (got.path === "/register") return Response.json({ client_id: "client-1", ...JSON.parse(got.body) }, { status: 201 })
      if (got.path === "/device") return Response.json({ device_code: "dev-1", user_code: "ABCD-EFGH", verification_uri: `${auth}/enter`, expires_in: 600, interval: 1 })
      if (got.path === "/token") { if (way === "code" && !approved) { approved = true; return Response.json({ error: "authorization_pending" }, { status: 400 }) } const token = `made-up-token-${++n}`; tokens.add(token); return Response.json({ access_token: token, token_type: "Bearer", expires_in: 3600, refresh_token: `made-up-refresh-${n}`, scope: "read" }) }
      return new Response("", { status: 404 })
    },
  })
  ends.push(() => s.end())
  const { vault } = s, home = { kind: "factory" as const, factory: "F1" }, given = around([], vault.door)
  // 1. Tried with a key that is not there: the vault says so, and nothing is sent with it.
  vault.allow("F1", usesOfTrial({ name: "tool", entry }))
  const ways = { find: async () => ["93.184.216.34"], fetch: (to: URL, init: any) => s.net.outside.fetch(to.href, { ...init, tls: { ...init.tls, rejectUnauthorized: true } }) }
  const found = await findSignIn(url, null, ways)
  expect(found).toEqual({ at: "auth.tool.example", ways: ["browser", "paste", "code"], clients: ["registered", "own"], scopes: ["read"] })
  // 2. Signing in: what I fill in is what the vault takes.
  const start = signInFor({ name: "tool", entry }, { ok: false, says: [], version: null, speaks: null, tools: [], signIn: found }, { way, by: person, owner: home })
  if (!start.ok) throw new Error(start.problems[0]!.what)
  let going = await vault.signIn.begin(start.value)
  expect(going.host).toBe("auth.tool.example")
  if (way === "code") expect(going.code).toBe("ABCD-EFGH")
  else {
    const at = new URL(going.open), back = new URL(at.searchParams.get("redirect_uri")!)
    expect(at.searchParams.get("resource")).toBe(url)
    back.searchParams.set("code", "c-1"); back.searchParams.set("state", at.searchParams.get("state")!); back.searchParams.set("iss", auth)
    if (way === "paste") going = await vault.signIn.finish(going.id, back.href)
    else await fetch(back.href.replace("localhost", "127.0.0.1"))
  }
  for (let i = 0; i < 100 && vault.signIn.look(going.id)!.state === "waiting"; i++) { s.clock.at += 1_000; await Bun.sleep(100) }
  expect(vault.signIn.look(going.id)).toMatchObject({ state: "done" })
  // 3. Trying it, approving it, using it.
  const tried = await tryConnector({ name: "tool", entry }, given)
  expect(tried).toMatchObject({ ok: true, says: ["tool answered. It offers 3 things."] })
  const connector = resolved("tool", entry, tried.tools)
  vault.allow("F1", uses({ connectors: [connector], providers: {}, projects: [] } as never))
  const at = around([connector], vault.door, { hide: text => vault.hide(text) }), connectors = await openConnectors(at)
  ends.push(() => connectors.close())
  const mine = grant(1), tools = await connectors.tools(mine)
  expect(tools.map(tool => tool.name)).toEqual(["tool.find", "tool.save"])
  expect((await tools[0]!.run(context(mine), { words: "a" })).text).toContain("find done")
  await tools[1]!.run(context(mine), { body: "x" })
  expect(await connectors.settle("O1", "yes", person)).toMatchObject({ state: "done" })
  const { uses: lines } = vault.record({ secret: "TOOL", limit: 100 })
  expect(lines.some(line => line.attempt === 1 && line.role === "coder" && line.task === "T1" && line.result === 200)).toBe(true)
  // 4. The vault no longer allows it: said in its own words, and nothing is sent.
  vault.allow("F1", [])
  const before = server.requests.length, refused = await tools[0]!.run(context(mine), { words: "a" })
  expect(refused).toMatchObject({ ok: false, text: expect.stringContaining("The owner has not agreed to that.") })
  expect(server.requests.length).toBe(before)
}, 40_000)

test.skipIf(missing !== null)("a key that the service does not take", async () => {
  const s = await stage({ "mcp.tool.example": () => new Response("no", { status: 401 }) })
  ends.push(() => s.end())
  await s.vault.add({ name: "TOOL", kind: "key", owner: { kind: "factory", factory: "F1" }, purpose: "x", place: { in: "file" }, hosts: ["mcp.tool.example"], factories: null, endsAt: null }, "made-up-key-123", person)
  const connector = resolved("tool", entry, live(...TOOLS))
  s.vault.allow("F1", uses({ connectors: [connector], providers: {}, projects: [] } as never))
  const connectors = await openConnectors(around([connector], s.vault.door))
  ends.push(() => connectors.close())
  expect(await connectors.tools(grant(1))).toEqual([])
  expect(connectors.state()[0]).toMatchObject({ state: "sign_in_again" })
})
