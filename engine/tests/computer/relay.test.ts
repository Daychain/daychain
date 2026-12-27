// The engine's end of the relay against another end that does not play along.
// A script stands in for docker, so this needs no container engine.
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startRelay } from "../../src/computer/relay.ts"

const folder = mkdtempSync(join(tmpdir(), "daychain-relay-"))
const path = process.env.PATH
afterAll(() => {
  process.env.PATH = path
  rmSync(folder, { recursive: true })
})

/** Starts a relay whose other end is this perl code. `frame(type, id, data)` is there to use. */
async function against(code: string) {
  const start = `$| = 1; sub frame { print pack("a N N", $_[0], $_[1], length $_[2]) . $_[2] } frame("P", 0, pack "N", 0);`
  writeFileSync(join(folder, "docker"), `#!/usr/bin/perl\n${start}\n${code}\n`, { mode: 0o755 })
  process.env.PATH = `${folder}:${path}`
  return startRelay("none", null)
}

test("credit without end closes the relay instead of filling memory", async () => {
  const relay = await against(`for (1 .. 50) { select undef, undef, undef, 0.02; frame("W", 1, pack "N", 262144) } sleep 30`)
  const stream = await relay.connect(3000)
  stream.on("error", () => {})
  const closed = new Promise((resolve) => stream.on("close", () => resolve("closed")))
  const before = process.memoryUsage().rss
  const block = Buffer.alloc(1 << 20)
  const fill = () => {
    while (!stream.destroyed && stream.write(block));
  }
  stream.on("drain", fill)
  fill()
  expect(await closed).toBe("closed")
  expect(relay.alive()).toBe(false)
  expect(process.memoryUsage().rss - before).toBeLessThan(64 << 20)
})

test("a connection that nobody answers is given up", async () => {
  const relay = await against("sleep 30")
  const started = Date.now()
  expect(await relay.connect(3000).then(() => "connected", (error: Error) => error.message)).toBe("Nothing took the connection within 5 seconds.")
  expect(Date.now() - started).toBeLessThan(8000)
  relay.close()
}, 10_000)
