import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBus, type Envelope } from "../src/bus"

const made: string[] = []

/** A fresh directory. removeTempDirs() takes it away again. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dc-"))
  made.push(dir)
  return dir
}

/** Removes the directories made by tempDir(). Each test file that uses tempDir() calls this in afterAll. */
export function removeTempDirs() {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

/** A bus that also keeps everything published on it. */
export function recordingBus() {
  const bus = createBus(10_000, 0)
  const seen: Envelope[] = []
  bus.subscribe(e => void seen.push(e))
  return { bus, seen, take: () => seen.splice(0).map(e => e.event) }
}

/** A clock that only moves when told to. Starts on a ten-minute boundary. */
export function testClock(start = Date.UTC(2026, 0, 15, 12, 0, 0)) {
  let at = start
  return { now: () => at, start, advance: (ms: number) => void (at += ms), set: (ms: number) => void (at = ms) }
}
