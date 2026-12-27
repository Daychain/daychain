// What a set-up made serves the next computers, and nothing else does.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { containerDriver } from "../../src/computer/container.ts"
import type { Computer } from "../../src/computer/contract.ts"
import { docker } from "../../src/computer/docker.ts"
import { memoryLimiter } from "../../src/computer/limiter.ts"
import { basisOf, fits, type Listing } from "../../src/computer/prepared.ts"
import { lease as run, leftovers, otherLeases, ready, recipe } from "./support.ts"

setDefaultTimeout(90_000)
const listing = (files: Record<string, string>): Listing => new Map(Object.entries(files))
const said = (...words: string[]) => words.map((word) => `${word}\0`).join("")

describe("what a set-up depends on", () => {
  const project = { app: "folder", "app/package.json": "a", "app/lock": "b", "app/src": "folder", "app/src/main.js": "c", docs: "folder", "docs/x.md": "d" }
  const basis = basisOf(said("read", "app/package.json", "read", "app/lock", "made", "work/app/deps", "made", "home/.cache"), listing(project), true)!

  test("is the files it read and the names beside and above them", () => {
    expect(basis.made).toEqual(["work/app/deps", "home/.cache"])
    expect(fits(basis, listing(project))).toBe(true)
    // The work of a task: code, a new file further down, a document.
    expect(fits(basis, listing({ ...project, "app/src/main.js": "other", "app/src/new.js": "x", "docs/x.md": "y" }))).toBe(true)
    expect(fits(basis, listing({ ...project, "app/lock": "other" }))).toBe(false)
    const { "app/lock": _, ...without } = project
    expect(fits(basis, listing(without))).toBe(false)
    // It may have looked for these and gone on because they were not there.
    expect(fits(basis, listing({ ...project, "app/.toolrc": "x" }))).toBe(false)
    expect(fits(basis, listing({ ...project, "workspace.yaml": "x" }))).toBe(false)
  })

  test("is also a folder that it listed, a link, and a file that it wrote to", () => {
    const more = { ...project, "app/link": "link:src" }, wide = basisOf(said("read", "app/src", "changed", "app/lock", "made", "work/app/src/made"), listing(more), true)!
    expect(wide.made).toEqual(["work/app/lock", "work/app/src/made"])
    expect(fits(wide, listing(more))).toBe(true)
    expect(fits(wide, listing({ ...more, "app/src/new.js": "x" }))).toBe(false)
    expect(fits(wide, listing({ ...more, "app/link": "link:../docs" }))).toBe(false)
    expect(fits(wide, listing({ ...more, "app/lock": "other" }))).toBe(false)
  })

  test("is every file when reading leaves no trace on the disk", () => {
    const blind = basisOf(said("made", "work/app/deps"), listing(project), false)!
    expect(fits(blind, listing(project))).toBe(true)
    expect(fits(blind, listing({ ...project, "docs/x.md": "y" }))).toBe(false)
  })

  test("cannot be told when it removed a file, and what it made may not be there already", () => {
    expect(basisOf(said("gone", "app/lock"), listing(project), true)).toBeNull()
    expect(basisOf(said("read", "app/lock").slice(0, -1), listing(project), true)).toBeNull()
    const deep = basisOf(said("made", "work/app/src/out"), listing(project), true)!
    expect(fits(deep, listing(project))).toBe(true)
    expect(fits(deep, listing({ ...project, "app/src/out": "folder" }))).toBe(false)
    const { "app/src": _, "app/src/main.js": __, ...without } = project
    expect(fits(deep, listing(without))).toBe(false)
  })
})

describe.skipIf(!ready)("a computer whose set-up ran before", () => {
  const lease = `${run}-kept`, driver = containerDriver(memoryLimiter(512))
  // Slow enough to be worth keeping, and different each time it runs.
  const setup = [["sh", "-c", `sleep 3.2 && cat packages.txt > /dev/null && mkdir -p deps/bin && head -c 12 /dev/urandom | od -An -tx1 > deps/stamp && ln deps/stamp deps/same && ln -s ../stamp deps/bin/tool && chmod 750 deps/bin && echo more >> lock.txt && echo home > "$HOME/.tool" && echo tmp > /tmp/made`]]
  let root = ""
  const source = (name: string, files: Record<string, string> = {}): string => {
    const folder = join(root, name)
    if (name !== "clean") cpSync(join(root, "clean"), folder, { recursive: true })
    for (const [path, text] of Object.entries({ ...(name === "clean" ? { "packages.txt": "one\n", "lock.txt": "lock\n", "src/main.js": "1\n" } : {}), ...files })) { mkdirSync(join(folder, path, ".."), { recursive: true }); writeFileSync(join(folder, path), text) }
    return folder
  }
  const volumes = async () => (await docker(["volume", "ls", "-q", "--filter", `label=dev.daychain.lease=${lease}`])).split("\n").filter(Boolean)
  const look = async (computer: Computer) => (await computer.exec(["sh", "-c", "cat deps/bin/tool lock.txt ~/.tool /tmp/made; stat -c '%a %U' deps/bin deps/stamp"])).stdout
  async function inOne<T>(folder: string, clean: boolean, use: (computer: Computer) => Promise<T>, changes: Parameters<typeof recipe>[0] = {}, secrets = {}): Promise<T> {
    const computer = await driver.create({ recipe: recipe({ setup, ...changes }), source: folder, lease, clean, secrets })
    try { return await use(computer) } finally { await computer.destroy() }
  }
  let first = ""
  beforeAll(() => { root = mkdtempSync(join(tmpdir(), "daychain-prepared-")); source("clean") })
  afterAll(async () => { await driver.close!(); rmSync(root, { recursive: true, force: true }) })

  test("gets what that made, and nothing of what was done with it since", async () => {
    first = await inOne(join(root, "clean"), true, async (computer) => {
      const made = await look(computer)
      // This is what a task may do to its own.
      await computer.exec(["sh", "-c", "echo spoiled > deps/stamp; echo spoiled > ~/.tool; echo spoiled > src/main.js; touch deps/extra; rm /tmp/made"])
      return made
    })
    expect(first).toContain("lock\nmore\nhome\ntmp\n750 node\n644 node\n")
    expect(await volumes()).toHaveLength(1)
    await inOne(join(root, "clean"), true, async (computer) => {
      expect(await look(computer)).toBe(first)
      expect((await computer.exec(["sh", "-c", "ls deps; cat src/main.js"])).stdout).toBe("bin\nsame\nstamp\n1\n")
      await computer.exec(["sh", "-c", "echo spoiled again > deps/stamp"])
    })
    // Neither of the two reached the third, which also holds the work of a task.
    await inOne(source("worked", { "src/main.js": "2\n", "src/new.js": "3\n" }), false, async (computer) => {
      expect(await look(computer)).toBe(first)
      expect((await computer.exec(["sh", "-c", "cat src/*.js"])).stdout).toBe("2\n3\n")
    })
    expect(await volumes()).toHaveLength(1)
  })

  test("is prepared anew when the files behind it changed, and what a task brings along is never kept", async () => {
    const changed = source("changed", { "packages.txt": "one\ntwo\n" }), [one, two] = [await inOne(changed, false, look), await inOne(changed, false, look)]
    expect(new Set([first, one, two]).size).toBe(3)
    // With a secret at hand the set-up could have written it down.
    const secret = { secrets: ["TOKEN"] }, value = { TOKEN: "correct-horse-battery" }
    expect(await inOne(join(root, "clean"), true, look, secret, value)).not.toBe(await inOne(join(root, "clean"), true, look, secret, value))
    const [before] = await volumes()
    expect(await volumes()).toEqual([before!])
    // Once the project itself holds the change, its set-up takes the place of the old one.
    const merged = await inOne(changed, true, look)
    expect(await inOne(changed, false, look)).toBe(merged)
    const after = await volumes()
    expect(after).toHaveLength(1)
    expect(after).not.toEqual([before!])
  })

  test("is prepared all the same when what was kept is lost", async () => {
    const changed = join(root, "changed"), [id] = await volumes()
    await docker(["volume", "rm", id!])
    const made = await inOne(changed, false, look)
    expect(made).toContain("lock\nmore\nhome\ntmp\n750 node\n644 node\n")
    // Asking for it made an empty one by that name.
    expect((await docker(["volume", "ls", "-q"])).split("\n")).not.toContain(id!)
  })

  test("leaves what is kept alone when it sweeps, and a later engine removes it", async () => {
    await inOne(join(root, "clean"), true, look)
    const others = await otherLeases(lease), [id] = await volumes()
    expect(await driver.sweep(others)).toEqual([])
    expect(await containerDriver(memoryLimiter(0)).sweep(others)).toEqual([id!])
    await inOne(join(root, "clean"), true, look)
    await driver.close!()
    expect(await leftovers(lease)).toEqual([])
  })
})
