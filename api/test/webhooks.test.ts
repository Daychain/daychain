// Telling an address outside: signed so that others can check it, sent again when it did not arrive, and never to a place inside.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEMO, startStand, type Inner } from "./stand"
import { isOf, isPublic, reachWith, signed, type Reach } from "../src/webhooks"

const H = 3_600_000
/** As a receiver checks it, from the rules of Standard Webhooks and not with our own function. */
function checks(secret: string, headers: Record<string, string>, body: string): boolean {
  const want = new Bun.CryptoHasher("sha256", Buffer.from(secret.slice(6), "base64")).update(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`).digest("base64")
  return headers["webhook-signature"]!.split(" ").includes(`v1,${want}`)
}
test("the signature is that of Standard Webhooks", () => {
  // The example of the specification.
  const headers = signed(["whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"], "msg_p5jXN8AQM9LWM0D4loKWxJek", 1_614_265_330_000, '{"test": 2432232314}')
  expect(headers["webhook-signature"]).toBe("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=")
  expect(headers["webhook-timestamp"]).toBe("1614265330")
})
test("which events belong to a wish", () => {
  for (const [wish, type, is] of [[[], "goal.done", true], [["goal."], "goal.done", true], [["goal.*"], "goal.done", true], [["goal"], "goal.done", true], [["goal.done"], "goal.changed", false], [["go"], "goal.done", false]] as [string[], string, boolean][]) expect([wish, type, isOf(wish, type)]).toEqual([wish, type, is])
})

describe("where nothing is sent", () => {
  test("private addresses in every form", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.100.1.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "fe80::1%en0"]) expect([address, isPublic(address)]).toEqual([address, false])
    for (const address of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2a00:1450:4001::1"]) expect([address, isPublic(address)]).toEqual([address, true])
  })
  const ask = { method: "POST" as const, body: "{}", mostBytes: 1_000, timeoutMs: 2_000 }
  test("an address that is private, not https, or has a password in it", async () => {
    const reach = reachWith()
    for (const url of ["http://example.com/", "https://127.0.0.1/", "https://[::1]/", "https://2130706433/", "https://0x7f.1/", "https://user:word@example.com/", "file:///etc/passwd", "nonsense"]) await expect(reach(url, ask)).rejects.toThrow()
  })
  test("a name with one private address among public ones, and a name that becomes private", async () => {
    const mixed = reachWith({ find: async () => [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.5", family: 4 }] })
    await expect(mixed("https://hooks.example.com/", ask)).rejects.toThrow("private network")
    // It is looked up once for each message. The one that was checked is the one that is used, so a second answer is never asked for.
    let asked = 0
    const turning = reachWith({ find: async () => { asked++; return [{ address: asked === 1 ? "10.0.0.5" : "8.8.8.8", family: 4 }] } })
    await expect(turning("https://hooks.example.com/", ask)).rejects.toThrow("private network")
    expect(asked).toBe(1)
  })
})

describe("over a real line", () => {
  const folder = mkdtempSync(join(tmpdir(), "dcw-")), key = join(folder, "key.pem"), cert = join(folder, "cert.pem"), got: { headers: Headers; body: string }[] = []
  let server: ReturnType<typeof Bun.serve>, reach: Reach, looked = 0
  beforeAll(() => {
    const made = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=hooks.example.test", "-addext", "subjectAltName=DNS:hooks.example.test"])
    if (!made.success) throw new Error(made.stderr.toString())
    const answer = async (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url)
      got.push({ headers: request.headers, body: await request.text() })
      return pathname === "/away" ? new Response(null, { status: 302, headers: { location: "https://hooks.example.test/other" } }) : pathname === "/long" ? new Response("x".repeat(50_000)) : pathname === "/never" ? new Promise(() => {}) : new Response("Thank you", { status: 202 })
    }
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: readFileSync(key), cert: readFileSync(cert) }, fetch: answer })
    reach = reachWith({ allowed: [`hooks.example.test:${server.port}`], ca: readFileSync(cert, "utf8"), find: async () => { looked++; return [{ address: "127.0.0.1", family: 4 }] } })
  })
  afterAll(async () => { await server.stop(true); rmSync(folder, { recursive: true, force: true }) })
  const send = (path: string, over: object = {}): ReturnType<Reach> => reach(`https://hooks.example.test:${server.port}${path}`, { method: "POST", headers: { "webhook-id": "msg_1" }, body: '{"a":1}', mostBytes: 1_000, timeoutMs: 1_000, ...over })
  test("the message arrives with its headers, at the address that was looked up once", async () => {
    expect(await send("/")).toMatchObject({ status: 202, body: "Thank you" })
    expect(looked).toBe(1)
    expect([got[0]!.body, got[0]!.headers.get("webhook-id"), got[0]!.headers.get("host")]).toEqual(['{"a":1}', "msg_1", `hooks.example.test:${server.port}`])
  })
  test("no other address is followed, and what is too long or too slow is cut off", async () => {
    got.length = 0
    expect((await send("/away")).status).toBe(302)
    expect(got).toHaveLength(1)
    await expect(send("/long")).rejects.toThrow("more than 1000 bytes")
    await expect(send("/never", { timeoutMs: 300 })).rejects.toThrow("did not answer")
  })
  test("a certificate that nobody vouches for is refused", async () => {
    const strange = reachWith({ allowed: [`hooks.example.test:${server.port}`], find: async () => [{ address: "127.0.0.1", family: 4 }] })
    await expect(strange(`https://hooks.example.test:${server.port}/`, { method: "POST", body: "{}", mostBytes: 100, timeoutMs: 1_000 })).rejects.toThrow("could not be reached")
  })
})

describe("in a factory", () => {
  let s: Inner, ahead = 0, answer: () => { status: number; body: string } = () => ({ status: 200, body: "" })
  const sent: { url: string; headers: Record<string, string>; body: string }[] = []
  beforeAll(async () => {
    s = await startStand({ now: () => Date.now() + ahead, reach: async (url, o) => { sent.push({ url, headers: o.headers!, body: o.body! }); const { status, body } = answer(); if (!status) throw Object.assign(new Error("It broke."), {}); return { status, body, headers: new Headers() } } })
  }, 60_000)
  afterAll(() => s.stop())
  const until = async (is: () => boolean | Promise<boolean>): Promise<void> => { for (const end = Date.now() + 5_000; !(await is());) { if (Date.now() > end) throw new Error("It never came to that."); await Bun.sleep(10) } }
  const create = async (input: object): Promise<{ webhook: { id: string; state: string }; secret: string }> => { const asked = await s.as("owner").any("webhooks.create", input); if (asked.got !== "ask") throw new Error(JSON.stringify(asked)); return (await s.settle(asked.ask.code)).result as never }
  let id = "", secret = ""

  test("an owner says yes to it with a proof, and the key is shown once", async () => {
    const made = await create({ url: "https://hooks.example.com/daychain", types: ["program.", "ask."] })
    id = made.webhook.id; secret = made.secret
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/)
    expect(JSON.stringify(await s.as("owner").call("webhooks.list", {}))).not.toContain(secret)
    const asks = await s.as("owner").call("asks.list", { state: "all" })
    expect(JSON.stringify(asks)).not.toContain(secret)
    // The key is with the secrets of the service, and not in the record of the calls.
    expect([...s.secrets.values()]).toContain(secret)
    expect(readFileSync(join(s.home, "service", "api.db")).includes(secret)).toBe(false)
  })
  test("what happens is sent with a signature, and without the texts of agents and people", async () => {
    sent.length = 0
    await s.programOf("owner", {})
    await until(async () => (await s.as("owner").call("webhooks.deliveries", { webhook: id })).items.some(item => item.type === "program.joined" && item.state === "done"))
    const joined = sent.find(one => JSON.parse(one.body).type === "program.joined")!
    expect(checks(secret, joined.headers, joined.body)).toBe(true)
    expect(Object.keys(JSON.parse(joined.body).data).sort()).toEqual(["id", "mark", "project"])
    expect(joined.body).not.toContain("Test program")
    expect(s.outside.length).toBeGreaterThan(0)
    expect(s.outside[0]).toMatchObject({ host: "hooks.example.com" })
  })
  test("what did not arrive is tried again after a while, also after a restart, and with the same number", async () => {
    sent.length = 0
    answer = () => ({ status: 503, body: "Not now" })
    await s.programOf("owner", {})
    const waits = async (tries: number): Promise<boolean> => (await s.as("owner").call("webhooks.deliveries", { webhook: id })).items.some(item => item.type === "program.joined" && item.tries === tries && item.state === "waits")
    await until(() => waits(1))
    await s.again()
    ahead += 60_000
    // The next try is looked for at the start of the service.
    await s.again()
    await until(() => waits(2))
    ahead += H
    await s.again()
    await until(() => waits(3))
    // Once can happen to anybody. After three times somebody should look.
    expect((await s.as("owner").call("webhooks.list", {})).items[0]).toMatchObject({ state: "failing" })
    answer = () => ({ status: 200, body: "" })
    ahead += H
    await s.again()
    await until(async () => (await s.as("owner").call("webhooks.deliveries", { webhook: id })).items.every(item => item.state === "done"))
    const joined = sent.filter(one => JSON.parse(one.body).type === "program.joined")
    expect(joined).toHaveLength(4)
    expect(new Set(joined.map(one => one.headers["webhook-id"])).size).toBe(1)
    expect((await s.as("owner").call("webhooks.list", {})).items[0]).toMatchObject({ state: "on" })
  })
  test("a new key works at once, and the old one for a day more", async () => {
    const asked = await s.as("owner").any("webhooks.renew", { webhook: id })
    if (asked.got !== "ask") throw new Error(JSON.stringify(asked))
    const fresh = ((await s.settle(asked.ask.code)).result as { secret: string }).secret
    sent.length = 0
    await s.as("owner").call("webhooks.test", { webhook: id })
    expect([checks(secret, sent[0]!.headers, sent[0]!.body), checks(fresh, sent[0]!.headers, sent[0]!.body)]).toEqual([true, true])
    ahead += 25 * H
    sent.length = 0
    await s.as("owner").call("webhooks.test", { webhook: id })
    expect([checks(secret, sent[0]!.headers, sent[0]!.body), checks(fresh, sent[0]!.headers, sent[0]!.body)]).toEqual([false, true])
  })
  test("somebody who answers 410 is never told again", async () => {
    answer = () => ({ status: 410, body: "" })
    await s.programOf("owner", {})
    await until(async () => (await s.as("owner").call("webhooks.list", {})).items[0]!.state === "off")
    await Bun.sleep(50)
    sent.length = 0
    await s.programOf("owner", {})
    await Bun.sleep(100)
    expect(sent).toHaveLength(0)
    answer = () => ({ status: 200, body: "" })
  })
  test("another address is a new yes, a narrower one is not", async () => {
    expect((await s.as("owner").any("webhooks.change", { webhook: id, types: ["program.joined"] })).got).toBe("data")
    expect((await s.as("owner").any("webhooks.change", { webhook: id, url: "https://other.example.com/" })).got).toBe("ask")
    expect(await s.as("owner").any("webhooks.create", { url: "http://hooks.example.com/" })).toMatchObject({ got: "problem", problem: { code: "wrong", at: "url" } })
    expect(await s.as("owner").any("webhooks.create", { url: "https://hooks.example.com/", types: ["nonsense."] })).toMatchObject({ got: "problem", problem: { code: "wrong" } })
    expect((await s.as("owner").any("webhooks.create", { url: "https://hooks.example.com/", projects: [DEMO], full: true })) as any).toMatchObject({ got: "ask", ask: { does: expect.arrayContaining([expect.stringContaining("whole text")]) } })
  })
  test("one that is taken away has no key and no messages any more", async () => {
    await s.as("owner").call("webhooks.remove", { webhook: id })
    expect((await s.as("owner").call("webhooks.list", {})).items).toEqual([])
    expect([...s.secrets.keys()].filter(name => name.includes(id))).toEqual([])
  })
})
