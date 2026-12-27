import { expect, test } from "bun:test"
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("several that wait for the same lock get it one after the other, and a killed one leaves it free", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-lock-")), out = join(folder, "out"), files = join(import.meta.dir, "../../src/update/files.ts")
  const take = (name: string, ms: number) => Bun.spawn([process.execPath, "-e", `
    import { appendFileSync } from "node:fs"
    import { onlyOne } from ${JSON.stringify(files)}
    const lock = onlyOne(${JSON.stringify(join(folder, "lock"))}, new Error("busy"), 10_000)
    appendFileSync(${JSON.stringify(out)}, "in ${name}\\n")
    await Bun.sleep(${ms})
    appendFileSync(${JSON.stringify(out)}, "out ${name}\\n")
    lock.release()`], { stdout: "ignore", stderr: "ignore" })
  try {
    appendFileSync(out, "")
    const killed = take("killed", 60_000)
    while (!readFileSync(out, "utf8")) await Bun.sleep(5)
    const others = ["a", "b", "c", "d"].map(name => take(name, 20))
    await Bun.sleep(300)
    killed.kill("SIGKILL")
    expect(await Promise.all(others.map(({ exited }) => exited))).toEqual([0, 0, 0, 0])
    const [, ...lines] = readFileSync(out, "utf8").trim().split("\n")
    expect(lines).toHaveLength(8)
    for (let i = 0; i < lines.length; i += 2) expect(lines[i + 1]).toBe(lines[i]!.replace("in", "out"))
  } finally { rmSync(folder, { recursive: true, force: true }) }
}, 30_000)
