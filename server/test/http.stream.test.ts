import { afterAll, beforeAll, expect, test } from "bun:test"
import { connect } from "node:net"
import type { Live } from "../src/protocol"
import { removeTempDirs } from "./helpers"
import { openStream, startService, until, type Service } from "./http.harness"

let s: Service
beforeAll(async () => void (s = await startService()))
afterAll(async () => {
  await s.stop()
  removeTempDirs()
})

const note = (text: string): Live => ({
  type: "messages",
  workstream: "demo",
  messages: [{ id: `demo:n-${text}`, workstream: "demo", thread: "general", kind: "notice", author: "system", to: [], body: text, evidence: [], at: 1 }],
})

test("the stream needs a token in the Authorization header", async () => {
  expect((await s.call("GET", "/api/events")).status).toBe(401)
  expect((await s.call("GET", "/api/events", { token: "A".repeat(43) })).status).toBe(401)
  expect((await s.call("GET", `/api/events?token=${s.tokens.viewer}`)).status).toBe(401)
  expect((await s.call("GET", "/api/events", { headers: { cookie: `token=${s.tokens.viewer}` } })).status).toBe(401)
  expect(s.listeners()).toBe(0)
})

test("a new stream says hello, then delivers what the bus publishes", async () => {
  const stream = await openStream(s)
  expect(stream.res.status).toBe(200)
  expect(stream.res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
  expect(stream.res.headers.get("cache-control")).toBe("no-store")

  const hello = await stream.event()
  expect(hello).toEqual({ id: s.bus.last(), event: { type: "hello", protocol: 1, at: s.clock.now() } })

  const first = s.bus.publish(note("one"))
  const second = s.bus.publish({ type: "workstream", workstream: s.store.workstream("demo")! })
  expect(await stream.event()).toEqual({ id: first, event: note("one") })
  expect(await stream.event()).toEqual({ id: second, event: { type: "workstream", workstream: s.store.workstream("demo")! } })
  expect(second).toBe(first + 1)

  // Text from an engine cannot break out of its frame.
  const odd = note("line one\nline two\r\n\r\nid: 1\ndata: {}")
  s.bus.publish(odd)
  expect((await stream.event()).event).toEqual(odd)
  stream.close()
})

test("a stream that comes back with Last-Event-ID gets what it missed, and nothing twice", async () => {
  const first = await openStream(s)
  await first.event()
  const a = s.bus.publish(note("a"))
  expect((await first.event()).id).toBe(a)
  first.close()

  const b = s.bus.publish(note("b"))
  const c = s.bus.publish(note("c"))
  const back = await openStream(s, { "last-event-id": String(a) })
  // No hello: nothing was lost, so nothing has to be loaded again.
  expect(await back.event()).toEqual({ id: b, event: note("b") })
  expect(await back.event()).toEqual({ id: c, event: note("c") })
  const d = s.bus.publish(note("d"))
  expect(await back.event()).toEqual({ id: d, event: note("d") })
  back.close()

  // Up to date already: a comment line to open the stream, then the live events.
  const current = await openStream(s, { "last-event-id": String(d) })
  expect(await current.next()).toBe(": keep-alive")
  const e = s.bus.publish(note("e"))
  expect((await current.event()).id).toBe(e)
  current.close()
})

test("an id the service cannot vouch for gets a hello, so the client loads everything again", async () => {
  for (const id of ["5", String(s.bus.last() + 1000), "abc", "-1", "1e3", ""]) {
    const stream = await openStream(s, { "last-event-id": id })
    expect([id, (await stream.event()).event.type]).toEqual([id, "hello"])
    stream.close()
  }
})

test("a quiet stream gets a keep-alive line", async () => {
  const quick = await startService({ heartbeatMs: 30 })
  const stream = await openStream(quick)
  await stream.event()
  expect(await stream.next()).toBe(": keep-alive")
  expect(await stream.next()).toBe(": keep-alive")
  // Events still come in between.
  const id = quick.bus.publish(note("x"))
  let frame = await stream.next()
  while (frame === ": keep-alive") frame = await stream.next()
  expect(frame).toStartWith(`id: ${id}\n`)
  stream.close()
  await quick.stop()
})

test("a stream ends soon after its token is revoked", async () => {
  const quick = await startService({ heartbeatMs: 30 })
  const guest = quick.mint("viewer", "guest")
  const stream = await openStream(quick, {}, guest.token)
  await stream.event()
  expect(quick.listeners()).toBe(1)
  quick.store.revokeToken(guest.info.id)
  let frame = await stream.next()
  while (frame === ": keep-alive") frame = await stream.next()
  expect(frame).toBeNull()
  expect(quick.listeners()).toBe(0)
  await quick.stop()
})

test("a client that leaves is forgotten", async () => {
  expect(s.listeners()).toBe(0)
  const streams = await Promise.all([openStream(s), openStream(s), openStream(s)])
  for (const stream of streams) await stream.event()
  expect(s.listeners()).toBe(3)
  streams[0]!.close()
  expect(await until(() => s.listeners() === 2)).toBe(true)
  // The others still get events.
  const id = s.bus.publish(note("still here"))
  expect((await streams[1]!.event()).id).toBe(id)
  expect((await streams[2]!.event()).id).toBe(id)
  streams[1]!.close()
  streams[2]!.close()
  expect(await until(() => s.listeners() === 0)).toBe(true)
})

test("a client that stops reading is dropped instead of being buffered for without end", async () => {
  // A raw connection that asks for the stream and then never reads.
  const socket = connect(s.port, "127.0.0.1")
  socket.pause()
  socket.write(`GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nAuthorization: Bearer ${s.tokens.viewer}\r\n\r\n`)
  expect(await until(() => s.listeners() === 1)).toBe(true)
  const reader = await openStream(s)
  await reader.event()

  // 64 MB of events at most. The idle connection is let go long before that.
  const big = note("x".repeat(256 * 1024))
  let sent = 0
  for (; sent < 256 && s.listeners() === 2; sent++) {
    s.bus.publish(big)
    await reader.event()
  }
  expect(s.listeners()).toBe(1)
  expect(sent).toBeLessThan(100)
  // The client that kept reading got every event and is still connected.
  const id = s.bus.publish(note("after"))
  expect((await reader.event()).id).toBe(id)
  reader.close()
  socket.destroy()
  expect(await until(() => s.listeners() === 0)).toBe(true)
})

test("what a client missed is not replayed when it is more than the stream may hold", async () => {
  const from = s.bus.publish(note("start"))
  const big = note("y".repeat(256 * 1024))
  for (let i = 0; i < 5; i++) s.bus.publish(big)
  const stream = await openStream(s, { "last-event-id": String(from) })
  expect((await stream.event()).event.type).toBe("hello")
  stream.close()
})

test("a line that nobody looks at counts as open, and not as somebody who looks", async () => {
  const { presence } = s.people
  const behind = await openStream(s, {}, s.tokens.viewer, "?looks=0")
  await behind.event()
  expect([presence.isHere("vic"), presence.looks("vic")]).toEqual([true, false])
  const front = await openStream(s)
  await front.event()
  expect(presence.looks("vic")).toBe(true)
  front.close()
  expect(await until(() => !presence.looks("vic"))).toBe(true)
  behind.close()
  expect(await until(() => !presence.isHere("vic"))).toBe(true)
})

test("closing the service ends every stream", async () => {
  const other = await startService()
  const streams = await Promise.all([openStream(other), openStream(other)])
  for (const stream of streams) await stream.event()
  expect(other.listeners()).toBe(2)
  other.app.close()
  expect(other.listeners()).toBe(0)
  for (const stream of streams) expect(await stream.next()).toBeNull()
  await other.stop()
})
