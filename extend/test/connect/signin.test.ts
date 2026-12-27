import { afterEach, expect, test } from "bun:test"
import type { ConnectorEntry, Tried } from "../../contract"
import { signInFor, tryConnector, usesOfTrial } from "../../src"
import { findSignIn } from "../../src/connect/signin"
import { around, clean, door } from "./help"

afterEach(clean)
/** Hosts that are only lists of pages. Everything that is asked for is kept. */
function world(pages: Record<string, unknown>, addresses: Record<string, string> = {}) {
  const asked: string[] = []
  return { asked, ways: { find: async (host: string) => [addresses[host] ?? "93.184.216.34"], fetch: async (url: URL, init: any) => {
    const at = `https://${new Headers(init.headers).get("host")}${url.pathname}`
    asked.push(at)
    expect(new Headers(init.headers).get("authorization")).toBeNull()
    const page = pages[at]
    return page === undefined ? new Response("no", { status: 404 }) : page instanceof Response ? page.clone() as Response : Response.json(page)
  } } }
}
const SERVER = "https://mcp.example.com/mcp", RESOURCE = "https://mcp.example.com/.well-known/oauth-protected-resource"
const about = (more: object = {}) => ({ resource: SERVER, authorization_servers: ["https://auth.example.com"], scopes_supported: ["read", "write"], ...more })
const server = (more: object = {}, issuer = "https://auth.example.com") => ({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`, code_challenge_methods_supported: ["S256"], grant_types_supported: ["authorization_code"], ...more })
const AUTH = "https://auth.example.com/.well-known/oauth-authorization-server"

test("a service says itself where somebody signs in", async () => {
  const { ways } = world({ [`${RESOURCE}/mcp`]: about(), [AUTH]: server() })
  expect(await findSignIn(SERVER, null, ways)).toEqual({ at: "auth.example.com", ways: ["browser", "paste"], clients: ["registered", "own"], scopes: ["read", "write"] })
})

test("what it asks for in its refusal counts more than its list", async () => {
  const { ways, asked } = world({ "https://mcp.example.com/about.json": about(), [AUTH]: server({ registration_endpoint: undefined, client_id_metadata_document_supported: true, device_authorization_endpoint: "https://auth.example.com/device", grant_types_supported: ["urn:ietf:params:oauth:grant-type:device_code"] }) })
  expect(await findSignIn(SERVER, 'Bearer error="invalid_token", resource_metadata="https://mcp.example.com/about.json", scope="read offline"', ways)).toEqual({ at: "auth.example.com", ways: ["browser", "paste", "code"], clients: ["described", "own"], scopes: ["read", "offline"] })
  expect(asked[0]).toBe("https://mcp.example.com/about.json")
})

test("a service with a path at its issuer, and an older one that signs people in itself", async () => {
  const tenant = world({ [RESOURCE]: about({ resource: "https://mcp.example.com/", authorization_servers: ["https://login.example.com/tenant/"] }), "https://login.example.com/.well-known/openid-configuration/tenant": server({}, "https://login.example.com/tenant") })
  expect((await findSignIn(SERVER, null, tenant.ways))!.at).toBe("login.example.com")
  const old = world({ "https://mcp.example.com/.well-known/oauth-authorization-server": server({}, "https://mcp.example.com") })
  expect((await findSignIn(SERVER, null, old.ways))!.at).toBe("mcp.example.com")
})

test("a service that says nothing takes a key", async () => {
  expect(await findSignIn(SERVER, "Bearer", world({}).ways)).toBeNull()
  expect(await findSignIn(SERVER, null, world({ [RESOURCE]: new Response("<html>sign in</html>"), "https://mcp.example.com/.well-known/oauth-authorization-server": new Response("[]") }).ways)).toBeNull()
})

test("it may only speak about itself", async () => {
  // A page elsewhere is not even asked for, and a page about another server does not count.
  const elsewhere = world({ "https://evil.example/about.json": about(), [AUTH]: server() })
  expect(await findSignIn(SERVER, 'Bearer resource_metadata="https://evil.example/about.json"', elsewhere.ways)).toBeNull()
  expect(elsewhere.asked).not.toContain("https://evil.example/about.json")
  for (const resource of ["https://other.example.com/mcp", "https://mcp.example.com/other", "https://mcp.example.com/mc", "http://mcp.example.com/mcp", 3]) expect(await findSignIn(SERVER, null, world({ [RESOURCE]: about({ resource }), [AUTH]: server() }).ways)).toBeNull()
  // The page has to be of the one that it names.
  expect(await findSignIn(SERVER, null, world({ [RESOURCE]: about(), [AUTH]: server({ issuer: "https://evil.example" }) }).ways)).toEqual({ at: null, ways: [], clients: [], scopes: [] })
})

test("a page that leads into a private network is not read", async () => {
  const inside = world({ [RESOURCE]: about({ authorization_servers: ["https://router.example.com", "http://169.254.169.254", "https://[::1]"] }) }, { "router.example.com": "192.168.1.1" })
  expect((await findSignIn(SERVER, null, inside.ways))!.at).toBeNull()
  expect(inside.asked.filter(url => !url.startsWith("https://mcp.example.com"))).toEqual([])
})

test("a way to sign in that is not safe enough is not offered", async () => {
  for (const weak of [{ code_challenge_methods_supported: ["plain"] }, { code_challenge_methods_supported: undefined }, { authorization_endpoint: "http://auth.example.com/authorize" }, { authorization_endpoint: "javascript:alert(1)" }, { token_endpoint: undefined }]) expect((await findSignIn(SERVER, null, world({ [RESOURCE]: about(), [AUTH]: server(weak) }).ways))!.ways).toEqual([])
})

test("a page without end is left", async () => {
  let sent = 0
  const endless = { ...world({ [RESOURCE]: about() }).ways, fetch: async () => new Response(new ReadableStream({ pull(out) { sent += 65_536; out.enqueue(new Uint8Array(65_536)) } })) }
  expect(await findSignIn(SERVER, null, endless)).toBeNull()
  expect(sent).toBeLessThan(8_000_000)
})

const tried = (signIn: Tried["signIn"]): Tried => ({ ok: false, says: [], version: null, speaks: null, tools: [], signIn }), found = { at: "auth.example.com", ways: ["browser" as const, "paste" as const], clients: ["registered" as const, "own" as const], scopes: [] }
const owner = { kind: "factory" as const, factory: "F1" }
test("the start of a sign-in is filled in, and the way is the choice of the person", () => {
  const draft = { name: "my-tool", entry: { url: SERVER } as ConnectorEntry }
  expect(signInFor(draft, tried(found), { way: "browser", by: "person:owner", owner })).toEqual({ ok: true, value: { secret: { name: "MY_TOOL", owner, purpose: "Signed in to my-tool", factories: null }, server: SERVER, way: "browser", client: { kind: "registered" }, scopes: null, by: "person:owner" } })
  expect(signInFor(draft, tried(found), { way: "code", by: "person:owner", owner })).toMatchObject({ ok: false, problems: [{ fix: "It offers: browser, paste." }] })
  expect(signInFor(draft, tried(null), { way: "browser", by: "person:owner", owner })).toMatchObject({ ok: false, problems: [{ what: "my-tool does not offer signing in" }] })
  // Without a register, an app of the owner is needed, and its place in the vault has a name.
  expect(signInFor(draft, tried({ ...found, clients: ["own"] }), { way: "browser", by: "person:owner", owner })).toMatchObject({ ok: true, value: { client: { kind: "own", secret: "MY_TOOL_APP" } } })
  // What the list knows about scopes is asked for, and nothing wider.
  expect(signInFor({ name: "sentry", entry: { url: "https://mcp.sentry.dev/mcp" } }, tried(found), { way: "browser", by: "person:owner", owner })).toMatchObject({ ok: true, value: { secret: { name: "SENTRY", purpose: "Signed in to Sentry" }, scopes: ["org:read"] } })
})

// ── Trying, as far as it goes without the client package ──

test("a draft with a fault is not sent anywhere", async () => {
  const through = door(() => { throw new Error() }), done = await tryConnector({ name: "x", entry: { url: "https://a.example", "x-daychain": { hosts: ["*"] } } }, around([], through))
  expect(done.ok).toBe(false)
  expect(done.says[0]).toStartWith("x-daychain.hosts.0: ")
  expect(through.sent).toHaveLength(0)
})
test("our own functions are tried without a word to their service", async () => {
  const done = await tryConnector({ name: "osv", entry: { url: "https://api.osv.dev/", "x-daychain": { from: "osv" } } }, around([], door(() => { throw new Error() })))
  expect(done).toMatchObject({ ok: true, version: "Daychain's own", signIn: null, says: ["Daychain has 3 questions of its own for this. Known weaknesses (OSV) itself was not asked yet."] })
})
test("for a trial the vault is asked for this key at these hosts, and for no role", () => {
  const key = { secret: "S", put: { header: "authorization", before: "Bearer " } }
  expect(usesOfTrial({ name: "x", entry: { url: SERVER, "x-daychain": { key } } })).toEqual([{ secret: "S", by: { kind: "connector", name: "x" }, how: "door", hosts: ["mcp.example.com"], put: key.put, roles: null, as: "factory" }])
  expect(usesOfTrial({ name: "x", entry: { url: SERVER } })).toEqual([])
})

test("nobody is sent to another host for a part of the sign-in, unless the two are known to belong together", async () => {
  for (const [field, host] of [["authorization_endpoint", "accounts.example.org"], ["token_endpoint", "evil.example"], ["registration_endpoint", "evil.example"], ["device_authorization_endpoint", "evil.example"]] as const)
    expect(await findSignIn(SERVER, null, world({ [RESOURCE]: about(), [AUTH]: server({ [field]: `https://${host}/x` }) }).ways)).toEqual({ at: null, ways: [], clients: [], scopes: [] })
  const vercel = world({ [RESOURCE]: about({ authorization_servers: ["https://vercel.com"] }), "https://vercel.com/.well-known/oauth-authorization-server": server({ token_endpoint: "https://api.vercel.com/token", registration_endpoint: "https://api.vercel.com/register" }, "https://vercel.com") })
  expect((await findSignIn(SERVER, null, vercel.ways))!.at).toBe("vercel.com")
})
