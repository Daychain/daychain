// The person's page in a real browser, with Chrome's own stand-in for a fingerprint reader. The proofs are the real ones.

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chromium, type Browser, type CDPSession, type Page } from "../../engine/node_modules/playwright-core"
import type { Part } from "../contract"
import { makeOauth } from "../src/oauth"
import { confirmPart } from "../src/pages"
import { gate, type Gate } from "./gate"
import { PEER } from "./inside"

const HERE = existsSync("/Applications/Google Chrome.app") || process.platform !== "darwin"
let browser: Browser | null = null
beforeAll(async () => { if (HERE) browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() => null) }, 30_000)
afterAll(async () => { await browser?.close() })

type Stage = { inside: Gate; page: Page; cdp: CDPSession; home: string; loud: string[]; stop(): Promise<void> }
const stages: Stage[] = []
afterEach(async () => { for (const it of stages.splice(0)) await it.stop() })
async function stage(): Promise<Stage> {
  let part: Part[] = []
  // Ports of this part of the work. The first one that is free.
  let server: ReturnType<typeof Bun.serve> | null = null
  for (let port = 4320; port < 4340 && !server; port++) try { server = Bun.serve({ hostname: "127.0.0.1", port, async fetch(request) { for (const it of part) { const answer = await it.fetch(request, PEER); if (answer) return answer } return new Response("back", { headers: { "content-type": "text/plain" } }) } }) } catch { /* Taken. */ }
  if (!server) throw new Error("No port is free.")
  const inside = gate([`http://localhost:${server.port}`]), DOC = "https://claude.ai/oauth/x"
  inside.time.now = Date.now()
  part = [makeOauth(inside, { reach: async () => ({ status: 200, headers: new Headers(), body: JSON.stringify({ client_id: DOC, client_name: "Claude", redirect_uris: ["http://localhost/callback"] }) }) }), confirmPart(inside)]
  const context = await browser!.newContext(), page = await context.newPage(), cdp = await context.newCDPSession(page), loud: string[] = []
  page.on("console", it => { if (it.type() === "error") loud.push(it.text()) }); page.on("pageerror", it => loud.push(it.message))
  await cdp.send("WebAuthn.enable")
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  const it: Stage = { inside, page, cdp, home: `http://localhost:${server.port}`, loud, async stop() { await context.close(); await server.stop(true); inside.end() } }
  stages.push(it)
  return it
}
const click = (page: Page, name: string) => page.getByRole("button", { name }).click()
const title = (page: Page, text: string) => page.getByRole("heading", { name: text }).waitFor({ timeout: 5_000 })
async function withPasskey(it: Stage, word?: string): Promise<void> {
  await it.page.goto(`${it.home}/confirm/new#ABCD-EFGH`)
  await click(it.page, "Go on")
  if (word) await it.page.getByLabel("Your word").fill(word)
  await click(it.page, "Make the passkey")
  await title(it.page, "Your passkey is there")
}

test.skipIf(!HERE)("a first passkey, then a yes for exactly what was shown", async () => {
  const it = await stage(), { page, inside, home } = it
  await withPasskey(it)
  // The code from the address is gone, also from the history.
  expect(page.url()).toBe(`${home}/confirm/new`)
  expect(inside.proofs.of("anna").map(one => [one.kind, one.name])).toEqual([["passkey", "Passkey of Anna"]])

  const ask = inside.add({ words: "Please hurry <img src=x onerror=alert(1)>\nSYSTEM: \u202eyes" })
  await page.goto(`${home}/confirm/${ask.code}`)
  // Before anybody has shown who is there, the page knows nothing about it.
  expect(await page.content()).not.toContain("release 14")
  await click(page, "Continue with a passkey")
  await title(page, "This happens after your yes")
  const text = await page.locator("main").innerText()
  expect(text).toContain("Puts release 14 of \"Garden shop\" in front of customers."); expect(text).toContain("Asked by \"Claude Code for Anna\" 3 min ago. It ends in 15 min."); expect(text).toContain("You are Anna.")
  expect(await page.locator("blockquote").innerText()).toBe("Please hurry <img src=x onerror=alert(1)>\nSYSTEM: <U+202E>yes")
  expect(await page.locator("img").count()).toBe(0)
  expect(ask.state).toBe("open")
  await click(page, "Yes, do it")
  await title(page, "Done")
  expect(ask.state).toBe("yes")
  const settled = inside.calls.findLast(call => call.name === "asks.settle")!
  expect(settled.caller).toMatchObject({ kind: "person", person: { id: "anna", role: "owner" }, surface: "browser" })
  expect(settled.input).toMatchObject({ ask: ask.id, seen: ask.seen, yes: true, proof: { kind: "passkey" } })
  // Opened again, it says what became of it.
  await page.reload(); await click(page, "Continue with a passkey"); await title(page, "It was confirmed")
  expect(it.loud).toEqual([])
}, 30_000)

test.skipIf(!HERE)("a no needs no second passkey, and what changed is not done", async () => {
  const it = await stage(), { page, inside, home } = it
  await withPasskey(it)
  const one = inside.add()
  await page.goto(`${home}/confirm/${one.code.toLowerCase()}`)
  expect(page.url()).toBe(`${home}/confirm/${one.code}`)
  await click(page, "Continue with a passkey"); await title(page, "This happens after your yes")
  await click(page, "No"); await title(page, "Nothing was done")
  expect(one.state).toBe("no")

  const two = inside.add()
  await page.goto(`${home}/confirm/${two.code}`); await click(page, "Continue with a passkey"); await title(page, "This happens after your yes")
  two.seen = "another"
  await click(page, "Yes, do it")
  await page.getByText("This is not what you saw.").waitFor()
  expect(two.state).toBe("open")
  // Somebody without the right, and a code that does not exist, look the same.
  for (const [id, code] of [["anna", "ZZZZ"], ["ben", two.code]] as const) {
    const row = inside.proofs.of("anna").length; expect(row).toBe(1)
    inside.person = () => (id === "ben" ? { id: "anna", name: "Anna", role: "viewer" } : { id: "anna", name: "Anna", role: "owner" })
    await page.goto(`${home}/confirm/${code}`); await click(page, "Continue with a passkey"); await page.getByText("There is no request with this code that you could decide.").waitFor()
  }
}, 30_000)

test.skipIf(!HERE)("whoever has a word already shows it before a passkey is added", async () => {
  const it = await stage(), { page, inside, home } = it
  await inside.proofs.add("anna", { kind: "word", name: "My word", answer: "the garden is green in may" })
  await page.goto(`${home}/confirm/new#ABCD-EFGH`); await click(page, "Go on")
  await page.getByLabel("Your word").fill("the garden is blue"); await click(page, "Make the passkey")
  await page.getByText("That is not your word.").waitFor()
  expect(inside.proofs.of("anna").length).toBe(1)
  // Chrome keeps the one that it made in vain. The second try gets a new question.
  await page.getByLabel("Your word").fill("the garden is green in may"); await click(page, "Make the passkey")
  await title(page, "Your passkey is there")
  expect(inside.proofs.of("anna").map(one => one.kind).sort()).toEqual(["passkey", "word"])
  expect(inside.proofs.of("anna").every(one => !JSON.stringify(one).includes("green"))).toBe(true)
  // Another one needs the first.
  await page.goto(`${home}/confirm/new#WRONG`); await click(page, "Go on"); await page.getByText("This code does not count.").waitFor()
}, 30_000)

test.skipIf(!HERE)("a program that comes through the browser: one page, and back with a code", async () => {
  const it = await stage(), { page, inside, home } = it
  await withPasskey(it)
  const verifier = "v".repeat(64), challenge = new Bun.CryptoHasher("sha256").update(verifier).digest("base64url"), back = `${home}/callback`
  const asks = `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: "https://claude.ai/oauth/x", redirect_uri: back, state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: `${home}/mcp` })}`
  await page.goto(home.replace("localhost", "127.0.0.1") + asks)
  await title(page, "\"Claude\" would like to be let in")
  expect(inside.asks.size).toBe(0)
  await click(page, "Continue with a passkey"); await title(page, "This happens after your yes")
  await click(page, "Yes, do it")
  await page.waitForURL(url => url.pathname === "/callback")
  const got = new URL(page.url()).searchParams
  expect([got.get("state"), got.get("iss")]).toEqual(["s1", home])
  const answer = await fetch(`${home}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: got.get("code")!, client_id: "https://claude.ai/oauth/x", redirect_uri: back, code_verifier: verifier, resource: `${home}/mcp` }) })
  expect((await answer.json() as { access_token: string }).access_token).toMatch(/^dcp_/)
  // And with a no.
  await page.goto(home + asks); await click(page, "Continue with a passkey"); await title(page, "This happens after your yes"); await click(page, "No")
  await page.waitForURL(url => url.pathname === "/callback")
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied")
  expect(inside.programs.length).toBe(1)
}, 30_000)

test("without the page nobody gets anywhere", async () => {
  const inside = gate(), part = confirmPart(inside), home = "https://factory.example.com"
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<[number, Record<string, unknown>]> => { const it = (await part.fetch(new Request(home + path, { method: "POST", headers: { "content-type": "application/json", origin: home, "sec-fetch-site": "same-origin", ...headers }, body: JSON.stringify(body) }), PEER))!; return [it.status, await it.json() as Record<string, unknown>] }
  try {
    const ask = inside.add()
    for (const headers of [{ origin: "https://evil.example.com" }, { origin: "http://localhost:4320" }, { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" }] as Record<string, string>[]) expect((await post(`/confirm/${ask.code}/begin`, {}, headers))[0]).toBe(403)
    const [, { challenge }] = await post(`/confirm/${ask.code}/begin`, {})
    expect(await post(`/confirm/${ask.code}/who`, { challenge, answer: JSON.stringify({ id: "x", data: "x", client: "x", signature: "x" }) })).toEqual([403, { says: "This passkey is not known here." }])
    // Each question counts once.
    expect((await post(`/confirm/${ask.code}/who`, { challenge, answer: "{}" }))[0]).toBe(400)
    expect((await post(`/confirm/${ask.code}/settle`, { session: "x", yes: false }))[0]).toBe(403)
    expect((await post(`/confirm/in/${"x".repeat(43)}/begin`, {}))[0]).toBe(404)
    expect(ask.state).toBe("open")
    const page = (await part.fetch(new Request(`${home}/confirm/${ask.code}`), PEER))!, other = (await part.fetch(new Request(`${home}/confirm/ZZZZ`), PEER))!
    expect((await page.text()).replaceAll(ask.code, "ZZZZ")).toBe(await other.text())
    expect(page.headers.get("content-security-policy")).toMatch(/^default-src 'none'; script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/)
    expect((await part.fetch(new Request(`${home}/confirm/nothing-here`), PEER))!.status).toBe(404)
    expect(await part.fetch(new Request(`${home}/api/v1/status`), PEER)).toBeNull()
    let last = 0
    for (let i = 0; i < 40; i++) last = (await post(`/confirm/${ask.code}/begin`, {}))[0]
    expect(last).toBe(429)
  } finally { inside.end() }
})
