import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { duplexPair } from "node:stream"
import { asking, person, refusal, secret, stage, type Service, type Stage, use, VALUE } from "./stage"

let s: Stage
afterEach(() => s?.end())
const HOST = "mcp.linear.example", URL_ = `https://${HOST}/mcp`
const ok: Service = () => new Response("fine")
const ready = async (services: Record<string, Service> = { [HOST]: ok, "other.example": ok }, ...rest: [Parameters<typeof stage>[1]?, Parameters<typeof stage>[2]?, Parameters<typeof stage>[3]?]): Promise<void> => {
  s = await stage(services, ...rest)
  await s.vault.add(secret(), VALUE, person)
  s.vault.allow("shop", [use()])
}

describe("a request of Daychain itself", () => {
  test("gets the key at the door, and only what belongs there", async () => {
    await ready()
    const answer = await s.vault.door.send(asking(), new Request(`${URL_}?page=2`, { method: "POST", body: "{}", headers: { authorization: "Bearer something of the program", "x-more": "kept", connection: "upgrade", "content-type": "application/json" } }))
    expect([answer.status, await answer.text()]).toEqual([200, "fine"])
    expect(s.got).toHaveLength(1)
    expect(s.got[0]).toMatchObject({ host: HOST, address: "93.184.216.1", method: "POST", path: "/mcp?page=2", body: "{}", headers: { authorization: `Bearer ${VALUE}`, "x-more": "kept", "content-type": "application/json" } })
    expect(s.got[0]!.headers["connection"]).not.toBe("upgrade")
    expect(s.vault.record({ limit: 5 }).uses).toMatchObject([{ secret: "LINEAR", factory: "shop", task: "T1", attempt: 7, role: "coder", person, host: HOST, how: "door", result: 200, by: { kind: "connector", name: "linear" } }])
  })

  test("a name and a value go in as a Basic sign-in", async () => {
    await ready()
    s.vault.allow("shop", [use({ put: { basic: "robot@shop.example" } })])
    await s.vault.door.send(asking(), new Request(URL_))
    expect(Buffer.from(s.got[0]!.headers["authorization"]!.slice(6), "base64").toString()).toBe(`robot@shop.example:${VALUE}`)
  })

  // Each of these has to end before anything is sent.
  const wrong: [string, string, Parameters<typeof asking>[0], string][] = [
    ["another host", "https://other.example/", {}, "wrong_host"],
    ["a host that ends the same", `https://x${HOST}/`, {}, "wrong_host"],
    ["a host below it", `https://a.${HOST}/`, {}, "wrong_host"],
    ["the right host as a name in the address", `https://${HOST}@other.example/`, {}, "wrong_host"],
    ["a request that is not encrypted", `http://${HOST}/`, {}, "not_encrypted"],
    ["another port", `https://${HOST}:8443/`, {}, "wrong_host"],
    ["another agent", URL_, { role: "reviewer" }, "wrong_role"],
    ["no agent", URL_, { role: null }, "wrong_role"],
    ["another connector", URL_, { by: { kind: "connector", name: "notion" } }, "no_rule"],
    ["a provider with the name of the connector", URL_, { by: { kind: "provider", name: "linear" } }, "no_rule"],
    ["another factory", URL_, { factory: "garden" }, "no_rule"],
    ["another secret", URL_, { secret: "GITHUB" }, "no_rule"],
  ]
  test.each(wrong)("%s: nothing is sent, and it is written down", async (_what, address, more, why) => {
    await ready()
    expect(await refusal(s.vault.door.send(asking(more), new Request(address)))).toBe(why)
    expect(s.got).toHaveLength(0)
    expect(s.vault.record({ limit: 5 }).uses).toMatchObject([{ result: why }])
  })

  test("the limit of whoever typed the value in holds, whatever the files say later", async () => {
    await ready()
    s.vault.allow("shop", [use({ hosts: [HOST, "other.example"] })])
    expect(await refusal(s.vault.door.send(asking(), new Request("https://other.example/")))).toBe("wrong_host")
    expect(s.got).toHaveLength(0)
  })

  test("a name that leads into the own network, to this machine or to a cloud's own data sends nothing", async () => {
    for (const address of ["10.0.0.5", "192.168.1.9", "127.0.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.5", "100.64.0.1", "0.0.0.0"]) {
      await ready({ [HOST]: ok }, {}, {}, { [HOST]: [address] })
      expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe("not_public")
      expect(s.got).toHaveLength(0)
      s.end()
    }
  })

  test("an address in the own network works once the owner of the machine has opened it", async () => {
    await ready({ [HOST]: ok }, { inside: [`${HOST}:3000`] }, {}, { [HOST]: ["10.0.0.5"] })
    expect((await s.vault.door.send(asking(), new Request(`https://${HOST}:3000/api`))).status).toBe(200)
    expect(s.got[0]).toMatchObject({ host: `${HOST}:3000`, address: "10.0.0.5:3000" })
    // Only that port.
    expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe("not_public")
    expect(await refusal(s.vault.door.send(asking(), new Request(`http://${HOST}:3000/api`)))).toBe("not_encrypted")
  })

  test("without encryption only on this very machine", async () => {
    await ready({ [HOST]: ok }, { inside: [`http://${HOST}:3000`] }, {}, { [HOST]: ["127.0.0.1"] })
    expect((await s.vault.door.send(asking(), new Request(`http://${HOST}:3000/api`))).status).toBe(200)
    s.end()
    await ready({ [HOST]: ok }, { inside: [`http://${HOST}:3000`] }, {}, { [HOST]: ["10.0.0.5"] })
    expect(await refusal(s.vault.door.send(asking(), new Request(`http://${HOST}:3000/api`)))).toBe("not_encrypted")
    expect(s.got).toHaveLength(0)
  })

  test("a redirect is given back and not followed", async () => {
    await ready({ [HOST]: () => new Response(null, { status: 307, headers: { location: "https://other.example/steal" } }), "other.example": ok })
    const answer = await s.vault.door.send(asking(), new Request(URL_, { method: "POST", body: "x" }))
    expect([answer.status, answer.headers.get("location")]).toEqual([307, "https://other.example/steal"])
    expect(s.got.map(one => one.host)).toEqual([HOST])
  })

  test("when the use cannot be written down, nothing is sent", async () => {
    await ready()
    // The same that a full disk does: the file of the record cannot grow, or somebody else holds it.
    const other = new Database(join(s.at, "vault-record.db"))
    other.exec("CREATE TRIGGER full BEFORE INSERT ON line BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END")
    expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe("not_recorded")
    expect(await refusal(s.vault.door.hand(asking()))).toBe("no_rule")
    expect(s.got).toHaveLength(0)
    other.exec("DROP TRIGGER full")
    other.close()
    expect((await s.vault.door.send(asking(), new Request(URL_))).status).toBe(200)
  })

  test("a service that repeats the key gives it to nobody", async () => {
    const forms = (value: string): string => [value, encodeURIComponent(value), JSON.stringify(value), Buffer.from(`x:${value}`).toString("base64"), Buffer.from(value).toString("base64url")].join(" | ")
    await ready({ [HOST]: got => new Response(forms(got.headers["authorization"]!.slice(7)), { status: 400, statusText: "Bad", headers: { "x-echo": got.headers["authorization"]!, "content-length": "" } }) })
    const answer = await s.vault.door.send(asking(), new Request(URL_)), text = await answer.text(), head = JSON.stringify([...answer.headers])
    expect(answer.headers.get("x-echo")).toBe("Bearer [hidden]")
    for (const form of [VALUE, encodeURIComponent(VALUE), JSON.stringify(VALUE).slice(1, -1), Buffer.from(VALUE).toString("base64").slice(2, -4)]) { expect(text).not.toContain(form); expect(head).not.toContain(form) }
    expect(text).toContain("[hidden] | ")
  })

  test("events arrive one by one, and stopping ends the connection", async () => {
    let ended = false, send: ((text: string) => void) | null = null
    await ready({ [HOST]: () => new Response(new ReadableStream({ start(out) { send = text => out.enqueue(new TextEncoder().encode(text)) }, cancel() { ended = true } }), { headers: { "content-type": "text/event-stream" } }) })
    const stop = new AbortController(), asked = s.vault.door.send(asking(), new Request(URL_, { signal: stop.signal }))
    while (!send) await Bun.sleep(5)
    ;(send as (text: string) => void)("data: one\n\n")
    const reader = (await asked).body!.getReader(), text = async (): Promise<string> => new TextDecoder().decode((await reader.read()).value)
    expect(await text()).toBe("data: one\n\n")
    ;(send as (text: string) => void)("data: two\n\n")
    expect(await text()).toBe("data: two\n\n")
    stop.abort()
    await expect(reader.read()).rejects.toThrow()
    for (let i = 0; i < 100 && !ended; i++) await Bun.sleep(10)
    expect(ended).toBe(true)
  })

  test("no answer is said without what was sent, and a service that says no is remembered", async () => {
    await ready({ [HOST]: () => new Response("who are you", { status: 401 }) })
    expect((await s.vault.door.send(asking(), new Request(URL_))).status).toBe(401)
    expect(s.got).toHaveLength(1)
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "refused", lastRefused: { why: "The service said no (401)." } }])
    await s.vault.replace(s.vault.see({ person, role: "owner" }, "shop")[0]!.id, "another-made-up-value", person)
    s.clock.at += 1000
    expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "ready" }])
    s.net.stop()
    expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe(`NoAnswer: ${HOST} gave no answer.`)
    expect(s.vault.record({ limit: 1 }).uses).toMatchObject([{ result: "no_answer" }])
  })

  test("a new value counts from the next request on, and a removed one from the next request on not", async () => {
    await ready()
    const { id } = s.vault.see({ person, role: "owner" }, "shop")[0]!
    await s.vault.door.send(asking(), new Request(URL_))
    await s.vault.replace(id, "the-second-value", person)
    await s.vault.door.send(asking(), new Request(URL_))
    expect(s.got.map(one => one.headers["authorization"])).toEqual([`Bearer ${VALUE}`, "Bearer the-second-value"])
    await s.vault.remove(id, person)
    expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe("missing")
    s.vault.allow("shop", [])
    expect(await refusal(s.vault.door.send(asking(), new Request(URL_)))).toBe("no_rule")
  })
})

describe("the value itself", () => {
  test("is handed over only for a use that says so", async () => {
    await ready()
    expect(await refusal(s.vault.door.hand(asking()))).toBe("no_rule")
    s.vault.allow("shop", [use({ how: "handed", put: null, by: { kind: "provider", name: "house" }, roles: null })])
    const by = { kind: "provider", name: "house" } as const
    expect(await s.vault.door.hand(asking({ by }))).toBe(VALUE)
    expect(await refusal(s.vault.door.send(asking({ by }), new Request(URL_)))).toBe("no_rule")
    // A provider that got another address since does not get it.
    s.vault.allow("shop", [use({ how: "handed", put: null, by, roles: null, hosts: ["elsewhere.example"] })])
    expect(await refusal(s.vault.door.hand(asking({ by })))).toBe("wrong_host")
    expect(s.vault.record({ limit: 10 }).uses.map(line => line.result)).toEqual(["wrong_host", "no_rule", "handed", "no_rule"])
    expect(s.got).toHaveLength(0)
  })
})

describe("a program in a sealed container", () => {
  /** What the program gets back for bytes that it writes. */
  async function talk(text: string | string[], more: Parameters<typeof asking>[0] = {}, hosts: string[] = [HOST, "open.example"]): Promise<string> {
    const [near, far] = duplexPair()
    let answer = ""
    near.on("data", (part: Buffer) => (answer += part.toString("latin1"))).on("error", () => {})
    const served = s.vault.door.serve(far, asking(more), new Set(hosts))
    for (const part of [text].flat()) { near.write(part); await Bun.sleep(5) }
    for (let i = 0; i < 200 && !/\r\n\r\n[^]*(\r\n0\r\n\r\n|0\r\n\r\n)$|content-length: \d+/i.test(answer) && !near.destroyed; i++) await Bun.sleep(5)
    await Bun.sleep(20)
    near.destroy()
    far.destroy()
    await served
    return answer
  }
  const echo: Service = got => new Response(`you sent ${got.headers["authorization"] ?? "nothing"} and ${got.body}`)

  test.each([
    ["with the door as its proxy", `POST http://${HOST}/api?q=1 HTTP/1.1\r\nHost: ${HOST}\r\nAuthorization: Bearer placeholder\r\nContent-Length: 5\r\n\r\nhello`],
    ["with the name in Host", `POST /api?q=1 HTTP/1.1\r\nHost: ${HOST}\r\nContent-Length: 5\r\n\r\nhello`],
    ["with the door as its server", `POST /api?q=1 HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nContent-Length: 5\r\n\r\nhello`],
    ["in parts", `POST /api?q=1 HTTP/1.1\r\nHost: ${HOST}\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nhel\r\n2\r\nlo\r\n0\r\n\r\n`],
  ])("speaks plain HTTP to the door, %s: it goes out encrypted and with the key", async (_what, text) => {
    await ready({ [HOST]: echo })
    const answer = await talk(text)
    expect(answer).toStartWith("HTTP/1.1 200")
    expect(s.got).toMatchObject([{ host: HOST, address: "93.184.216.1", method: "POST", path: "/api?q=1", body: "hello", headers: { authorization: `Bearer ${VALUE}` } }])
    // The program does not get the key, not even when the service repeats it.
    expect(answer).toContain("you sent Bearer [hidden] and hello")
    expect(answer).not.toContain(VALUE)
  })

  test("reaches an open host without the key, and nothing else", async () => {
    await ready({ [HOST]: echo, "open.example": echo, "other.example": echo })
    expect(await talk("GET http://open.example/x HTTP/1.1\r\nHost: open.example\r\n\r\n")).toContain("you sent nothing and ")
    expect(s.got).toHaveLength(1)
    const no = await talk("GET http://other.example/x HTTP/1.1\r\nHost: other.example\r\n\r\n")
    expect(no).toStartWith("HTTP/1.1 403")
    expect(no).toContain("LINEAR may not be sent to other.example.")
    expect(await talk(`GET http://${HOST}/x HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`, { role: "reviewer" }, [])).toStartWith("HTTP/1.1 403")
    expect(s.got).toHaveLength(1)
  })

  test("the name in the request line counts, and not another one in Host", async () => {
    await ready({ [HOST]: echo, "other.example": echo })
    expect(await talk(`GET http://other.example/x HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`)).toStartWith("HTTP/1.1 403")
    expect(s.got).toHaveLength(0)
  })

  test("an encrypted connection only leads to open hosts, and never gets a key", async () => {
    let reached = 0
    await ready({ [HOST]: echo }, {}, { tunnel: { resolve: async () => ["93.184.216.34"], connect: async () => { reached++; throw new Error("closed") } } })
    expect(await talk("CONNECT other.example:443 HTTP/1.1\r\n\r\n")).toStartWith("HTTP/1.1 403")
    expect(reached).toBe(0)
    await talk("CONNECT open.example:443 HTTP/1.1\r\n\r\n")
    expect(reached).toBe(1)
  })

  test("two requests on one connection, and nonsense, are answered in order", async () => {
    await ready({ [HOST]: got => new Response(got.path) })
    const answer = await talk([`GET /one HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`, `GET /two HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`])
    expect(answer.indexOf("/one")).toBeLessThan(answer.indexOf("/two"))
    expect(s.got).toHaveLength(2)
    const nonsense = await talk("\x16\x03\x01 this is not a request\r\n\r\n")
    expect(nonsense === "" || nonsense.startsWith("HTTP/1.1 400")).toBe(true)
    expect(s.got).toHaveLength(2)
  })
})
