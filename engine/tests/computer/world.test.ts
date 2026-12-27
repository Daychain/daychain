// Another day in a computer, time that goes by, and the mail of the product.
// Everything here runs a real container, one at a time.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Computer } from "../../src/computer/contract.ts"
import { readMail } from "../../src/validate/mail.ts"
import { driver, lease, leftovers, ready, recipe } from "./support.ts"

setDefaultTimeout(120_000)

const day = 86_400_000
/** Says what time it is in every way that a program asks, does something half an hour from now, and sends mail. */
const server = `
const http = require("http"), net = require("net"), { execFileSync } = require("child_process")
const began = Date.now()
let rang = 0
setTimeout(() => (rang = Date.now()), 30 * 60_000)
const send = (to, text) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(process.env.SMTP_URL), lines = ["EHLO shop", "MAIL FROM:<shop@example.com>", "RCPT TO:<" + to + ">", "DATA", "Subject: Your time\\r\\n\\r\\n" + text + "\\r\\n.", "QUIT"]
  const talk = net.connect(Number(port), hostname)
  talk.on("data", (said) => { if (/^(?:4|5)/.test(said)) reject(new Error(String(said))); if (/^\\d{3} /m.test(said)) lines.length ? talk.write(lines.shift() + "\\r\\n") : resolve(talk.end()) })
  talk.on("error", reject)
})
http.createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url, "http://x")
  if (pathname === "/mail") return send(searchParams.get("to"), searchParams.get("text")).then(() => response.end("sent"), (error) => { response.statusCode = 500; response.end(error.message) })
  response.end(JSON.stringify({ now: Date.now(), date: Number(execFileSync("date", ["+%s"])) * 1000, up: Date.now() - began, rang, setting: process.env.SHOP_NAME ?? null }))
}).listen(3000, "127.0.0.1")
`
let source: string
beforeAll(() => {
  source = mkdtempSync(join(tmpdir(), "daychain-world-"))
  writeFileSync(join(source, "server.js"), server)
})
afterAll(() => rmSync(source, { recursive: true, force: true }))

async function withShop(command: string[], use: (computer: Computer, ask: (path?: string) => Promise<any>) => Promise<void>): Promise<void> {
  const wanted = recipe({ services: [{ name: "web", command, port: 3000, ready: "/", readySeconds: 20 }] })
  const computer = await driver.create({ recipe: wanted, source, lease, approvedHosts: [] })
  try {
    await use(computer, async (path = "/") => { const text = await (await fetch(new URL(path, (await computer.open("web")).url))).text(); try { return JSON.parse(text) } catch { return text } })
  } finally { await computer.destroy() }
  expect(await leftovers(lease)).toEqual([])
}

describe.skipIf(!ready)("the world of a computer", () => {
  test("lives on another day, in every program, and time goes by for whoever waits", () => withShop(["node", "server.js"], async (computer, ask) => {
    const clock = computer.clock!
    await clock.set(() => 3 * day)
    computer.configure!("SHOP_NAME", "Barber")
    await computer.start()
    const first = await ask(), near = (at: number, away: number) => expect(Math.abs(at - Date.now() - away)).toBeLessThan(5_000)
    near(first.now, 3 * day)
    near(first.date, 3 * day)
    expect(first).toMatchObject({ rang: 0, setting: "Barber" })
    expect(await clock.programs()).toEqual([{ name: "node", why: null }])

    const away = await clock.pass(31 * 60_000)
    expect(away).toBe(3 * day + 31 * 60_000)
    const later = await ask()
    near(later.now, away)
    // What was planned for half an hour later happened then, and not when the time had all gone by.
    expect(later.rang).toBeGreaterThan(0)
    expect(Math.abs(later.rang - first.now + first.up - 30 * 60_000)).toBeLessThan(90_000)
    // A restart does not bring the true day back.
    await computer.start()
    near((await ask()).now, away)
  }))

  test("names a program that does not take the day", () => withShop(["env", "-u", "LD_PRELOAD", "node", "server.js"], async (computer) => {
    await computer.clock!.set(() => day)
    await computer.start()
    expect(await computer.clock!.programs()).toEqual([{ name: "node", why: "it does not use the C library of the system" }])
  }))

  test("keeps every mail, also after a restart, and the product cannot take one back", () => withShop(["node", "server.js"], async (computer, ask) => {
    expect(await computer.mail!()).toEqual([])
    await computer.start()
    expect(await ask("/mail?to=ana@example.com&text=Tuesday%2010:00")).toBe("sent")
    await computer.start()
    expect(await ask("/mail?to=ben@example.com&text=Tuesday%2010:30")).toBe("sent")
    const mails = (await computer.mail!()).map(readMail)
    expect(mails.map(({ to, subject, text }) => [to, subject, text])).toEqual([["ana@example.com", "Your time", "Tuesday 10:00"], ["ben@example.com", "Your time", "Tuesday 10:30"]])
  }))
})
