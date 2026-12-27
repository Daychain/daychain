import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Grant } from "../../src/contract.ts"
import { guards, matches } from "../../src/core/globs.ts"
import { client, coder, factory, folderComputer } from "./support.ts"

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function session(files: Record<string, string | Uint8Array>, grant: Partial<Grant> = {}) {
  const box = folderComputer(files)
  await box.ready
  const hub = factory()
  cleanups.push(() => hub.server.stop(), () => box.computer.destroy())
  const given = coder(grant)
  hub.ledger.open(given.attempt)
  return { ...box, ...hub, ...client(hub.server.open(given, box.computer)) }
}

describe("read", () => {
  test("shows numbered lines, a range, and where the rest is", async () => {
    const { call } = await session({ "src/a.ts": "one\ntwo\nthree\nfour\n" })
    expect(await call("read", { path: "src/a.ts" })).toEqual({ ok: true, text: "1\tone\n2\ttwo\n3\tthree\n4\tfour" })
    expect((await call("read", { path: "src/a.ts", from: 2, lines: 2 })).text).toBe('2\ttwo\n3\tthree\n\n[More: read {"path":"src/a.ts","from":4} for the rest (4 lines in all)]')
    expect((await call("read", { path: "src/a.ts", from: 9 })).text).toContain("only 4 lines")
  })

  test("bounds a large file and refuses what is not text", async () => {
    const { call } = await session({ "big.txt": `${"x".repeat(99)}\n`.repeat(5000), "pic.bin": new Uint8Array([0, 255, 1]), "empty.txt": "" })
    const big = await call("read", { path: "big.txt", lines: 2000 })
    expect(big.text.length).toBeLessThan(45_000)
    expect(big.text).toContain("5000 lines in all")
    expect((await call("read", { path: "pic.bin" })).text).toContain("not a text file")
    expect((await call("read", { path: "nope.txt" })).text).toContain("does not exist")
    expect((await call("read", { path: "empty.txt" })).text).toContain("empty")
  })

  for (const path of ["../secret", "/etc/passwd", "~/.ssh/id_rsa", "src/../../secret", "src/\u0000a", "/"]) {
    test(`never leaves the project for ${JSON.stringify(path)}`, async () => {
      const { call, calls } = await session({ "src/a.ts": "x" })
      expect((await call("read", { path })).ok).toBe(false)
      expect(calls).toMatchObject([{ tool: "read", ok: false, denied: true }])
    })
  }

  test("does not follow a link out of the project, but does inside it", async () => {
    const { call, root, calls } = await session({ "src/a.ts": "inside" })
    symlinkSync("/etc", join(root, "out"))
    symlinkSync("a.ts", join(root, "src/b.ts"))
    symlinkSync("/nowhere/at/all", join(root, "src/gone"))
    expect((await call("read", { path: "out/hosts" })).text).toContain("outside the project")
    expect((await call("read", { path: "src/gone" })).text).toContain("leads nowhere")
    expect(calls.every((entry) => entry.denied)).toBe(true)
    expect((await call("read", { path: "src/b.ts" })).text).toBe("1\tinside")
  })
})

describe("what may be changed", () => {
  // The same table as the plan and the merge use, so that no path is allowed in one place and refused in another.
  const cases: [write: string[], deny: string[], path: string, allowed: boolean][] = [
    [["app/[id]/page.tsx"], [], "app/[id]/page.tsx", true], [["src/"], [], "src/a/b.ts", true], [["./src/a.ts"], [], "src/a.ts", true], [["src/**"], [], "src/a.ts", true],
    [["src/*.ts"], [], "src/a/b.ts", false], [["src/**"], ["src/tests"], "src/tests/a.ts", false], [["src/**"], ["src/Tests/**"], "src/tests/a.ts", false], [["**"], ["app/[id]/page.test.tsx"], "app/[id]/page.test.tsx", false],
    [["**"], [], ".daychain/project.yaml", false], [["!src/a.ts"], [], "src/b.ts", false],
  ]
  for (const [write, deny, path, allowed] of cases) test(`${path} with ${write} and without ${deny.join() || "anything"}: ${allowed}`, async () => {
    const { call } = await session({ "src/a.ts": "x" }, { write, deny })
    expect((await call("write", { path, content: "y" })).ok).toBe(allowed)
    expect(matches(path, write) && !guards([".git", ".daychain", ...deny].flatMap(glob => [glob, `${glob}/**`]), path)).toBe(allowed)
  })

  test("a zero byte is refused, because git would hide the whole file from review", async () => {
    const { call, root } = await session({ "src/a.ts": "one" })
    expect(await call("write", { path: "src/b.ts", content: "a\0b" })).toMatchObject({ ok: false, text: expect.stringContaining("zero byte") })
    expect((await call("edit", { path: "src/a.ts", old: "one", new: "t\0o" })).ok).toBe(false)
    expect(existsSync(join(root, "src/b.ts"))).toBe(false)
  })
})

describe("search", () => {
  const files = { "src/a.ts": "const x = 1\nconst Total = x\n", "src/b.ts": "a.b\naxb\n", "docs/a.md": "const in docs\n", "node_modules/m/i.js": "const hidden\n", "pic.bin": new Uint8Array([0, 99, 111, 110, 115, 116, 10]) }

  test("finds text and says where, without node_modules or binary files", async () => {
    const { call } = await session(files)
    const found = (await call("search", { text: "const" })).text.split("\n").sort()
    expect(found).toEqual(["docs/a.md:1:const in docs", "src/a.ts:1:const x = 1", "src/a.ts:2:const Total = x"])
    expect((await call("search", { text: "const", path: "src" })).text).not.toContain("docs")
    expect((await call("search", { text: "const", name: "*.md" })).text).toBe("docs/a.md:1:const in docs")
  })

  test("text is exact unless a pattern is asked for", async () => {
    const { call } = await session(files)
    expect((await call("search", { text: "a.b" })).text).toBe("src/b.ts:1:a.b")
    expect((await call("search", { text: "a.b", pattern: true })).text).toContain("axb")
    expect((await call("search", { text: "total" })).text).toBe("Nothing found.")
    expect((await call("search", { text: "total", anyCase: true })).text).toContain("Total")
    expect((await call("search", { text: "a(", pattern: true })).text).toContain("The search also said")
  })

  test("text that looks like an option or a shell command is only text", async () => {
    const { call, root } = await session({ "a.txt": "-r $(touch pwned) `id`\n" })
    expect((await call("search", { text: "-r $(touch pwned)" })).text).toContain("a.txt:1:")
    await call("search", { name: "$(touch pwned)" })
    expect(existsSync(join(root, "pwned"))).toBe(false)
  })

  test("lists files by part of a name or by glob, and bounds the list", async () => {
    const many = Object.fromEntries(Array.from({ length: 250 }, (_, index) => [`many/${index}.txt`, "x"]))
    const { call } = await session({ ...files, ...many })
    expect((await call("search", { name: "src/**/*.ts" })).text).toBe("src/a.ts\nsrc/b.ts")
    expect((await call("search", { name: "A.M" })).text).toBe("docs/a.md")
    const all = (await call("search", { name: "many/" })).text
    expect(all.split("\n").filter((line) => line.endsWith(".txt"))).toHaveLength(200)
    expect(all).toContain("more results")
  })

  test("does not look behind links that lead out", async () => {
    const { call, root } = await session({ "a.txt": "localhost here" })
    symlinkSync("/etc", join(root, "out"))
    expect((await call("search", { text: "localhost" })).text).toBe("a.txt:1:localhost here")
    expect((await call("search", { text: "localhost", path: "out" })).ok).toBe(false)
  })
})

describe("edit and write", () => {
  test("replaces exact text once and notes the file", async () => {
    const { call, text, ledger } = await session({ "src/a.ts": "let a = 1\nlet b = $&\n" })
    expect((await call("edit", { path: "src/a.ts", old: "$&", new: "$1$&" })).text).toBe("Changed 1 place in src/a.ts, from line 2.")
    expect(await text("src/a.ts")).toBe("let a = 1\nlet b = $1$&\n")
    expect([...ledger.of(1).files]).toEqual(["src/a.ts"])
  })

  test("says why an edit does not fit and leaves the file alone", async () => {
    const { call, text } = await session({ "src/a.ts": "x x" })
    expect((await call("edit", { path: "src/a.ts", old: "x", new: "y" })).text).toContain("occurs 2 times")
    expect((await call("edit", { path: "src/a.ts", old: "z", new: "y" })).text).toContain("is not in src/a.ts")
    expect((await call("edit", { path: "src/a.ts", old: "", new: "y" })).ok).toBe(false)
    expect(await text("src/a.ts")).toBe("x x")
    expect((await call("edit", { path: "src/a.ts", old: "x", new: "y", all: true })).ok).toBe(true)
    expect(await text("src/a.ts")).toBe("y y")
  })

  test("two edits sent at once both survive", async () => {
    const { call, text } = await session({ "src/a.ts": "one two" })
    await Promise.all([call("edit", { path: "src/a.ts", old: "one", new: "1" }), call("edit", { path: "src/a.ts", old: "two", new: "2" })])
    expect(await text("src/a.ts")).toBe("1 2")
  })

  test("creates a file with its folders", async () => {
    const { call, text } = await session({})
    expect((await call("write", { path: "src/new/deep/c.ts", content: "" })).text).toBe("Created src/new/deep/c.ts.")
    expect(await text("src/new/deep/c.ts")).toBe("")
  })

  for (const path of ["README.md", "src/locked/a.ts", ".git/hooks/pre-commit", ".daychain/project.yaml", "src/../README.md", "../x", "src"]) {
    test(`refuses to write ${path}`, async () => {
      const { call, calls, root } = await session({ "README.md": "keep", "src/locked/a.ts": "keep" }, { write: ["src/**", ".git/**", ".daychain/**"] })
      expect((await call("write", { path, content: "bad" })).ok).toBe(false)
      expect(calls[0]!.denied).toBe(true)
      expect(existsSync(join(root, ".git"))).toBe(false)
      expect(existsSync(join(root, "..", "x"))).toBe(false)
    })
  }

  test("a link in an allowed folder does not widen what may be written", async () => {
    const { call, root, text } = await session({ "README.md": "keep", "lib/a.ts": "keep", "src/a.ts": "x" })
    symlinkSync("../README.md", join(root, "src/readme"))
    symlinkSync("../lib", join(root, "src/lib"))
    symlinkSync("/tmp", join(root, "src/tmp"))
    symlinkSync("../lib/new.ts", join(root, "src/new.ts"))
    for (const path of ["src/readme", "src/lib/a.ts", "src/lib/new.ts", "src/new.ts", "src/tmp/daychain-escape"]) expect([path, (await call("write", { path, content: "bad" })).ok]).toEqual([path, false])
    expect((await call("edit", { path: "src/readme", old: "keep", new: "bad" })).ok).toBe(false)
    expect([await text("README.md"), await text("lib/a.ts")]).toEqual(["keep", "keep"])
    expect(existsSync("/tmp/daychain-escape")).toBe(false)
  })

  test("a denied folder covers its contents even without a glob", async () => {
    const { call } = await session({ "src/tests/a.ts": "x" }, { deny: ["src/tests"] })
    expect((await call("write", { path: "src/tests/a.ts", content: "bad" })).ok).toBe(false)
  })

  test("a file that is not text cannot be damaged by an edit", async () => {
    const { call } = await session({ "src/a.bin": new Uint8Array([97, 255, 98]) })
    expect((await call("edit", { path: "src/a.bin", old: "a", new: "b" })).text).toContain("not a text file")
  })
})

test("without write globs there is no edit or write", async () => {
  const { call, list, calls } = await session({ "src/a.ts": "x" }, { write: [] })
  expect(await list()).not.toContain("edit")
  expect((await call("write", { path: "src/a.ts", content: "y" })).text).toBe("unknown tool: write")
  expect(calls[0]!.denied).toBe(true)
})

test("a session that may not see source has no file tools at all, and nothing says they exist", async () => {
  const { call, list } = await session({ "src/a.ts": "secret" }, { source: false })
  expect(await list()).toEqual(["task_get", "run", "say", "ask", "finish", "tool_search", "tool_call"])
  for (const name of ["read", "search", "edit", "write"]) {
    expect((await call(name, { path: "src/a.ts" })).text).toBe(`unknown tool: ${name}`)
    expect((await call("tool_call", { name, args: { path: "src/a.ts" } })).text).toBe(`unknown tool: ${name}`)
  }
})

test("a failure inside the computer does not tell the model about this machine", async () => {
  const { call, calls, root } = await session({ "src/a.ts": "x" })
  mkdirSync(join(root, "src/ro"))
  writeFileSync(join(root, "src/ro/a.ts"), "x")
  chmodSync(join(root, "src/ro/a.ts"), 0o444)
  const result = await call("write", { path: "src/ro/a.ts", content: "y" })
  expect(result.ok).toBe(false)
  expect(result.text).not.toContain(root)
  expect(calls[0]).toMatchObject({ ok: false, denied: false })
  expect(calls[0]!.note).toContain("EACCES")
})
