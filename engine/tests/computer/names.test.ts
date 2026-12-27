// File names that a repository may have, there and back through a real computer.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Computer } from "../../src/contract.ts"
import { listFiles } from "../../src/run/collect.ts"
import { driver, lease, ready, recipe } from "./support.ts"

setDefaultTimeout(90_000)

const names = ["plain.txt", "with space.txt", "back\\slash.txt", "two\nlines.txt", "ends\\n", "-rf", "*", "it's \"quoted\".txt", "$(touch x)", "é 日本.txt", "= run", "= other", "deep/er\\/in\nside.txt"]

let source: string
beforeAll(() => {
  source = mkdtempSync(join(tmpdir(), "daychain-names-"))
  mkdirSync(join(source, "deep/er\\"), { recursive: true })
  for (const name of names) writeFileSync(join(source, name), name)
  chmodSync(join(source, "two\nlines.txt"), 0o755)
})
afterAll(() => rmSync(source, { recursive: true, force: true }))

test.skipIf(!ready)("every file is listed under its own name, with what is in it and whether it may be run", async () => {
  const computer = (await driver.create({ recipe: recipe(), source, lease })) as unknown as Computer
  try {
    await computer.start()
    const { files, other } = await listFiles(computer)
    expect([...files.keys()].sort()).toEqual([...names].sort())
    expect([...other]).toEqual([])
    const hash = (name: string): string => new Bun.CryptoHasher("sha256").update(name).digest("hex")
    for (const [name, file] of files) expect([name, file]).toEqual([name, { hash: hash(name), run: name === "two\nlines.txt" }])
    // Changed inside, it is still the same file, and nothing else is.
    expect((await computer.exec(["sh", "-c", 'printf new > "$1"', "sh", "back\\slash.txt"])).exitCode).toBe(0)
    const after = (await listFiles(computer)).files
    expect([...after].filter(([name, file]) => files.get(name)!.hash !== file.hash).map(([name]) => name)).toEqual(["back\\slash.txt"])
  } finally {
    await computer.destroy()
  }
})
