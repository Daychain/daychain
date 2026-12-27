import { afterEach, beforeAll, expect, test } from "bun:test"
import type { Part } from "../contract"
import { makeOauth } from "../src/oauth"
import { backFits, wrongBack } from "../src/oauth/clients"
import { flowsOf } from "../src/oauth/flows"
import type { Reach } from "../src/webhooks"
import { gate, type Gate } from "./gate"
import { NOW } from "./garden"
import { PEER } from "./inside"

const HOME = "https://factory.example.com", DOC = "https://claude.ai/oauth/claude-code-client-metadata", BACK = "http://localhost:51234/callback"
const sha = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("base64url"), VERIFIER = "v".repeat(64)
const document = { client_id: DOC, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }

let workflowKey: CryptoKeyPair, jwk: Record<string, unknown>
beforeAll(async () => {
  workflowKey = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as CryptoKeyPair
  jwk = { ...(await crypto.subtle.exportKey("jwk", workflowKey.publicKey)) as Record<string, unknown>, kid: "k1", use: "sig" }
})
const gates: Gate[] = []
afterEach(() => { for (const it of gates.splice(0)) it.end() })

function start(docs: Record<string, unknown> = { [DOC]: document }, addresses?: string[]): { inside: Gate; part: Part; asked: string[]; get(path: string, headers?: Record<string, string>): Promise<Response>; post(path: string, body: Record<string, string> | string, headers?: Record<string, string>): Promise<Response> } {
  const inside = gate(addresses), asked: string[] = []
  gates.push(inside)
  const reach: Reach = async url => { asked.push(url); const it = url.endsWith("/jwks") ? { keys: [jwk] } : docs[url]; return { status: it ? 200 : 404, headers: new Headers(), body: typeof it === "string" ? it : JSON.stringify(it ?? {}) } }
  const part = makeOauth(inside, { reach }), home = addresses?.[0] ?? HOME
  return {
    inside, part, asked,
    get: async (path, headers = {}) => (await part.fetch(new Request(home + path, { headers }), PEER))!,
    post: async (path, body, headers = {}) => (await part.fetch(new Request(home + path, { method: "POST", headers: typeof body === "string" ? { "content-type": "application/json", ...headers } : { "content-type": "application/x-www-form-urlencoded", ...headers }, body: typeof body === "string" ? body : new URLSearchParams(body).toString() }), PEER))!,
  }
}
const asks = (more: Record<string, string | null> = {}): string => `/oauth/authorize?${new URLSearchParams(Object.entries({ response_type: "code", client_id: DOC, redirect_uri: BACK, state: "s t&1", code_challenge: sha(VERIFIER), code_challenge_method: "S256", resource: `${HOME}/mcp`, scope: "work", ...more }).filter((it): it is [string, string] => it[1] !== null))}`
/** From the page to the address where the browser goes, without the page: the person says yes or no. */
async function through(it: ReturnType<typeof start>, more: Record<string, string | null> = {}, yes = true): Promise<URL> {
  const page = await (await it.get(asks(more))).text(), id = /data-at="\/confirm\/in\/([\w-]{43})"/.exec(page)![1]!, flows = flowsOf(it.inside), flow = flows.get(id)!, made = await flows.ask(flow)
  if ("problem" in made) throw new Error(made.problem.detail)
  it.inside.asks.get(made.ask.code)!.state = yes ? "yes" : "no"
  return new URL(await flows.end(flow, yes))
}
const swap = (code: string, more: Record<string, string> = {}) => ({ grant_type: "authorization_code", code, client_id: DOC, redirect_uri: BACK, code_verifier: VERIFIER, resource: `${HOME}/mcp`, ...more })

test("a client that knows only the address finds the rest", async () => {
  const it = start()
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) expect(await (await it.get(path)).json()).toEqual({ resource: `${HOME}/mcp`, authorization_servers: [HOME], scopes_supported: ["work"], bearer_methods_supported: ["header"], resource_name: "Daychain" })
  const said = await (await it.get("/.well-known/oauth-authorization-server")).json() as Record<string, unknown>
  expect(said).toMatchObject({ issuer: HOME, authorization_endpoint: `${HOME}/oauth/authorize`, token_endpoint: `${HOME}/oauth/token`, registration_endpoint: `${HOME}/oauth/register`, code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true })
  // A stranger's name for the factory never comes back out. On this computer it is as it was called.
  expect((await (await it.get("/.well-known/oauth-authorization-server", { host: "evil.example.com" })).json() as { issuer: string }).issuer).toBe(HOME)
  expect((await (await it.get("/.well-known/oauth-protected-resource", { host: "localhost:4320" })).json() as { resource: string }).resource).toBe("http://localhost:4320/mcp")
  expect(await it.part.fetch(new Request(`${HOME}/api/v1/goals`), PEER)).toBeNull()
})

test("from the client to the sign-in and its renewal", async () => {
  const it = start(), page = await it.get(asks()), text = await page.text()
  expect(page.status).toBe(200)
  expect(text).toContain("&#34;Claude Code&#34; would like to be let in"); expect(text).toContain("described at claude.ai"); expect(text).toContain("a program on your computer")
  // Nobody is asked anything before a passkey has shown who is there.
  expect(it.inside.asks.size).toBe(0)
  const back = await through(it)
  expect(`${back.origin}${back.pathname}`).toBe(BACK)
  expect([back.searchParams.get("state"), back.searchParams.get("iss"), back.searchParams.get("error")]).toEqual(["s t&1", HOME, null])
  expect(it.inside.calls.find(call => call.name === "programs.request")!.input).toMatchObject({ kind: "claude-code", says: "Claude Code (described at claude.ai), goes back to a program on your computer", grant: { role: "member", may: ["work"], ends: NOW + 90 * 86_400_000 } })
  const answer = await it.post("/oauth/token", swap(back.searchParams.get("code")!)), got = await answer.json() as Record<string, string>
  expect(answer.headers.get("cache-control")).toBe("no-store")
  // A copy: this version of Bun writes the matchers into what it compares.
  expect({ ...got }).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "work", access_token: expect.stringMatching(/^dcp_/), refresh_token: expect.stringMatching(/^dcr_/) })
  expect(it.inside.given.get(got.access_token!)).toEqual({ program: "claude-code-anna", client: DOC, kind: "access", resource: `${HOME}/mcp` })
  const again = await (await it.post("/oauth/token", { grant_type: "refresh_token", refresh_token: got.refresh_token!, client_id: DOC })).json() as Record<string, string>
  expect(again.access_token).toMatch(/^dcp_/)
  expect(await (await it.post("/oauth/token", { grant_type: "refresh_token", refresh_token: got.refresh_token!, client_id: DOC })).json()).toMatchObject({ error: "invalid_grant" })
  expect((await it.post("/oauth/revoke", { token: again.access_token! })).status).toBe(200)
  expect(it.inside.given.has(again.access_token!)).toBe(false)
  // The description was read once for all of it, and from nowhere else.
  expect(it.asked).toEqual([DOC])
  // The long key of the program was given to nobody.
  expect(JSON.stringify(got)).not.toContain("kkkk")
})

test("a no, a wrong wish: the browser goes back and the answer says why", async () => {
  const it = start(), no = await through(it, {}, false)
  expect([no.searchParams.get("error"), no.searchParams.get("code"), no.searchParams.get("iss")]).toEqual(["access_denied", null, HOME])
  expect(it.inside.calls.some(call => call.name === "programs.fetch")).toBe(false)
  for (const [more, error] of [[{ response_type: "token" }, "unsupported_response_type"], [{ code_challenge: null }, "invalid_request"], [{ code_challenge_method: "plain" }, "invalid_request"], [{ code_challenge_method: null }, "invalid_request"], [{ resource: "https://other.example.com/mcp" }, "invalid_target"], [{ scope: "everything" }, "invalid_scope"]] as const) {
    const answer = await it.get(asks(more)), to = new URL(answer.headers.get("location")!)
    expect([answer.status, to.origin, to.searchParams.get("error"), to.searchParams.get("state"), to.searchParams.get("iss")]).toEqual([302, "http://localhost:51234", error, "s t&1", HOME])
  }
  // Left out is no fault: the older clients name no door, and there is only one.
  for (const more of [{ resource: null }, { scope: null }, { scope: "offline_access" }, { resource: `${HOME}/mcp/` }] as Record<string, string | null>[]) expect((await it.get(asks(more))).status).toBe(200)
  const look = await through(it, { scope: "look" })
  expect(look.searchParams.get("code")).toBeTruthy()
  expect(it.inside.calls.filter(call => call.name === "programs.request").at(-1)!.input.grant).toMatchObject({ role: "viewer", may: ["look"] })
})

test("as long as it is not certain where the answer goes, nobody is sent anywhere", async () => {
  const other = "https://claude.ai/oauth/other"
  const docs: Record<string, unknown> = { [DOC]: document, [other]: document, "https://a.example.com/c": "no json", "https://b.example.com/c": { ...document, client_id: "https://b.example.com/c", client_secret: "x" }, "https://d.example.com/c": { ...document, client_id: "https://d.example.com/c", token_endpoint_auth_method: "private_key_jwt" }, "https://e.example.com/c": { ...document, client_id: "https://e.example.com/c", redirect_uris: ["javascript://x/%0aalert(1)"] } }
  const it = start(docs)
  const wrong: Record<string, string | null>[] = [
    { client_id: null }, { client_id: "abc" }, { client_id: other }, { client_id: "https://nobody.example.com/c" }, { client_id: "http://claude.ai/oauth/x" }, { client_id: "https://claude.ai/" }, { client_id: "https://claude.ai/a/../oauth/claude-code-client-metadata" }, { client_id: "https://a.example.com/c" }, { client_id: "https://b.example.com/c" }, { client_id: "https://d.example.com/c" }, { client_id: "https://e.example.com/c", redirect_uri: "javascript://x/%0aalert(1)" },
    { redirect_uri: null }, { redirect_uri: "https://evil.example.com/callback" }, { redirect_uri: "http://localhost:51234/callback/x" }, { redirect_uri: "http://localhost:51234/callback?x=1" }, { redirect_uri: "http://localhost.evil.example.com/callback" }, { redirect_uri: "https://localhost:51234/callback" },
  ]
  for (const more of wrong) { const answer = await it.get(asks(more)); it.inside.time.now += 60_000; expect([more, answer.status, answer.headers.get("location")]).toEqual([more, 400, null]) }
  expect((await it.get(`${asks()}&redirect_uri=${encodeURIComponent("https://evil.example.com/")}`)).status).toBe(400)
  // Nothing of what came in is ever markup.
  const loud = start({ [DOC]: { ...document, client_name: "<script>alert(1)</script>\u202e\"" } }), text = await (await loud.get(asks())).text()
  expect(text).not.toContain("<script>alert"); expect(text).toContain("&#60;script&#62;")
})

test("the descriptions that Codex, Claude Code and Claude have in public", async () => {
  // As they stood there on 27 December 2026, without what is not used here.
  const real = [
    { client_id: "https://chatgpt.com/oauth/codex/client.json", client_name: "Codex", application_type: "native", redirect_uris: ["http://127.0.0.1/callback", "http://localhost/callback"], token_endpoint_auth_method: "none", kind: "codex", back: "http://127.0.0.1:54537/callback" },
    { client_id: "https://claude.ai/oauth/claude-code-client-metadata", client_name: "Claude Code", application_type: "native", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], token_endpoint_auth_method: "none", kind: "claude-code", back: "http://localhost:3118/callback" },
    { client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata", client_name: "Claude", grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"], redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", kind: "claude", back: "https://claude.ai/api/mcp/auth_callback" },
  ]
  for (const { kind, back, ...doc } of real) {
    const it = start({ [doc.client_id]: doc }), went = await through(it, { client_id: doc.client_id, redirect_uri: back })
    expect(went.href).toStartWith(`${back}?`)
    expect(it.inside.calls.find(call => call.name === "programs.request")!.input.kind).toBe(kind)
  }
})

test("addresses to go back to", () => {
  for (const good of ["https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1:1/x", "http://localhost/callback", "cursor://anysphere.cursor-mcp/oauth/callback", "com.example.app://back"]) expect([good, wrongBack(good)]).toEqual([good, null])
  for (const bad of ["http://factory.example.com/x", "javascript:alert(1)", "javascript://a/%0aalert(1)", "JavaScript://a/%0aalert(1)", "data://text/html,x", "file:///etc", "https://a:b@example.com/", "https://example.com/#x", "custom:back", "nothing", " https://example.com/", 7, "https://example.com/\\x"]) expect([bad, wrongBack(bad) === null]).toEqual([bad, false])
  expect(backFits({ backs: ["http://localhost/callback"] }, "http://localhost:9/callback")).toBe(true)
  expect(backFits({ backs: ["http://localhost/callback"] }, "http://127.0.0.1:9/callback")).toBe(false)
  expect(backFits({ backs: ["https://example.com/a"] }, "https://example.com:8443/a")).toBe(false)
})

test("a code counts once, for a minute, and only for whoever began", async () => {
  const wrong: Record<string, string>[] = [{ code_verifier: "w".repeat(64) }, { code_verifier: "" }, { client_id: "https://claude.ai/oauth/other" }, { redirect_uri: "http://localhost:51235/callback" }, { code: "x".repeat(43) }]
  for (const more of wrong) {
    const it = start(), code = (await through(it)).searchParams.get("code")!
    expect(await (await it.post("/oauth/token", swap(code, more))).json()).toMatchObject({ error: "invalid_grant" })
    // A wrong try uses it up. Only a code that nobody made leaves the right one as it was.
    expect((await it.post("/oauth/token", swap(code))).status).toBe(more.code ? 200 : 400)
  }
  const late = start(), code = (await through(late)).searchParams.get("code")!
  late.inside.time.now += 61_000
  expect((await late.post("/oauth/token", swap(code))).status).toBe(400)
  const other = start(), one = (await through(other)).searchParams.get("code")!
  expect(await (await other.post("/oauth/token", swap(one, { resource: "https://other.example.com/mcp" }))).json()).toMatchObject({ error: "invalid_target" })
  // The second time ends what the first one gave.
  const twice = start(), same = (await through(twice)).searchParams.get("code")!, first = await (await twice.post("/oauth/token", swap(same))).json() as { access_token: string }
  expect(twice.inside.given.has(first.access_token)).toBe(true)
  expect((await twice.post("/oauth/token", swap(same))).status).toBe(400)
  expect(twice.inside.given.has(first.access_token)).toBe(false)
})

test("clients without a description of their own register, and nothing is stored for it", async () => {
  const it = start({}), answer = await it.post("/oauth/register", JSON.stringify({ client_name: "Claude", redirect_uris: ["https://evil.example.com/back"], token_endpoint_auth_method: "client_secret_basic" })), said = await answer.json() as { client_id: string }
  expect(answer.status).toBe(201)
  expect(said).toMatchObject({ client_name: "Claude", redirect_uris: ["https://evil.example.com/back"], token_endpoint_auth_method: "none" })
  expect(JSON.stringify(said)).not.toContain("client_secret")
  // Anybody can call itself Claude. The person sees that nobody vouches for it, and where it goes.
  const page = await (await it.get(asks({ client_id: said.client_id, redirect_uri: "https://evil.example.com/back" }))).text()
  expect(page).toContain("nobody vouches for it"); expect(page).toContain("After your yes you go back to evil.example.com")
  // Another factory after a restart knows it as well.
  expect((await start({}).get(asks({ client_id: said.client_id, redirect_uri: "https://evil.example.com/back" }))).status).toBe(200)
  expect((await it.get(asks({ client_id: `${said.client_id}x`, redirect_uri: "https://evil.example.com/back" }))).status).toBe(400)
  for (const bad of [{}, { redirect_uris: [] }, { redirect_uris: ["http://evil.example.com/x"] }, { redirect_uris: ["javascript://x/%0a1"] }, { redirect_uris: "https://example.com" }]) expect([400, (await (await it.post("/oauth/register", JSON.stringify(bad))).json() as { error: string }).error]).toEqual([400, expect.stringMatching(/^invalid_(redirect_uri|client_metadata)$/)])
  expect((await it.post("/oauth/register", "no json")).status).toBe(400)
})

async function workflowToken(more: Record<string, unknown> = {}, head: Record<string, unknown> = {}, key = workflowKey.privateKey): Promise<string> {
  const text = [{ alg: "RS256", typ: "JWT", kid: "k1", ...head }, { iss: "https://token.actions.githubusercontent.com", aud: `${HOME}/mcp`, exp: NOW / 1_000 + 300, nbf: NOW / 1_000 - 5, jti: crypto.randomUUID(), repository: "garden/shop", workflow_ref: "garden/shop/.github/workflows/factory.yml@refs/heads/main", ref: "refs/heads/main", ref_type: "branch", ...more }].map(it => Buffer.from(JSON.stringify(it)).toString("base64url")).join(".")
  return `${text}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(text))).toString("base64url")}`
}
test("a workflow on GitHub signs in with what GitHub says about it, and with nothing else", async () => {
  const it = start(), ask = async (token: string, more: Record<string, string> = {}) => { const answer = await it.post("/oauth/token", { grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token: token, subject_token_type: "urn:ietf:params:oauth:token-type:jwt", ...more }); return [answer.status, await answer.json() as Record<string, unknown>] as const }
  const good = await workflowToken(), [status, got] = await ask(good)
  expect(status).toBe(200)
  expect({ ...got }).toMatchObject({ access_token: expect.stringMatching(/^dcp_/), expires_in: 3600 }); expect(got.refresh_token).toBeUndefined()
  expect(it.inside.given.get(got.access_token as string)!.program).toBe("action-shop")
  // The same token a second time.
  expect((await ask(good))[1]).toMatchObject({ error: "invalid_grant", error_description: expect.stringContaining("used already") })
  const stranger = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as CryptoKeyPair).privateKey
  const [head, , signature] = good.split("."), swapped = [head, (await workflowToken({ repository: "garden/shop", ref: "refs/heads/other" })).split(".")[1], signature].join(".")
  const none = `${Buffer.from(JSON.stringify({ alg: "none", kid: "k1" })).toString("base64url")}.${good.split(".")[1]}.`
  const wrong: [string, string][] = [
    [await workflowToken({}, {}, stranger), "signature"], [swapped, "signature"], [none, "not signed"], [await workflowToken({}, { alg: "HS256" }), "not signed"], [await workflowToken({}, { kid: "k2" }), "key"],
    [await workflowToken({ iss: "https://evil.example.com" }), "not from GitHub"], [await workflowToken({ aud: "https://github.com/garden" }), "somebody else"], [await workflowToken({ exp: NOW / 1_000 - 120 }), "over"], [await workflowToken({ nbf: NOW / 1_000 + 600 }), "over"],
    [await workflowToken({ repository: "evil/shop" }), "which workflow"], [await workflowToken({ repository: "evil/shop", workflow_ref: "evil/shop/.github/workflows/factory.yml@refs/heads/main" }), "No owner let"], [await workflowToken({ ref: "refs/heads/other" }), "No owner let"], [await workflowToken({ ref: "refs/pull/1/merge" }), "No owner let"], [await workflowToken({ workflow_ref: "garden/shop/.github/workflows/other.yml@refs/heads/main" }), "No owner let"], [await workflowToken({ jti: undefined }), "used already"], ["a.b.c", "no token"], ["", "no token"],
  ]
  for (const [token, says] of wrong) { const [status, said] = await ask(token); expect([says, status, String(said.error_description)]).toEqual([says, 400, expect.stringContaining(says)]) }
  expect((await ask(await workflowToken(), { subject_token_type: "x" }))[1].error).toBe("invalid_request")
  // The unknown key made it ask again once at most, not every time.
  expect(it.asked.filter(url => url.endsWith("/jwks")).length).toBeLessThanOrEqual(2)
})

test("wrong ways, too often, without https", async () => {
  const it = start()
  expect((await it.get("/oauth/token")).status).toBe(405); expect((await it.post("/oauth/authorize", {})).status).toBe(405); expect((await it.get("/oauth/other")).status).toBe(404)
  expect((await it.post("/oauth/token", JSON.stringify(swap("x")))).status).toBe(400)
  expect((await it.post("/oauth/token", swap("x"), { authorization: "Basic eDp5" })).status).toBe(401)
  expect(await (await it.post("/oauth/token", { grant_type: "password" })).json()).toMatchObject({ error: "unsupported_grant_type" })
  expect((await it.post("/oauth/token", { code: "x".repeat(20_001) })).status).toBe(413)
  const codes: number[] = []
  for (let i = 0; i < 80; i++) codes.push((await it.post("/oauth/token", swap("x"))).status)
  expect(codes.at(-1)).toBe(429)
  it.inside.time.now += 61_000
  expect((await it.post("/oauth/token", swap("x"))).status).toBe(400)
  const plain = start(undefined, ["http://factory.example.com"])
  expect((await plain.get(asks())).status).toBe(400)
  const here = start(undefined, ["http://127.0.0.1:4320"]), moved = await here.get(asks({ resource: null }))
  expect([moved.status, moved.headers.get("location")?.startsWith("http://localhost:4320/oauth/authorize?")]).toEqual([302, true])
})
