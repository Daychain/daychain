import { expect, test } from "bun:test"
import { lineTransport } from "../../src/connect/line"
import { atMost, plainSend } from "../../src/connect/send"
import { Trouble } from "../../src/connect/trouble"

type Went = { to: string; host: string | null; name: string | undefined; redirect: string | undefined }
/** A network that is only a list of names. */
const net = (names: Record<string, string[]>, inside: string[] = []) => {
  const went: Went[] = []
  return { went, ways: { inside, find: async (host: string) => { if (!names[host]) throw new Error(); return names[host] }, fetch: async (url: URL, init: any) => { went.push({ to: url.href, host: new Headers(init.headers).get("host"), name: init.tls?.serverName, redirect: init.redirect }); return new Response("ok") } } }
}
const why = async (work: Promise<unknown>) => { try { await work; return "sent" } catch (error) { return error instanceof Trouble ? `${error.why} ${error.reached}: ${error.message}` : String(error) } }

test("a request goes to the address that was checked, under the name of the service", async () => {
  const { went, ways } = net({ "mcp.example.com": ["2606:4700::1111", "93.184.216.34"] })
  await plainSend(["mcp.example.com"], ways)(new Request("https://mcp.example.com/mcp?a=1", { method: "POST", body: "{}", headers: { host: "else.example.com" } }))
  expect(went).toEqual([{ to: "https://93.184.216.34/mcp?a=1", host: "mcp.example.com", name: "mcp.example.com", redirect: "manual" }])
})

test("nothing goes to another host, without encryption, or into a private network", async () => {
  const { went, ways } = net({ "a.example.com": ["93.184.216.34"], "b.example.com": ["93.184.216.34"], "a.example.com.evil.example": ["93.184.216.34"], "inside.example.com": ["10.0.0.5"], "mixed.example.com": ["127.0.0.1", "169.254.169.254", "::1", "::ffff:10.0.0.1"] }), send = plainSend(["a.example.com", "inside.example.com", "mixed.example.com", "nobody.example.com", "127.0.0.1", "[::1]", "169.254.169.254"], ways)
  for (const url of ["https://b.example.com/", "https://a.example.com.evil.example/", "http://a.example.com/", "https://a.example.com:8443/", "https://inside.example.com/", "https://mixed.example.com/", "https://nobody.example.com/", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest", "https://2130706433/"]) {
    expect(await why(send(new Request(url)))).toStartWith("refused no: Nothing was sent:")
  }
  expect(await why(send(new Request("https://A.example.com/")))).toBe("sent")
  expect(went).toHaveLength(1)
})

test("what the owner of the machine has opened is reached, and only that", async () => {
  const { went, ways } = net({ "grafana.house.example": ["10.0.0.5"], "nas.house.example": ["10.0.0.6"] }, ["grafana.house.example:3000", "http://127.0.0.1:3000", "http://nas.house.example"]), send = plainSend(["grafana.house.example", "127.0.0.1", "nas.house.example"], ways)
  expect(await why(send(new Request("https://grafana.house.example:3000/api")))).toBe("sent")
  expect(await why(send(new Request("http://127.0.0.1:3000/")))).toBe("sent")
  for (const url of ["https://grafana.house.example/", "http://grafana.house.example:3000/", "http://127.0.0.1:3001/", "http://nas.house.example/"]) expect(await why(send(new Request(url)))).toStartWith("refused no")
  expect(went.map(one => one.to)).toEqual(["https://10.0.0.5:3000/api", "http://127.0.0.1:3000/"])
})

test("a redirect is given back and not followed", async () => {
  let asked = 0
  await using server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { asked++; return Response.redirect("http://127.0.0.1:1/else", 307) } })
  const response = await plainSend(["127.0.0.1"], { inside: [`http://127.0.0.1:${server.port}`] })(new Request(`http://127.0.0.1:${server.port}/`))
  expect(response.status).toBe(307)
  expect(asked).toBe(1)
})

test("an answer ends at its size", async () => {
  expect(await atMost(new Response("12345"), 5, () => new Error("too much")).text()).toBe("12345")
  await expect(atMost(new Response("123456"), 5, () => new Error("too much")).text()).rejects.toThrow("too much")
  let ended = 0
  await atMost(new Response("x"), 5, () => new Error(), () => { ended++ }).text()
  expect(ended).toBe(1)
})

// ── A program ──

/** The two ends of a program that is only two streams. */
const program = () => {
  const out = new TransformStream<Uint8Array, Uint8Array>(), into = new TransformStream<Uint8Array, Uint8Array>(), writer = out.writable.getWriter(), encoder = new TextEncoder()
  return { line: { input: into.writable, output: out.readable }, reads: into.readable, says: (text: string) => writer.write(encoder.encode(text)).catch(() => {}), ends: () => writer.close().catch(() => {}) }
}
const heard = (transport: ReturnType<typeof lineTransport>) => { const got: unknown[] = []; let closed = 0; transport.onmessage = message => { got.push(message) }; transport.onclose = () => { closed++ }; return { got, closed: () => closed } }

test("messages come one on a line, however they are cut", async () => {
  const { line, says } = program(), transport = lineTransport(line, 10_000), { got } = heard(transport)
  await transport.start()
  const bytes = JSON.stringify({ jsonrpc: "2.0", id: 1, result: { text: "Grüße" } })
  await says("Welcome to my server!\n\n"); await says(bytes.slice(0, 20)); await says(`${bytes.slice(20)}\r\n${bytes}\n`)
  await Bun.sleep(10)
  expect(got).toEqual([JSON.parse(bytes), JSON.parse(bytes)])
  await transport.close()
  expect(transport.fault).toBeNull()
  await expect(transport.send({})).rejects.toThrow("has ended")
})

test("a program that floods, speaks something else or ends is let go", async () => {
  const run = async (most: number, act: (made: ReturnType<typeof program>) => Promise<unknown>) => { const made = program(), transport = lineTransport(made.line, most), { closed } = heard(transport); await transport.start(); await act(made); await Bun.sleep(10); expect(closed()).toBe(1); return transport.fault?.why }
  expect(await run(1_000, async ({ says }) => { for (let i = 0; i < 20; i++) void says("x".repeat(100)) })).toBe("too_large")
  expect(await run(1_000_000, async ({ says }) => void says("hello\n".repeat(200)))).toBe("not_mcp")
  expect(await run(1_000_000, async ({ says }) => void says('[1]\n{"jsonrpc":"1.0"}\nnull\n'.repeat(60)))).toBe("not_mcp")
  expect(await run(1_000, async ({ ends }) => ends())).toBe("no_answer")
})
