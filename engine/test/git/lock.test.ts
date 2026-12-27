import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { LockedError, lockRepository, processStart } from "../../src/git/lock"

let common = ""
beforeEach(() => void (common = mkdtempSync(join(tmpdir(), "daychain-lock-"))))
afterEach(() => rmSync(common, { recursive: true, force: true }))
const lock = (owner: string, inspect?: (pid: number) => string) => lockRepository({ common, owner, now: () => 1000, ...(inspect ? { inspect } : {}) })

/** Starts another process that takes the lock and says so. */
async function other(owner: string) {
  const script = `const { lockRepository } = await import(${JSON.stringify(join(import.meta.dir, "../../src/git/lock.ts"))})
    lockRepository({ common: ${JSON.stringify(common)}, owner: ${JSON.stringify(owner)}, now: Date.now }); console.log("locked"); setInterval(() => {}, 1000)`
  const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "inherit" })
  const { value } = await child.stdout.getReader().read()
  expect(new TextDecoder().decode(value)).toContain("locked")
  return child
}

test("one holder at a time, named in the refusal, free after release", () => {
  const first = lock("engine one")
  expect(() => lock("engine two")).toThrow(LockedError)
  expect(() => lock("engine two")).toThrow(`engine one, process ${process.pid}`)
  first.release()
  const second = lock("engine two")
  // A late release by the old holder must not free the new one.
  first.release()
  expect(() => lock("engine three")).toThrow("engine two")
  second.release()
})

test("a real other process holds it until it is killed", async () => {
  const child = await other("elsewhere")
  try {
    expect(() => lock("me")).toThrow("elsewhere")
  } finally {
    child.kill("SIGKILL")
    await child.exited
  }
  lock("me").release()
})

test("a number reused by a later process is stale, an unknown process is not", () => {
  lock("old", () => "start A")
  expect(() => lock("new", () => "unknown")).toThrow("old")
  expect(() => lock("new", () => "start A")).toThrow("old")
  lock("new", () => "start B")
  expect(() => lock("third", () => "start B")).toThrow("new")
})

test("start marks are stable and tell processes apart", async () => {
  expect(processStart(process.pid)).toBe(processStart(process.pid))
  expect(processStart(process.pid)).not.toBe("unknown")
  // Process 1 belongs to the system. Not being allowed to signal it does not make it gone.
  expect(["gone", "unknown"]).not.toContain(processStart(1))
  const child = Bun.spawn(["/bin/sleep", "0"])
  await child.exited
  expect(processStart(child.pid)).toBe("gone")
})
