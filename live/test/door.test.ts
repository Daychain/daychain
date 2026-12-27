// The door of the keeper with real connections, and the files with secrets.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { askKeeper, askOnce, doorAt, openDoor } from "../src/keeper/door"
import { createHanded } from "../src/keeper/handed"
import { indexOf, netOf, useRange, wall } from "../src/keeper/net"
import { Later, Stop } from "../src/words"

const ends: (() => unknown)[] = []
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end() })
const folder = (below = tmpdir()) => { const at = mkdtempSync(join(below, "dc-door-")); ends.push(() => rmSync(at, { recursive: true, force: true })); return at }

describe("the door", () => {
  const open = async (answer: Parameters<typeof openDoor>[1]) => { const path = join(folder(), "acme", "door.sock"), door = await openDoor(path, answer); ends.push(door.close); return { path, line: doorAt(path) } }
  test("a secret comes beside the order, never in it", async () => {
    let written = "", got = new Map<string, string>()
    const { line, path } = await open(async (ask, more) => { written = JSON.stringify(ask); got = new Map(more.secrets); return { fine: true } })
    expect(await askOnce(line, { ask: "order", order: { do: "stop", id: "x", place: "a.b.c", by: "person:a" }, secrets: ["PAY"] }, { secrets: new Map([["PAY", "a value\nwith two lines"]]) })).toEqual({ fine: true })
    expect(got.get("PAY")).toBe("a value\nwith two lines")
    expect(written).not.toContain("a value")
    expect(statSync(path).mode & 0o777).toBe(0o660)
  })
  test("a large image arrives whole, and half of one is not taken for all", async () => {
    let why = ""
    const { line, path } = await open(async (_, more) => { let size = 0; try { for await (const part of more.bytes) size += part.length } catch (error) { why = (error as Error).message; throw error } return size })
    const release = {} as never, parts = Array.from({ length: 300 }, (_, i) => Buffer.alloc(10_000 + i, i))
    expect(await askOnce<number>(line, { ask: "bring", release, bytes: 1 }, { bytes: (async function* () { yield* parts })() })).toBe(parts.reduce((sum, part) => sum + part.length, 0))
    await new Promise<void>(resolve => { const socket = connect(path); socket.on("close", () => resolve()); socket.write('{"ask":"bring","bytes":1}\n'); socket.end(Buffer.from([0, 0, 1, 0, 1, 2, 3])) })
    await Bun.sleep(20)
    expect(why).toBe("The connection ended before everything had arrived.")
  })
  test("news come as they happen, and end when nobody listens any more", async () => {
    let over = false
    const { line } = await open(async (_, more) => (async function* () { for (let n = 1; !more.signal.aborted; n++) { yield { id: n }; await Bun.sleep(5) } over = true })())
    const stop = new AbortController(), got: unknown[] = []
    for await (const event of askKeeper(line, { ask: "events", after: 0 }, { signal: stop.signal })) { got.push(event); if (got.length === 3) stop.abort() }
    await Bun.sleep(50)
    expect([got.length, over]).toEqual([3, true])
  })
  test("only a plain sentence is a sentence for people", async () => {
    const { line, path } = await open(async ask => { throw ask.ask === "look" ? new Stop("There is not enough memory.") : new Error("boom") })
    expect(askOnce(line, { ask: "look" })).rejects.toThrow("There is not enough memory.")
    expect(askOnce(line, { ask: "places" })).rejects.toThrow("Something unexpected happened: boom")
    expect(await new Promise(resolve => { const socket = connect(path, () => socket.write("nonsense\n")); socket.on("data", part => resolve(part.toString())) })).toContain("That was not a question.")
  })
  test("no answer, a broken line and no room are never a verdict", async () => {
    const asked = (line: ReturnType<typeof doorAt>) => askOnce(line, { ask: "look" }).then(() => null, error => error)
    const nobody = await asked(doorAt(join(folder(), "none")))
    expect([nobody instanceof Later, nobody.message]).toEqual([true, "The keeper does not answer. Its service may be stopped."])
    // As when the program is ended hard: the question is not read, so the other side sees the line break.
    for (const said of ["", '{"ok":true,"val']) {
      const path = join(folder(), "door.sock"), broken = createServer(socket => { socket.on("error", () => {}); if (said) socket.write(said); setTimeout(() => socket.destroy(), 20) })
      await new Promise<void>(resolve => broken.listen(path, resolve))
      ends.push(() => broken.close())
      const cut = await asked(doorAt(path))
      expect([cut instanceof Later, cut.message]).toEqual([true, "The keeper ended the connection without an answer."])
    }
    const { line } = await open(async () => { throw new Later("There is not enough memory.") }), full = await asked(line)
    expect([full instanceof Later, full.message]).toEqual([true, "There is not enough memory."])
  })
  test("what could not be sent whole is said so", async () => {
    const { line } = await open(async (_, more) => { for await (const _ of more.bytes); return "all of it" })
    const bytes = (async function* () { yield Buffer.from("half"); throw new Stop("The image could not be read.") })()
    expect(askOnce(line, { ask: "bring", release: {} as never, bytes: 8 }, { bytes })).rejects.toThrow("Not all of it could be sent. The image could not be read.")
  })
})

describe("secrets", () => {
  const key = Buffer.alloc(32, 7), user = { uid: process.getuid!(), gid: process.getgid!() }
  const store = (home: string, k: Uint8Array = key) => { mkdirSync(join(home, "run/handed"), { recursive: true }); return createHanded({ home, run: join(home, "run"), key: k, user, inMemory: false }) }
  test("lie in files that only the product can read, and an old one goes", () => {
    const home = folder(), handed = store(home), at = handed.put("a.b.c-1", new Map([["A", "one"], ["B", "two"]]))
    expect([readFileSync(join(at, "A"), "utf8"), statSync(join(at, "A")).mode & 0o777, statSync(join(at, "..")).mode & 0o777]).toEqual(["one", 0o400, 0o700])
    handed.put("a.b.c-1", new Map([["A", "new"]]))
    expect(readdirSync(at)).toEqual(["A"])
    handed.take("a.b.c-1")
    expect(readdirSync(join(home, "run/handed"))).toEqual([])
  })
  test("the sealed copy opens with its key and its name only", () => {
    const home = folder(), handed = store(home)
    handed.seal("a.b.c-1", new Map([["A", "the value"]]))
    const file = join(home, "sealed/a.b.c-1.bin"), bytes = readFileSync(file)
    expect(bytes.includes("the value")).toBe(false)
    expect(handed.open("a.b.c-1")).toEqual(new Map([["A", "the value"]]))
    expect(handed.open("a.b.c-2")).toBeNull()
    writeFileSync(join(home, "sealed/a.b.c-2.bin"), bytes)
    expect(() => handed.open("a.b.c-2")).toThrow("cannot be opened with this server's key")
    expect(() => store(home, Buffer.alloc(32, 8)).open("a.b.c-1")).toThrow("cannot be opened with this server's key")
    bytes[30]! ^= 1
    writeFileSync(file, bytes)
    expect(() => handed.open("a.b.c-1")).toThrow("cannot be opened")
  })
  // Many Linux systems keep /tmp in memory. /var/tmp has to survive a restart, so it is on a disk.
  const put = (home: string) => { mkdirSync(join(home, "run/handed"), { recursive: true }); return createHanded({ home, run: join(home, "run"), key, user }).put("a.b.c-1", new Map([["A", "x"]])) }
  test("are not written to a disk", () => {
    const home = folder("/var/tmp")
    expect(() => put(home)).toThrow("not in memory")
    expect(readdirSync(join(home, "run/handed"))).toEqual([])
  })
  test.skipIf(process.platform !== "linux")("are written to a folder in memory", () => expect(readFileSync(join(put(folder("/dev/shm")), "A"), "utf8")).toBe("x"))
  test("a name cannot lead out of the folder", () => { const handed = store(folder()); for (const name of ["../x", "a/b", "", ".x"]) expect(() => handed.put(name, new Map())).toThrow(); expect(() => handed.put("a.b.c-1", new Map([["../x", "y"]]))).toThrow("a name that a program cannot get") })
})

test("each place has a network of its own, and an address says which", () => {
  expect(netOf(0)).toMatchObject({ subnet: "10.213.0.0/27", gateway: "10.213.0.1", bridge: "dcl000" })
  expect(netOf(9)).toMatchObject({ subnet: "10.213.1.32/27", gateway: "10.213.1.33" })
  for (const n of [0, 7, 8, 2047]) expect([indexOf(netOf(n).address(6)), indexOf(`::ffff:${netOf(n).address(30)}`)]).toEqual([n, n])
  expect([indexOf("10.214.0.1"), indexOf("nonsense")]).toEqual([null, null])
  expect(() => netOf(2048)).toThrow("no free network")
  expect(wall()).toContain('iifname != "dcl*" accept')
})

test("a second keeper on the same server has networks and a wall of its own", () => {
  try {
    useRange("10.215")
    expect(netOf(9)).toMatchObject({ subnet: "10.215.1.32/27", bridge: "dcrd7009" })
    expect([indexOf("10.215.0.6"), indexOf("10.213.0.6")]).toEqual([0, null])
    // The kernel takes at most 15 characters for the name of a bridge.
    expect(netOf(2047).bridge.length).toBeLessThanOrEqual(15)
    expect(wall()).toContain("table inet dc_live_10_215 {")
    expect(wall()).toContain('iifname != "dcrd7*" accept')
    expect(wall()).not.toMatch(/dc_live \{|10\.213|dcl/)
    for (const wrong of ["10.256", "192.168", "10.1.2", "10.x; drop"]) expect(() => useRange(wrong)).toThrow("A range is written like")
  } finally { useRange("10.213") }
})
