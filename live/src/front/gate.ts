// Receives visitors and passes them on to the product that is live. It is a
// program of its own, so that visitors notice nothing when the keeper stops: it
// holds the routes it was given last, lets visitors wait while a product changes
// over, and counts. It listens on this machine only. Caddy stands before it when
// visitors come from outside, and does the certificates.
//
// It keeps no address of a visitor, no path and nothing of what is sent.

import { createHash, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { type ClientRequest, createServer, request, STATUS_CODES, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { Socket } from "node:net"
import { type Asked, type FrontRoute, type Millis, TIMES } from "../../contract"

export type GateOptions = {
  port: number
  /** Always an address of this machine. */
  address: string
  /** The socket on which the keeper speaks to it. Whoever can open it decides what visitors get. */
  admin: string
  /** Where the routes are kept, so that a new start needs no keeper. */
  file: string
  now?: () => Millis
  /** The longest that a visitor waits, in ms. */
  hold?: number
  /** Another front of ours stands before this one. Only then what it says about the visitor is passed on. */
  behind?: boolean
}

const MOST_WAITING = 2_000, REMEMBERED = 100_000, MOST_ADMIN = 1024 * 1024
/** They belong to one connection and not to the request. */
const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"])
/** What a visitor could claim about who he is or what he asked for. Some products believe it, so it stops here, also when it is spelled with "_". */
const CLAIMS = /^(forwarded|proxy|x-host|x-remote-(ip|addr)|cf-.+|x-(forwarded|original|rewrite|envoy|appengine|azure)(-.+)?|(x-)?(real|client|true-client|cluster-client|fastly-client|fly-client|originating)-ip)$/
/** What another front of ours says. The host is always written anew. */
const OURS = new Set(["x-forwarded-for", "x-forwarded-proto"])
const LATER = "This page does not answer right now. Please try again in a moment."
const PAGE = (line: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${line}</title><body style="font:1.1rem/1.5 system-ui;display:grid;place-items:center;min-height:90vh;margin:1rem"><p>${line}</p></body></html>`

const hostOf = (header: string | undefined): string => (header ?? "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "")
const at = (to: { address: string; port: number }): string => `${to.address}:${to.port}`

export function openGate(o: GateOptions): Promise<{ port: number; close(): Promise<void> }> {
  const now = o.now ?? Date.now, hold = o.hold ?? TIMES.hold * 1000
  let routes: FrontRoute[] = existsSync(o.file) ? (JSON.parse(readFileSync(o.file, "utf8")) as FrontRoute[]) : []
  let byHost = new Map<string, FrontRoute>()
  const index = () => { byHost = new Map(routes.flatMap(route => route.hosts.map(host => [host, route] as const))) }
  index()

  // ── Counting ──
  let asked: Asked[] = [], last = now() * 1000
  const note = (place: string, status: number, began: number) => {
    // Goes on from the clock, so a new start never gives a number a second time.
    asked.push({ id: (last = Math.max(last + 1, now() * 1000)), at: now(), place, status, ms: Math.round(performance.now() - began) })
    if (asked.length > REMEMBERED) asked = asked.slice(REMEMBERED / 10)
  }

  // ── What is open at which product ── A stream has no end of its own, so nobody waits for one.
  const open = new Map<string, number>(), quiet = new Set<() => void>()
  const enter = (address: string): (() => void) => {
    open.set(address, (open.get(address) ?? 0) + 1)
    let left = false
    return () => {
      if (left) return
      left = true
      const rest = open.get(address)! - 1
      if (rest) open.set(address, rest); else open.delete(address)
      for (const look of [...quiet]) look()
    }
  }

  // ── Waiting ──
  const waiting = new Set<() => void>()
  /** The route as it is once nobody has to wait any more. Null: it took too long, or the visitor left. */
  async function settled(host: string, gone: () => boolean): Promise<FrontRoute | null> {
    const until = performance.now() + hold
    for (;;) {
      const route = byHost.get(host)
      if (!route || !route.hold || route.plain) return route ?? null
      const left = until - performance.now()
      if (left <= 0 || gone() || waiting.size >= MOST_WAITING) return null
      await new Promise<void>(resolve => {
        const go = () => { clearTimeout(timer); waiting.delete(go); resolve() }
        const timer = setTimeout(go, Math.min(left, 1000))
        waiting.add(go)
      })
    }
  }

  function say(response: ServerResponse, status: number, line: string, headers: Record<string, string> = {}): void {
    if (response.headersSent) return void response.destroy()
    const body = PAGE(line)
    response.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "no-store", ...headers })
    response.end(body)
  }

  const knows = (route: FrontRoute, header: string | undefined): boolean => {
    if (route.word === null) return true
    const word = Buffer.from(/^basic (.+)$/i.exec(header ?? "")?.[1] ?? "", "base64").toString("utf8").replace(/^[^:]*:/, "")
    return timingSafeEqual(createHash("sha256").update(word).digest(), Buffer.from(route.word.slice(7), "hex"))
  }

  /** What goes on to the product. What a visitor says about where he comes from is never believed. */
  function passed(incoming: IncomingMessage, route: FrontRoute): Record<string, string | string[]> {
    const headers: Record<string, string | string[]> = {}
    const named = new Set((incoming.headers.connection ?? "").toLowerCase().split(",").map(name => name.trim()))
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined && !HOP.has(name) && !named.has(name) && (!CLAIMS.test(name.toLowerCase().replaceAll("_", "-")) || (o.behind && OURS.has(name)))) headers[name] = value
    // The word is for the front and not for the product.
    if (route.word !== null) delete headers.authorization
    headers["x-forwarded-host"] = incoming.headers.host ?? ""
    return headers
  }
  /** What comes back from the product and may go on to the visitor. */
  function returned(answer: IncomingMessage, route: FrontRoute): Record<string, string | string[]> {
    const headers: Record<string, string | string[]> = {}, bare = answer.statusCode === 204 || answer.statusCode === 304
    for (const [name, value] of Object.entries(answer.headers)) if (value !== undefined && !HOP.has(name) && !(bare && name === "content-length")) headers[name] = value
    if (route.word !== null) headers["x-robots-tag"] = "noindex, nofollow"
    return headers
  }
  /** No browser knows other ones, and a server that is told to send them stops. */
  const usual = (status: number | undefined): status is number => status !== undefined && status >= 200 && status <= 599

  const server: Server = createServer((incoming, response) => void serve(incoming, response).catch(() => say(response, 502, LATER)))

  async function serve(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    const began = performance.now(), host = hostOf(incoming.headers.host)
    const first = byHost.get(host)
    if (!first) return say(response, 404, "There is nothing at this address.")
    if (!knows(first, incoming.headers.authorization)) return say(response, 401, "This is a trial. It opens with the word that you were given.", { "www-authenticate": 'Basic realm="Trial", charset="UTF-8"' })
    let gone = false
    response.on("close", () => { gone = true })
    const route = await settled(host, () => gone)
    if (gone && !response.writableEnded) return note(first.place, 499, began)
    if (!route || route.plain || !route.to) {
      // Nobody asked the product, so this says nothing about it.
      note(first.place, 0, began)
      // Only a change-over ends in a moment. One that a person stopped stays so until somebody starts it.
      return route && !route.plain && !route.hold ? say(response, 503, "This site is not available right now.") : say(response, 503, "Back in a moment.", { "retry-after": "10" })
    }

    const leave = enter(at(route.to))
    await new Promise<void>(resolve => {
      let done = false, out: ClientRequest | null = null
      const end = (status: number) => { if (done) return; done = true; leave(); note(route.place, status, began); resolve() }
      const fail = () => { if (done) return; out?.destroy(); if (gone) return end(499); say(response, 502, LATER); end(502) }
      /** An error that is thrown inside an event would end the whole program, and with it every other product. */
      const safely = <T extends unknown[]>(work: (...given: T) => void) => (...given: T) => { try { work(...given) } catch { fail() } }
      try {
        // A connection of its own for each request: one that is kept open could just be closed by the product when it is used again.
        out = request({ host: route.to!.address, port: route.to!.port, method: incoming.method, path: incoming.url, headers: { ...passed(incoming, route), connection: "close" }, agent: false })
        let answered = false
        out.on("response", safely((answer: IncomingMessage) => {
          const status = answer.statusCode
          answered = true
          if (!usual(status)) return fail()
          response.writeHead(status, returned(answer, route))
          answer.on("error", () => { response.destroy(); end(502) })
          response.on("finish", () => end(status))
          response.on("close", () => { answer.destroy(); end(response.writableFinished ? status : 499) })
          // These have no body, whatever the product sends after them.
          if (status === 204 || status === 304) return void response.end()
          if (/^text\/event-stream/i.test(answer.headers["content-type"] ?? "")) leave()
          answer.pipe(response)
        }))
        // It answers as if a stream had been asked for.
        out.on("upgrade", (_answer, socket: Socket) => { socket.on("error", () => {}); socket.destroy(); fail() })
        // After the answer has begun, the answer itself says whether it came whole. What a product sends behind it counts for nothing.
        out.on("error", () => { if (!answered) fail() })
        response.on("close", () => { if (!done && !response.writableEnded) out!.destroy() })
        incoming.pipe(out)
      } catch { fail() }
    })
  }

  // Streams in both directions, for example a chat. Only when the product agrees to one do bytes go through unread. Otherwise a visitor
  // could send a second request behind the first, and nobody would look at it.
  const streams = new Set<Socket>()
  server.on("upgrade", (incoming: IncomingMessage, visitor: Socket, head: Buffer) => {
    const began = performance.now(), host = hostOf(incoming.headers.host)
    const line = (status: number, headers: Record<string, string | string[]>, more = "") => `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? "Unknown"}\r\n${Object.entries(headers).flatMap(([name, value]) => [value].flat().map(one => `${name}: ${one}\r\n`)).join("")}${more}\r\n`
    const no = (status: number) => { if (!visitor.destroyed) visitor.end(line(status, { connection: "close", ...(status === 503 ? { "retry-after": "10" } : {}), "content-length": "0" })) }
    visitor.on("error", () => {})
    streams.add(visitor)
    visitor.on("close", () => streams.delete(visitor))
    void settled(host, () => visitor.destroyed).then(route => {
      if (!route?.to || route.plain || !knows(route, incoming.headers.authorization)) return no(503)
      const count = (status: number) => { note(route.place, status, began) }
      const out = request({ host: route.to.address, port: route.to.port, method: incoming.method, path: incoming.url, headers: { ...passed(incoming, route), connection: "Upgrade", upgrade: incoming.headers.upgrade ?? "" }, agent: false })
      let answered = false
      visitor.on("close", () => out.destroy())
      out.on("error", () => { if (answered) return; answered = true; count(502); no(502) })
      out.on("upgrade", (answer: IncomingMessage, product: Socket, first: Buffer) => {
        answered = true
        streams.add(product)
        product.on("error", () => visitor.destroy())
        product.on("close", () => { streams.delete(product); visitor.destroy() })
        visitor.on("close", () => product.destroy())
        count(101)
        visitor.write(line(101, returned(answer, route), `connection: Upgrade\r\nupgrade: ${answer.headers.upgrade ?? incoming.headers.upgrade ?? ""}\r\n`))
        if (first.length) visitor.write(first)
        if (head.length) product.write(head)
        product.pipe(visitor)
        visitor.pipe(product)
      })
      out.on("response", (answer: IncomingMessage) => {
        answered = true
        if (!usual(answer.statusCode)) { out.destroy(); count(502); return no(502) }
        count(answer.statusCode)
        const { "content-length": _, ...headers } = returned(answer, route)
        visitor.write(line(answer.statusCode, headers, "connection: close\r\n"))
        answer.on("error", () => visitor.destroy())
        answer.pipe(visitor)
      })
      out.end()
    }).catch(() => no(502))
  })
  // Slow visitors may not hold connections for ever; a stream that is under way may.
  server.headersTimeout = 20_000
  server.requestTimeout = 0

  // ── The keeper's socket ──
  const admin = createServer((incoming, response) => {
    const answer = (status: number, value: unknown) => { const text = JSON.stringify(value); response.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) }); response.end(text) }
    const url = new URL(incoming.url ?? "/", "http://front")
    if (incoming.method === "GET" && url.pathname === "/routes") return answer(200, routes)
    if (incoming.method === "GET" && url.pathname === "/asked") { const after = Number(url.searchParams.get("after")); return answer(200, asked.filter(one => one.id > after).slice(0, 20_000)) }
    if (incoming.method === "GET" && url.pathname === "/quiet") {
      const address = url.searchParams.get("to") ?? "", most = Number(url.searchParams.get("most")) * 1000
      const finish = (value: boolean) => { clearTimeout(timer); quiet.delete(look); answer(200, value) }
      const look = () => { if (!open.get(address)) finish(true) }
      const timer = setTimeout(() => finish(false), most)
      quiet.add(look)
      return look()
    }
    if (incoming.method !== "PUT" || url.pathname !== "/routes") return answer(404, null)
    let text = ""
    incoming.setEncoding("utf8")
    incoming.on("data", (part: string) => { if ((text += part).length > MOST_ADMIN) incoming.destroy() })
    incoming.on("end", () => {
      try {
        const next = JSON.parse(text) as FrontRoute[], hosts = next.flatMap(route => route.hosts)
        if (new Set(hosts).size !== hosts.length) return answer(409, "Two places want the same address.")
        writeFileSync(`${o.file}.new`, text, { mode: 0o600 })
        renameSync(`${o.file}.new`, o.file)
        routes = next
        index()
        for (const go of [...waiting]) go()
        answer(200, null)
      } catch (error) { answer(400, String(error)) }
    })
  })

  const listening = (server: Server, start: () => void) => new Promise<void>((resolve, reject) => { server.once("error", reject); server.once("listening", resolve); start() })
  return (async () => {
    rmSync(o.admin, { force: true })
    await listening(admin, () => admin.listen(o.admin))
    // The keeper is another user. The folder around it says which group may come in.
    chmodSync(o.admin, 0o660)
    await listening(server, () => server.listen(o.port, o.address))
    return {
      port: (server.address() as { port: number }).port,
      async close() { for (const one of streams) one.destroy(); for (const one of [admin, server]) { one.closeAllConnections(); await new Promise(resolve => one.close(resolve)) } rmSync(o.admin, { force: true }) },
    }
  })()
}
