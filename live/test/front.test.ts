// The front with real connections on this machine: it holds, switches, counts and
// passes streams on, and it believes nothing that a visitor says about himself.

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import type { FrontRoute } from "../contract"
import { frontAt } from "../src/front/client"
import { openGate } from "../src/front/gate"
import { trialComputer } from "../src/trial"
import { wordDigest } from "../src/words"

const ends: (() => unknown)[] = []
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end() })

function product(says: string, more: (request: Request) => Response | null | Promise<Response | null> = () => null) {
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 0,
    fetch: async (request, server) => (new URL(request.url).pathname === "/talk" && server.upgrade(request) ? undefined : ((await more(request)) ?? new Response(says))) as Response,
    websocket: { message(socket, text) { socket.send(`${says} heard ${text}`) } },
  })
  ends.push(() => server.stop(true))
  return { address: "127.0.0.1", port: server.port! }
}
async function front(hold = 2_000) {
  const folder = mkdtempSync(join(tmpdir(), "dc-front-")), admin = join(folder, "admin.sock"), file = join(folder, "routes.json")
  const start = () => openGate({ port: 0, address: "127.0.0.1", admin, file, hold })
  let gate = await start()
  ends.push(async () => { await gate.close(); rmSync(folder, { recursive: true, force: true }) })
  return { admin, file, get url() { return `http://127.0.0.1:${gate.port}` }, get client() { return frontAt({ admin, address: "127.0.0.1", port: gate.port, patience: 200 }) }, async again() { await gate.close(); gate = await start() } }
}
const route = (more: Partial<FrontRoute>): FrontRoute => ({ place: "acme.shop.live", hosts: ["shop.test"], to: null, hold: false, plain: false, word: null, ...more })
const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers: { host: "shop.test", ...headers } })

test("a visitor waits while a product changes over, and gets the new one", async () => {
  const f = await front(), old = product("old"), fresh = product("new")
  await f.client.set([route({ to: old })])
  expect(await (await get(f.url)).text()).toBe("old")
  await f.client.set([route({ to: old, hold: true })])
  const waiting = Array.from({ length: 20 }, () => get(f.url).then(answer => answer.text()))
  await Bun.sleep(150)
  await f.client.set([route({ to: fresh })])
  expect(new Set(await Promise.all(waiting))).toEqual(new Set(["new"]))
})

test("nobody waits for ever, and the page that comes then says so", async () => {
  const f = await front(150), old = product("old")
  await f.client.set([route({ to: old, hold: true })])
  const began = performance.now(), answer = await get(f.url)
  expect([answer.status, answer.headers.get("retry-after")]).toEqual([503, "10"])
  expect(performance.now() - began).toBeGreaterThan(130)
  await f.client.set([route({ to: old, hold: true, plain: true })])
  const quick = performance.now()
  expect((await get(f.url)).status).toBe(503)
  expect(performance.now() - quick).toBeLessThan(100)
})

test("whoever reads the page never asked the product, so the page is not counted as its answer", async () => {
  const f = await front(100), old = product("old")
  await f.client.set([route({ to: old })])
  await get(f.url)
  await f.client.set([route({ to: old, hold: true, plain: true })])
  expect((await get(f.url)).status).toBe(503)
  await f.client.set([route({ to: old, hold: true })])
  expect((await get(f.url)).status).toBe(503)
  expect((await f.client.asked(0)).map(one => one.status)).toEqual([200, 0, 0])
})

test("it says when nothing is open any more at the old one", async () => {
  let finish = () => {}
  const slow = product("old", request => (request.url.endsWith("/slow") ? new Promise(resolve => { finish = () => resolve(new Response("done")) }) : null)), fresh = product("new"), f = await front()
  await f.client.set([route({ to: slow })])
  const long = get(`${f.url}/slow`)
  await Bun.sleep(100)
  await f.client.set([route({ to: fresh })])
  expect(await f.client.quiet(slow, 0.2)).toBe(false)
  const quiet = f.client.quiet(slow, 5)
  finish()
  expect(await quiet).toBe(true)
  expect(await (await long).text()).toBe("done")
})

test("bodies, streams and talks in both directions go through whole", async () => {
  const big = new Uint8Array(5 * 1024 * 1024).fill(7)
  const to = product("shop", async request => (request.method === "POST" ? new Response(String((await request.arrayBuffer()).byteLength), { status: 201 }) : request.url.endsWith("/big") ? new Response(big) : null)), f = await front()
  await f.client.set([route({ to })])
  const sent = await fetch(f.url, { method: "POST", body: big, headers: { host: "shop.test" } })
  expect([sent.status, await sent.text()]).toEqual([201, String(big.length)])
  expect((await (await get(`${f.url}/big`)).arrayBuffer()).byteLength).toBe(big.length)
  const heard = await new Promise<string>((resolve, reject) => {
    const socket = new WebSocket(`${f.url.replace("http", "ws")}/talk`, { headers: { host: "shop.test" } } as never)
    socket.onopen = () => socket.send("hello")
    socket.onmessage = event => { resolve(String(event.data)); socket.close() }
    socket.onerror = () => reject(new Error("no talk"))
  })
  expect(heard).toBe("shop heard hello")
})

test("a trial opens with its word only, and the word does not reach the product", async () => {
  let got: Headers | null = null
  const to = product("trial", request => { got = request.headers; return null }), f = await front()
  await f.client.set([route({ to, word: wordDigest("blue-lamp") })])
  expect((await get(f.url)).status).toBe(401)
  expect((await get(f.url, { authorization: `Basic ${btoa("x:red-lamp")}` })).status).toBe(401)
  expect(got).toBeNull()
  const answer = await get(f.url, { authorization: `Basic ${btoa("me:blue-lamp")}`, "x-forwarded-for": "1.2.3.4", "x-forwarded-proto": "https" })
  expect([answer.status, answer.headers.get("x-robots-tag")]).toEqual([200, "noindex, nofollow"])
  expect([got!.get("authorization"), got!.get("x-forwarded-for"), got!.get("x-forwarded-proto")]).toEqual([null, null, null])
})

test("it counts without a path or an address, and gives no number twice after a new start", async () => {
  const to = product("shop", request => (request.url.endsWith("/bad") ? new Response("", { status: 500 }) : null)), f = await front()
  await f.client.set([route({ to })])
  await get(`${f.url}/orders/mrs-smith`)
  await get(`${f.url}/bad`)
  const first = await f.client.asked(0)
  expect(first.map(one => one.status)).toEqual([200, 500])
  expect(JSON.stringify(first)).not.toContain("smith")
  expect(Object.keys(first[0]!).sort()).toEqual(["at", "id", "ms", "place", "status"])
  await f.again()
  expect(await (await get(f.url)).text()).toBe("shop")
  const next = await f.client.asked(first.at(-1)!.id)
  expect(next.length).toBe(1)
  expect(next[0]!.id).toBeGreaterThan(first.at(-1)!.id)
})

test("wrong routes change nothing, and nobody else can open the keeper's socket", async () => {
  const to = product("shop"), f = await front()
  await f.client.set([route({ to })])
  await expect(f.client.set([route({ to }), route({ place: "other.shop.live", to })])).rejects.toThrow("Two places want the same address")
  expect(await (await get(f.url)).text()).toBe("shop")
  expect((await fetch(f.url, { headers: { host: "nobody.test" } })).status).toBe(404)
  expect(statSync(f.admin).mode & 0o777).toBe(0o660)
  expect(JSON.parse(readFileSync(f.file, "utf8"))).toHaveLength(1)
})

test("a product that is gone gives a plain page and counts as failed", async () => {
  const f = await front()
  await f.client.set([route({ to: { address: "127.0.0.1", port: 1 } })])
  const answer = await get(f.url)
  expect([answer.status, (await answer.text()).includes("127.0.0.1")]).toEqual([502, false])
  expect((await f.client.asked(0)).map(one => one.status)).toEqual([502])
})

test("the user tester can use a trial like a computer, pages and streams alike", async () => {
  const f = await front(), app = product("trial", request => (new URL(request.url).pathname === "/who" ? new Response(request.headers.get("host")) : new URL(request.url).pathname === "/save" ? new Response(null, { status: 303, headers: { location: "/", "set-cookie": "a=1" } }) : null))
  await f.client.set([route({ place: "acme.shop.try-2", hosts: ["acme.shop.try-2.localhost"], to: app })])
  const computer = trialComputer({ url: `http://acme.shop.try-2.localhost:${new URL(f.url).port}/`, recipe: {} as never, front: "web" }), { url } = await computer.open("web")
  expect(await (await fetch(url)).text()).toBe("trial")
  expect(await (await fetch(`${url}/who`)).text()).toStartWith("acme.shop.try-2.localhost")
  const saved = await fetch(`${url}/save`, { method: "POST", body: "x", redirect: "manual" })
  expect([saved.status, saved.headers.get("location"), saved.headers.get("set-cookie")]).toEqual([303, "/", "a=1"])
  const socket = new WebSocket(`${url.replace("http", "ws")}/talk`), heard = new Promise(resolve => { socket.onmessage = event => resolve(event.data) })
  socket.onopen = () => socket.send("hello")
  expect(await heard).toBe("trial heard hello")
  socket.close()
  expect(computer.exec(["sh"])).rejects.toThrow("has to be tried before it is packed")
  expect(computer.open("worker")).rejects.toThrow("Only the part")
  await computer.destroy()
  expect(fetch(url)).rejects.toThrow()
})

/** A product that answers with exactly these bytes, which no honest server would send. */
async function raw(answers: Record<string, string>) {
  const got: string[] = [], server = createServer(socket => { socket.on("error", () => {}); socket.once("data", part => { got.push(part.toString("latin1")); socket.end(Buffer.from(answers[/ (\/\S*)/.exec(part.toString())![1]!] ?? "HTTP/1.1 200 OK\r\ncontent-length: 4\r\n\r\nfine", "latin1")) }) })
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  ends.push(() => new Promise(resolve => server.close(resolve)))
  return { got, to: { address: "127.0.0.1", port: (server.address() as { port: number }).port } }
}
/** Everything that comes back for exactly these bytes. */
const wire = (url: string, bytes: string) => new Promise<string>((resolve, reject) => {
  const socket = connect(Number(new URL(url).port), "127.0.0.1", () => socket.write(bytes))
  let text = ""
  socket.on("data", part => (text += part.toString("latin1")))
  socket.on("close", () => resolve(text))
  socket.on("error", reject)
  setTimeout(() => socket.destroy(), 700)
})

const ODD: Record<string, string> = {
  "/099": "HTTP/1.1 099 Odd\r\ncontent-length: 2\r\n\r\nhi", "/000": "HTTP/1.1 000 Odd\r\ncontent-length: 2\r\n\r\nhi", "/999": "HTTP/1.1 999 Odd\r\ncontent-length: 2\r\n\r\nhi", "/150": "HTTP/1.1 150 Odd\r\ncontent-length: 2\r\n\r\nhi",
  "/101": "HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\nhi", "/header": "HTTP/1.1 200 OK\r\nx-odd: a\u0001b\r\ncontent-length: 2\r\n\r\nhi", "/both": "HTTP/1.1 200 OK\r\ncontent-length: 2\r\ntransfer-encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n", "/no": "never heard of HTTP\r\n\r\n",
}
test("whatever a product answers, it ends one request and not the front", async () => {
  const f = await front(), odd = await raw(ODD), good = product("good")
  await f.client.set([route({ to: odd.to }), route({ place: "acme.other.live", hosts: ["other.test"], to: good })])
  for (const path of Object.keys(ODD)) {
    expect([path, (await get(f.url + path)).status]).toEqual([path, 502])
    expect(await (await fetch(f.url, { headers: { host: "other.test" } })).text()).toBe("good")
  }
  expect((await f.client.asked(0)).filter(one => one.place === "acme.shop.live").map(one => one.status)).toEqual(Object.keys(ODD).map(() => 502))
  // Nothing is counted as open any more, or the next version would wait for it.
  expect(await f.client.quiet(odd.to, 0.2)).toBe(true)
})

test("the program of the front goes on after an answer that nobody can pass on", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dc-front-")), odd = await raw(ODD), admin = join(folder, "admin.sock")
  const program = Bun.spawn([process.execPath, join(import.meta.dir, "../bin/front.ts"), "--port", "0", "--admin", admin, "--file", join(folder, "routes.json")], { stdout: "pipe", stderr: "pipe" })
  ends.push(async () => { program.kill(); await program.exited; rmSync(folder, { recursive: true, force: true }) })
  const { value } = await program.stdout.getReader().read(), port = Number(/:(\d+)\./.exec(new TextDecoder().decode(value))![1])
  await frontAt({ admin, address: "127.0.0.1", port }).set([route({ to: odd.to })])
  for (const path of [...Object.keys(ODD), "/fine"]) expect((await get(`http://127.0.0.1:${port}${path}`)).status).toBe(path === "/fine" ? 200 : 502)
  expect(program.exitCode).toBeNull()
})

test("answers that have no body are passed on without one", async () => {
  const f = await front(), { to } = await raw({ "/204": "HTTP/1.1 204 No Content\r\ncontent-length: 2\r\nx-kept: yes\r\n\r\nhi", "/304": "HTTP/1.1 304 Not Modified\r\ncontent-length: 2\r\netag: \"a\"\r\n\r\nhi", "/more": "HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nhi and what nobody asked for", "/head": "HTTP/1.1 200 OK\r\ncontent-length: 4000\r\n\r\n" })
  await f.client.set([route({ to })])
  const say = (path: string, method = "GET") => wire(f.url, `${method} ${path} HTTP/1.1\r\nhost: shop.test\r\nconnection: close\r\n\r\n`)
  const empty = await say("/204")
  expect(empty).toStartWith("HTTP/1.1 204")
  expect(empty.toLowerCase()).toContain("x-kept: yes")
  expect(empty.toLowerCase()).not.toMatch(/content-length|transfer-encoding|\r\n\r\n./)
  const same = await say("/304")
  expect(same).toStartWith("HTTP/1.1 304")
  expect(same.toLowerCase()).toContain('etag: "a"')
  expect(same).toEndWith("\r\n\r\n")
  expect(await say("/more")).toEndWith("\r\n\r\nhi")
  const head = await say("/head", "HEAD")
  expect(head).toStartWith("HTTP/1.1 200")
  expect(head).toEndWith("\r\n\r\n")
  expect((await f.client.asked(0)).map(one => one.status)).toEqual([204, 304, 200, 200])
})

test("nothing that a visitor claims about himself reaches the product", async () => {
  let got = new Headers()
  const to = product("shop", request => { got = request.headers; return null }), f = await front()
  await f.client.set([route({ to })])
  const claims = ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded", "x-real-ip", "x-client-ip", "client-ip", "true-client-ip", "cf-connecting-ip", "cf-access-authenticated-user-email", "fastly-client-ip", "x-cluster-client-ip", "x-remote-addr", "x-original-url", "x-rewrite-url", "x-original-forwarded-for", "x-originating-ip", "x-azure-clientip", "proxy", "x_forwarded_for", "X_Real_IP"]
  await get(f.url, { ...Object.fromEntries(claims.map(name => [name, "10.0.0.1"])), "x-app": "mine", accept: "text/html" })
  expect(claims.filter(name => got.has(name) && name !== "x-forwarded-host")).toEqual([])
  expect([got.get("x-forwarded-host"), got.get("x-app"), got.get("accept")]).toEqual(["shop.test", "mine", "text/html"])
})

test("behind another front of ours only what that one says itself is passed on", async () => {
  let got = new Headers()
  const to = product("shop", request => { got = request.headers; return null }), folder = mkdtempSync(join(tmpdir(), "dc-front-")), admin = join(folder, "admin.sock"), gate = await openGate({ port: 0, address: "127.0.0.1", admin, file: join(folder, "routes.json"), behind: true })
  ends.push(async () => { await gate.close(); rmSync(folder, { recursive: true, force: true }) })
  await frontAt({ admin, address: "127.0.0.1", port: gate.port }).set([route({ to })])
  await get(`http://127.0.0.1:${gate.port}`, { "x-forwarded-for": "1.2.3.4", "x-forwarded-proto": "https", "x-forwarded-port": "1", "x-real-ip": "10.0.0.1", "x-original-url": "/admin" })
  expect(["x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "x-forwarded-port", "x-real-ip", "x-original-url"].map(name => got.get(name))).toEqual(["1.2.3.4", "https", "shop.test", null, null, null])
})

test("a visitor who asks for a stream and gets a page cannot send a second request past the front", async () => {
  const f = await front(), odd = await raw({ "/page": "HTTP/1.1 200 OK\r\ncontent-length: 4\r\nx-kept: yes\r\n\r\npage" })
  await f.client.set([route({ to: odd.to })])
  const said = await wire(f.url, "GET /page HTTP/1.1\r\nhost: shop.test\r\nconnection: upgrade\r\nupgrade: websocket\r\nx-real-ip: 10.0.0.1\r\n\r\nGET /second HTTP/1.1\r\nhost: shop.test\r\nx-real-ip: 10.0.0.1\r\n\r\n")
  expect(said).toStartWith("HTTP/1.1 200")
  expect(said).toEndWith("page")
  expect(odd.got.join("")).not.toMatch(/second|x-real-ip/)
})

test("an open stream does not keep the next version waiting, an open request does", async () => {
  const to = product("shop", request => (request.url.endsWith("/news") ? new Response(new ReadableStream({ start(out) { out.enqueue("data: 1\n\n") } }), { headers: { "content-type": "text/event-stream" } }) : null)), f = await front()
  await f.client.set([route({ to })])
  const socket = new WebSocket(`${f.url.replace("http", "ws")}/talk`, { headers: { host: "shop.test" } } as never)
  await new Promise(resolve => { socket.onopen = resolve })
  const reader = (await get(`${f.url}/news`)).body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: 1\n\n")
  expect(await f.client.quiet(to, 0.2)).toBe(true)
  socket.close()
  await reader.cancel()
})

test("a place that a person stopped does not promise to be back in a moment", async () => {
  const f = await front(), to = product("shop")
  await f.client.set([route({ to: null })])
  const closed = await get(f.url)
  expect([closed.status, closed.headers.get("retry-after"), (await closed.text()).includes("Back in a moment")]).toEqual([503, null, false])
  await f.client.set([route({ to, hold: true, plain: true })])
  expect(await (await get(f.url)).text()).toContain("Back in a moment.")
})
