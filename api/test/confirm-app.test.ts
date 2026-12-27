// The page for a yes on the factory's own computer, with the real service behind it: http://localhost, nobody has a passkey yet, and no terminal.

import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chromium, type Browser, type Page } from "../../engine/node_modules/playwright-core"
import type { Ask } from "../contract"
import { GREETER, startStand, type Inner } from "./stand"

const HERE = existsSync("/Applications/Google Chrome.app") || process.platform !== "darwin"
let browser: Browser | null = null
beforeAll(async () => { if (HERE) browser = await chromium.launch({ channel: "chrome", headless: true }).catch(() => null) }, 30_000)
afterAll(async () => { await browser?.close() })
const stands: Inner[] = []
afterEach(async () => { for (const it of stands.splice(0)) await it.stop() })

async function stage(engine = false): Promise<{ s: Inner; page: Page; home: string; ticket(who: "owner" | "member"): Promise<string> }> {
  const s = await startStand({ engine })
  stands.push(s)
  const page = await (await browser!.newContext()).newPage(), cdp = await page.context().newCDPSession(page)
  await cdp.send("WebAuthn.enable")
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  return {
    s, page, home: s.url.replace("127.0.0.1", "localhost"),
    // As the page of Daychain at 127.0.0.1 does it.
    async ticket(who) {
      const answer = await fetch(`${s.url}/confirm/new/ticket`, { method: "POST", headers: { origin: s.url, "content-type": "application/json", authorization: `Bearer ${(await s.person(who)).token}` }, body: "{}" })
      return (await answer.json() as { once: string }).once
    },
  }
}
const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click()
const title = (page: Page, text: string) => page.getByRole("heading", { name: text }).waitFor({ timeout: 5_000 })

test.skipIf(!HERE)("a first passkey from a page where somebody is signed in, and then a yes that lasts for the window that asked", async () => {
  const { s, page, home, ticket } = await stage(true), once = await ticket("owner")
  // Anna has a word. A page at 127.0.0.1 leads to localhost, and what stands after # goes along.
  await page.goto(`${s.url}/confirm/new#${once}`)
  expect(page.url()).toStartWith(`${home}/confirm/new`)
  await click(page, "Go on")
  await click(page, "Make the passkey")
  await page.getByText("Type your word first.", { exact: true }).waitFor()
  await page.getByLabel("Your word").fill(s.word)
  await click(page, "Make the passkey")
  await title(page, "Your passkey is there")
  // It works once.
  await page.goto(`${home}/confirm/new#${once}`); await click(page, "Go on"); await page.getByText("That took too long. Begin again in Daychain.").waitFor()

  const anna = s.caller("owner"), set = (dayUsd: number) => s.api.call(anna, "limits.set", { project: GREETER, dayUsd }, { key: crypto.randomUUID() }), { ask } = await set(45) as { ask: Ask }
  expect(ask.ways).toContain(`${home}/confirm/${ask.code}`)
  await page.goto(`${s.url}/confirm/${ask.code}`)
  await click(page, "Continue with a passkey"); await title(page, "This happens after your yes")
  expect(await page.locator("main").innerText()).toContain("For ten minutes after it, your ordinary answers in the window that asked count without asking you again.")
  await click(page, "Yes, do it"); await title(page, "Done")
  expect((await set(46)).got).toBe("data")
}, 40_000)

test.skipIf(!HERE)("a passkey that was made because something waits leads on to that, and to nothing else", async () => {
  const { s, page, home, ticket } = await stage(true), { ask } = await s.api.call(s.caller("owner"), "limits.set", { project: GREETER, dayUsd: 45 }, { key: crypto.randomUUID() }) as { ask: Ask }
  await page.goto(`${s.url}/confirm/new#${await ticket("owner")}/${ask.code}`)
  await click(page, "Go on"); await page.getByLabel("Your word").fill(s.word); await click(page, "Make the passkey"); await title(page, "Your passkey is there")
  await click(page, "Go on to your yes")
  await page.waitForURL(`${home}/confirm/${ask.code}`)
  await click(page, "Continue with a passkey"); await title(page, "This happens after your yes")
  // What is no code leads nowhere.
  const other = await stage()
  await other.page.goto(`${other.s.url}/confirm/new#${await other.ticket("member")}/..%2F..%2Fevil`)
  await click(other.page, "Go on"); await click(other.page, "Make the passkey"); await title(other.page, "Your passkey is there")
  expect(await other.page.getByRole("button").count()).toBe(0)
}, 40_000)

test.skipIf(!HERE)("whoever only has the app says yes there to the new passkey, and the page goes on by itself", async () => {
  const { s, page, home, ticket } = await stage(), ben = s.caller("member"), pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), { token } = await s.person("member")
  const added = await s.api.fetch(new Request(`http://localhost/api/v1/proofs`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ kind: "app", name: "Mac", answer: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url") }) }), { from: "", here: true, door: true, surface: "app", timeout() {} })
  expect(added!.status).toBe(200)
  await page.goto(`${home}/confirm/new#${await ticket("member")}`)
  await click(page, "Go on"); await page.getByText("Afterwards you say yes to it in the Daychain app").waitFor()
  await click(page, "Make the passkey"); await title(page, "Say yes in the Daychain app")
  const { data } = await s.api.call(ben, "asks.list", {}) as { data: { items: Ask[] } }, [ask] = data.items
  expect(ask).toMatchObject({ operation: "proofs.add", code: await page.locator("code").innerText(), does: ["Lets a passkey named \"Passkey of Ben\" say yes in your name from now on."] })
  // Without the yes it counts for nothing.
  const other = await page.context().newPage()
  await other.goto(`${home}/confirm/${ask!.code}`)
  expect(await other.locator("main").innerText()).toContain("Open the Daychain app on your Mac.")
  // The terminal is there for whoever looks for it.
  expect(await other.getByText(`daychain confirm ${ask!.code}`).isVisible()).toBe(false)
  await other.close()
  const { appYes } = await import("./app-key"), { data: open } = await s.api.call(ben, "asks.get", { ask: ask!.id }) as { data: Ask }
  await s.api.call(ben, "asks.settle", { ask: ask!.id, seen: open.seen, yes: true, proof: { kind: "app", answer: await appYes(pair.privateKey, open.text!) } }, { key: crypto.randomUUID() })
  await title(page, "Your passkey is there")
  const { data: ways } = await s.api.call(ben, "proofs.list", {}) as { data: { items: { kind: string }[] } }
  expect(ways.items.map(one => one.kind)).toEqual(["app", "passkey"])
}, 40_000)

test("a ticket needs a sign-in and a page of the factory itself", async () => {
  const { s } = await (async () => { const s = await startStand(); stands.push(s); return { s } })(), { token } = await s.person("owner")
  const ask = (headers: Record<string, string>) => fetch(`${s.url}/confirm/new/ticket`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }).then(answer => answer.status)
  expect(await ask({ origin: s.url })).toBe(401)
  expect(await ask({ origin: s.url, authorization: "Bearer nonsense" })).toBe(401)
  expect(await ask({ origin: "http://localhost:5173", authorization: `Bearer ${token}` })).toBe(403)
  expect(await ask({ authorization: `Bearer ${token}` })).toBe(403)
  expect(await ask({ origin: s.url, authorization: `Bearer ${token}` })).toBe(200)
})
