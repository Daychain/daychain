import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { PassThrough, Writable } from "node:stream"
import { listFor, lookAt } from "../../src/bridge/door"
import { frame, readFrames } from "../../src/bridge/frames"
import { carry } from "../../src/bridge/pipe"
import { BRIDGE_FRAME as FRAME, places } from "../../src/contract"
import { type Bridge, startBridge } from "./app-side"

const { bridge: vectors } = JSON.parse(readFileSync(join(import.meta.dir, "../../../shell/connect/contract/vectors.json"), "utf8"))
const words = { 1: "open", 2: "data", 3: "end", 4: "gone" } as Record<number, string>

const root = realpathSync(mkdtempSync(join(tmpdir(), "dc-")))
const factory = (short: string, card: object | string = { v: 1, short, name: `The ${short}`, updating: false }) => {
  const at = places(short, root)
  mkdirSync(at.settings, { recursive: true })
  writeFileSync(at.card, typeof card === "string" ? card : JSON.stringify(card))
  mkdirSync(at.run, { recursive: true })
  chmodSync(dirname(at.run), 0o755); chmodSync(at.run, 0o750)
  return { ...at, door: join(at.run, "door.sock") }
}

// ── A service to talk to ─────────────────────────────────────────────────────

const big = Buffer.alloc(8 * 1024 * 1024, "0123456789abcdef")
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
let listeners = new Set<ReadableStreamDefaultController>(), service: ReturnType<typeof Bun.serve>
const publish = (n: number) => { for (const to of listeners) to.enqueue(`data: {"n":${n},"sent":${performance.now()}}\n\n`) }

beforeAll(() => {
  const at = factory("acme")
  service = Bun.serve({
    unix: at.door,
    idleTimeout: 0,
    fetch(request: Request) {
      const { pathname } = new URL(request.url)
      if (pathname === "/big") return new Response(big)
      if (pathname === "/events") return new Response(new ReadableStream({ start: (to) => { listeners.add(to); to.enqueue(": hello\n\n") } }), { headers: { "content-type": "text/event-stream" } })
      return Response.json({ you: "asked", for: pathname })
    },
  } as unknown as Parameters<typeof Bun.serve>[0])
})
afterAll(() => { service.stop(true); rmSync(root, { recursive: true, force: true }) })

let open: Bridge[] = []
const start = (args = ["--factory", "acme"]) => { const one = startBridge(root, args); open.push(one); return one }
beforeEach(() => { listeners = new Set() })
afterEach(async () => { for (const one of open) await one.close(); open = [] })

// ── Frames ───────────────────────────────────────────────────────────────────

test("frames are read as in the shared examples, however they are cut", () => {
  const { bytes, gives } = vectors.frames.good, whole = Buffer.from(bytes, "hex")
  for (let cut = 0; cut <= whole.length; cut++) {
    const got: object[] = [], read = readFrames((kind, channel, data) => got.push({ kind: words[kind], channel, bytes: data.toString("hex") }))
    read(whole.subarray(0, cut)); read(whole.subarray(cut))
    expect(got).toEqual(gives)
  }
  expect(Buffer.concat((gives as { kind: string; channel: number; bytes: string }[]).map((f) => frame(FRAME[f.kind as "open"], f.channel, Buffer.from(f.bytes, "hex")))).toString("hex")).toBe(bytes)
  for (const bad of vectors.frames.bad) expect(() => readFrames(() => {})(Buffer.from(bad, "hex"))).toThrow()
})

// ── What it says first ───────────────────────────────────────────────────────

test("what a login prints comes before the first line, and calls that are not allowed end with 2", async () => {
  const one = start(["--list"])
  expect(await one.greeted).toMatchObject({ v: 1, factories: [{ short: "acme", name: "The acme", can: "open" }] })
  expect(await one.child.exited).toBe(0)
  for (const args of [[], ["--factory"], ["--factory", "../acme"], ["--factory", "acme", "more"], ["--list", "acme"], ["--help"]]) {
    const wrong = start(args)
    expect([args, await wrong.greeted, await wrong.child.exited]).toEqual([args, null, 2])
  }
})

test("each reason why a factory cannot be reached", async () => {
  expect(await lookAt("nobody", root)).toBe("not-running")
  factory("broken", "{"); expect(await lookAt("broken", root)).toBe("not-running")
  factory("other", { v: 1, short: "acme", name: "Not me", updating: false }); expect(await lookAt("other", root)).toBe("not-running")
  factory("newer", { v: 1, short: "newer", name: "Newer", updating: true }); expect(await lookAt("newer", root)).toBe("updating")
  factory("stopped"); expect(await lookAt("stopped", root)).toBe("not-running")

  const wide = factory("wide"), standIn = createServer().listen(wide.door)
  await new Promise((done) => standIn.once("listening", done))
  expect(await lookAt("wide", root)).toBe("open")
  for (const mode of [0o770, 0o757, 0o777]) { chmodSync(wide.run, mode); expect([mode, await lookAt("wide", root)]).toEqual([mode, "not-allowed"]) }
  if (process.getuid!() !== 0) { chmodSync(wide.run, 0); expect(await lookAt("wide", root)).toBe("not-allowed") }
  chmodSync(wide.run, 0o750)
  await new Promise((done) => standIn.close(done))
  expect(await lookAt("wide", root)).toBe("not-running")

  const said = start(["--factory", "newer"])
  expect(await said.greeted).toEqual({ v: 1, short: "newer", can: "updating" })
  expect(await said.child.exited).toBe(0)
})

test("the list says nothing of factories this login may not reach", async () => {
  factory("secret-client")
  const only = (short: string) => (settings: string) => settings.endsWith(`/${short}`)
  expect(await listFor(root, only("acme"))).toEqual([{ short: "acme", name: "The acme", can: "open" }])
  const none = await listFor(root, () => false)
  expect(none).toEqual([{ short: "acme", name: "acme", can: "not-allowed" }])
  expect(await listFor(join(root, "empty-server"))).toEqual([])
})

// ── What it carries ──────────────────────────────────────────────────────────

test("calls that come while the factory is busy wait for it, and none is lost", async () => {
  const app = start()
  expect(await app.greeted).toMatchObject({ can: "open" })
  const asked = Promise.all(Array.from({ length: 200 }, (_, i) => app.ask(`/small/${i}`)))
  // The door is in this process. While it does nothing, a Mac lets 128 wait there and refuses the others.
  Bun.sleepSync(120)
  expect((await asked).filter(answer => answer === "gone")).toEqual([])
})

test("200 calls at once and a live stream share one pipe", async () => {
  const app = start()
  expect(await app.greeted).toEqual({ v: 1, short: "acme", can: "open" })
  let text = ""
  const late: number[] = [], seen: number[] = []
  const stream = app.open({
    data(bytes) {
      text += bytes.toString()
      for (let end; (end = text.indexOf("\n\n")) >= 0; text = text.slice(end + 2)) {
        const event = /"n":(\d+),"sent":([\d.]+)/.exec(text.slice(0, end))
        if (event) { seen.push(Number(event[1])); late.push(performance.now() - Number(event[2])) }
      }
    },
    over() {},
  })
  stream.send("GET /events HTTP/1.1\r\nHost: localhost\r\n\r\n")
  while (!listeners.size) await Bun.sleep(2)
  let n = 0
  const ticker = setInterval(() => publish(++n), 4)

  const small = await Promise.all(Array.from({ length: 200 }, (_, i) => app.ask(`/small/${i}`)))
  small.forEach((answer, i) => { if (answer === "gone") throw new Error(`Call ${i} was lost.`); expect(answer.text).toStartWith("HTTP/1.1 200"); expect(answer.text).toEndWith(`"/small/${i}"}`) })
  const large = await Promise.all([app.ask("/big"), app.ask("/big"), app.ask("/beside")])
  for (const answer of large.slice(0, 2)) expect(answer !== "gone" && sha(Buffer.from(answer.text.slice(-big.length), "latin1")) === sha(big)).toBe(true)
  await Bun.sleep(300)
  clearInterval(ticker)
  while (seen.length < n) await Bun.sleep(5)
  expect(seen).toEqual(Array.from({ length: n }, (_, i) => i + 1))

  const ms = small.map((answer) => (answer as { ms: number }).ms).sort((a, b) => a - b)
  late.sort((a, b) => a - b)
  console.log(`200 calls at once: median ${ms[100]!.toFixed(0)} ms, slowest ${ms[199]!.toFixed(0)} ms. A small call beside two answers of 8 MB: ${(large[2] as { ms: number }).ms.toFixed(0)} ms. ${n} events, all in order, slowest ${late.at(-1)!.toFixed(0)} ms.`)
  app.child.stdin.end()
  expect(await app.child.exited).toBe(0)
}, 20_000)

test("an app that stops reading makes the bridge wait, not grow", async () => {
  const app = start()
  await app.greeted
  await app.ask("/warm-up")
  const before = app.memoryMb()
  app.stopReading()
  const answers = Array.from({ length: 24 }, () => app.ask("/big"))
  await Bun.sleep(1_500)
  const waiting = app.memoryMb()
  app.readAgain()
  for (const answer of await Promise.all(answers)) expect(answer !== "gone" && sha(Buffer.from(answer.text.slice(-big.length), "latin1")) === sha(big)).toBe(true)
  console.log(`24 answers of 8 MB that nobody reads: the bridge went from ${before} to ${waiting} MB.`)
  expect(waiting - before).toBeLessThan(32)
}, 20_000)

test("a long answer is whole over a line that is slower than the door", async () => {
  // The door closes after its answer. Then the last of it is still on its way, and the bridge does not read just then.
  for (const wait of [0, 1, 2]) {
    const from = new PassThrough(), parts: Buffer[] = []
    const ended = new Promise<number>((done) => {
      const read = readFrames((kind, _, bytes) => void (kind === FRAME.data ? parts.push(Buffer.from(bytes)) : done(kind)))
      const to = new Writable({ highWaterMark: 65_536, write(piece, _, next) { read(piece); setTimeout(next, wait) } })
      void carry({ from, to }, join(places("acme", root).run, "door.sock"))
    })
    from.write(Buffer.concat([frame(FRAME.open, 1), frame(FRAME.data, 1, Buffer.from("GET /big HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"))]))
    expect(await ended).toBe(FRAME.end)
    expect(sha(Buffer.concat(parts).subarray(-big.length))).toBe(sha(big))
    from.end()
  }
}, 20_000)

test("an app that sends no more still gets the answer", async () => {
  const at = factory("listens")
  // Answers when it has everything, which it only knows from the end. The first look at the door is a call without a word.
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    let all = ""
    socket.on("data", (bytes) => { all += bytes }).on("end", () => socket.end(all && `you sent ${all}`)).on("error", () => {})
  }).listen(at.door)
  await new Promise((done) => server.once("listening", done))
  const app = start(["--factory", "listens"])
  await app.greeted
  let text = ""
  const ended = new Promise((done) => { const channel = app.open({ data: (bytes) => { text += bytes }, over: done }); channel.send("three words here"); channel.end() })
  expect([await ended, text]).toEqual([FRAME.end, "you sent three words here"])
  await new Promise((done) => { server.close(done) })
})

test("a slow door holds back its own channel: alone it waits, beside others it is broken off", async () => {
  const at = factory("slow"), pieces: Buffer[] = []
  let reads = false
  const server: Server = createServer((socket) => {
    socket.on("data", (bytes) => { pieces.push(Buffer.from(bytes)); if (!reads) socket.pause(); else return; const again = setInterval(() => { if (reads) { clearInterval(again); socket.resume() } }, 10) })
    socket.on("error", () => {})
  }).listen(at.door)
  await new Promise((done) => server.once("listening", done))

  const app = start(["--factory", "slow"])
  await app.greeted
  const before = app.memoryMb(), piece = Buffer.alloc(FRAME.mostBytes, "project "), count = 640
  const upload = app.open({ data() {}, over() {} })
  const sending = (async () => { for (let i = 0; i < count; i++) await upload.send(piece) })()
  await Bun.sleep(1_000)
  const waiting = app.memoryMb()
  console.log(`40 MB to a door that does not read: the bridge went from ${before} to ${waiting} MB.`)
  expect(waiting - before).toBeLessThan(24)
  reads = true
  await sending
  while (pieces.reduce((sum, one) => sum + one.length, 0) < piece.length * count) await Bun.sleep(10)
  expect(sha(Buffer.concat(pieces))).toBe(sha(Buffer.alloc(piece.length * count, "project ")))
  upload.breakOff()

  reads = false
  let broken: number | null = null, other = ""
  const beside = app.open({ data: (bytes) => { other += bytes }, over() {} })
  const stuck = app.open({ data() {}, over: (kind) => { broken = kind } })
  for (let i = 0; i < count && broken === null; i++) await stuck.send(piece)
  while (broken === null) await Bun.sleep(5)
  expect(broken as number).toBe(FRAME.gone)
  // The other one goes on.
  const had = pieces.length
  beside.send("still here")
  while (!pieces.slice(had).some((one) => one.toString().includes("still here"))) await Bun.sleep(5)
  expect(other).toBe("")
  // Otherwise the stand-in, which does not read, may never see that everybody left.
  reads = true
  await app.close()
  await new Promise((done) => { server.close(done) })
}, 20_000)

test("a door that goes away and comes back", async () => {
  const at = factory("restarts"), serve = () => Bun.serve({ unix: at.door, fetch: () => new Response("here") } as unknown as Parameters<typeof Bun.serve>[0])
  let one = serve()
  const app = start(["--factory", "restarts"])
  await app.greeted
  expect(await app.ask("/")).toMatchObject({ text: expect.stringContaining("here") })
  one.stop(true); rmSync(at.door, { force: true })
  expect(await app.ask("/")).toBe("gone")
  one = serve()
  expect(await app.ask("/")).toMatchObject({ text: expect.stringContaining("here") })
  one.stop(true)
})

test("how it ends: 1 after bytes that are no frame, 0 when the app is gone", async () => {
  for (const bytes of [Buffer.from("GET / HTTP/1.1\r\n"), Buffer.concat([frame(FRAME.open, 1), frame(FRAME.open, 1)])]) {
    const app = start()
    await app.greeted
    app.write(bytes)
    expect(await app.child.exited).toBe(1)
  }
  // Nobody reads any more, and the way in stays open: this is what a cut line can look like.
  const child = Bun.spawn(["/bin/sh", "-c", `"$@" | head -c 40 >/dev/null; echo "\${PIPESTATUS:-ended}"`, "sh", process.execPath, join(import.meta.dir, "bridge-main.ts"), root, "--factory", "acme"], { stdin: "pipe", stdout: "pipe" })
  child.stdin.write(Buffer.concat([frame(FRAME.open, 1), frame(FRAME.data, 1, Buffer.from("GET /big HTTP/1.1\r\nHost: localhost\r\n\r\n"))])); child.stdin.flush()
  expect(await Promise.race([child.exited.then(() => "ended"), Bun.sleep(5_000).then(() => "hangs")])).toBe("ended")
})
