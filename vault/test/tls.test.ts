// The door against real connections: encrypted, and through a proxy. The certificates are made here
// with openssl, for made-up names, and are gone afterwards.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { internet, type Outside } from "../src/outside"
import { asking, person, refusal, secret, stage, use, VALUE } from "./stage"
import { inText } from "./traces"

const HOST = "mcp.linear.example", OTHER = "other.example"
const openssl = Bun.which("openssl"), folder = mkdtempSync(join(tmpdir(), "daychain-tls-"))
const text = (file: string): string => readFileSync(join(folder, file), "utf8")
const run = (...words: string[]): void => { const done = Bun.spawnSync([openssl!, ...words], { cwd: folder, stderr: "pipe" }); if (!done.success) throw new Error(done.stderr.toString()) }
beforeAll(() => {
  if (!openssl) return
  const curve = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"]
  for (const ca of ["trusted", "strange"]) run("req", "-x509", ...curve, "-keyout", `${ca}.key`, "-out", `${ca}.pem`, "-days", "2", "-subj", `/CN=Made up ${ca}`)
  for (const [name, host, ca] of [["right", HOST, "trusted"], ["wrong", OTHER, "trusted"], ["strange-right", HOST, "strange"]] as const) {
    run("req", ...curve, "-keyout", `${name}-server.key`, "-out", "asked.csr", "-subj", `/CN=${host}`)
    writeFileSync(join(folder, "names"), `subjectAltName=DNS:${host}`)
    run("x509", "-req", "-in", "asked.csr", "-CA", `${ca}.pem`, "-CAkey", `${ca}.key`, "-CAcreateserial", "-out", `${name}-server.pem`, "-days", "2", "-extfile", "names")
  }
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

test.skipIf(!openssl).each([["right", "200"], ["wrong", "certificate"], ["strange-right", "certificate"]])("a server with the %s certificate: %s", async (name, end) => {
  const got: string[] = []
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: text(`${name}-server.key`), cert: text(`${name}-server.pem`) }, fetch: request => { got.push(`${request.headers.get("host")} ${request.headers.get("authorization")}`); return new Response("fine") } })
  let asked = 0
  const outside: Outside = {
    // A name that leads somewhere else a moment later. It is looked up once, and that address is used.
    resolve: async () => (asked++ ? ["10.0.0.5"] : ["93.184.216.34"]),
    fetch: (address, init) => { expect(new URL(address).host).toBe("93.184.216.34"); return fetch(`https://127.0.0.1:${server.port}/`, { ...init, tls: { ...(init.tls as object), ca: text("trusted.pem") } } as BunFetchRequestInit) },
  }
  const s = await stage({}, {}, { outside }), was = process.env["NODE_TLS_REJECT_UNAUTHORIZED"]
  // A setting that some people have on their machine switches the check off for everything else.
  process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = "0"
  try {
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("shop", [use()])
    const sent = s.vault.door.send(asking(), new Request(`https://${HOST}/`))
    if (end === "200") { expect((await sent).status).toBe(200); expect(got).toEqual([`${HOST} Bearer ${VALUE}`]) }
    else { expect(await refusal(sent)).toContain(`NoAnswer: The certificate of ${HOST} is not in order`); expect(got).toEqual([]) }
    expect(asked).toBe(1)
  } finally {
    if (was === undefined) delete process.env["NODE_TLS_REJECT_UNAUTHORIZED"]; else process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = was
    s.end()
    server.stop(true)
  }
})

/** Runs with a proxy in the environment, as in many companies. It writes down all that it can read. */
async function behindProxy(work: (read: () => string) => Promise<void>): Promise<void> {
  let read = ""
  const proxy = createServer(client => client.once("data", (first: Buffer) => {
    read += first.toString("latin1")
    const to = /^CONNECT \S+ HTTP/.test(first.toString("latin1")) ? connect(tunnelTo, "127.0.0.1") : null
    if (!to) return void client.end("HTTP/1.1 200 OK\r\ncontent-length: 5\r\n\r\nproxy")
    to.on("connect", () => { client.write("HTTP/1.1 200 Connection established\r\n\r\n"); client.on("data", (more: Buffer) => { read += more.toString("latin1") }); client.pipe(to).pipe(client) })
    for (const side of [client, to]) side.on("error", () => {})
  }))
  await new Promise<void>(done => proxy.listen(0, "127.0.0.1", done))
  const names = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "NO_PROXY", "no_proxy"], was = names.map(name => process.env[name])
  for (const name of names) if (/^no/i.test(name)) delete process.env[name]; else process.env[name] = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  try { await work(() => read) } finally {
    for (const [i, name] of names.entries()) if (was[i] === undefined) delete process.env[name]; else process.env[name] = was[i]
    proxy.close()
  }
}
let tunnelTo = 0

test.skipIf(!openssl).each([["right", true], ["wrong", false]])("a proxy passes an encrypted connection on and reads nothing of it, with the %s certificate at its end", async (name, fits) => {
  let got = 0
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: text(`${name}-server.key`), cert: text(`${name}-server.pem`) }, fetch: () => { got++; return new Response("fine") } })
  tunnelTo = server.port!
  const s = await stage({}, {}, { outside: { resolve: async () => ["93.184.216.34"], fetch: (address, init) => fetch(address, { ...init, tls: { ...(init.tls as object), ca: text("trusted.pem") } } as BunFetchRequestInit) } })
  try {
    await s.vault.add(secret(), VALUE, person)
    s.vault.allow("shop", [use()])
    await behindProxy(async read => {
      const sent = await refusal(s.vault.door.send(asking(), new Request(`https://${HOST}/issues-of-the-shop`)))
      expect([sent === "sent", got]).toEqual([fits, fits ? 1 : 0])
      expect(read()).toContain("CONNECT 93.184.216.34:443")
      expect(inText(read(), { value: VALUE, path: "/issues-of-the-shop" })).toEqual([])
    })
  } finally { s.end(); server.stop(true) }
})

test("a request to this machine without encryption never goes to a proxy", async () => {
  const got: (string | null)[] = [], server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: request => { got.push(request.headers.get("authorization")); return new Response("fine") } })
  const s = await stage({}, { inside: [`http://127.0.0.1:${server.port}`] }, { outside: internet })
  try {
    await s.vault.add(secret({ hosts: ["127.0.0.1"] }), VALUE, person)
    s.vault.allow("shop", [use({ hosts: ["127.0.0.1"] })])
    await behindProxy(async read => {
      expect(await (await s.vault.door.send(asking(), new Request(`http://127.0.0.1:${server.port}/`))).text()).toBe("fine")
      expect(got).toEqual([`Bearer ${VALUE}`])
      expect(read()).toBe("")
    })
  } finally { s.end(); server.stop(true) }
})
