// @vitest-environment node
// A folder that a page brings to the factory, held against the real git: what comes out there is what was in the folder.

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { bundleOf } from "../../src/start/bundle"
import { look, nameFrom, sizeOf, tracked } from "../../src/start/folder"
import { hex, sha1 } from "../../src/start/sha1"

const made: string[] = []
afterEach(() => made.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })))
const folder = (): string => {
  const path = mkdtempSync(join(tmpdir(), "daychain-folder-"))
  made.push(path)
  return path
}
const git = (where: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=Anna", "-c", "user.email=anna@example.invalid", "-c", "core.hooksPath=/dev/null", ...args], { cwd: where, encoding: "utf8", env: { PATH: process.env.PATH!, HOME: "/var/empty", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" } })

function write(root: string, files: Record<string, string | Uint8Array>): string {
  for (const [path, words] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), words)
  }
  return root
}
/** What a browser gives for a chosen folder: every file, also the hidden ones, in no order of ours. */
function chosen(root: string, name = "garden-shop"): File[] {
  const files: File[] = []
  const walk = (at: string): void => {
    for (const each of readdirSync(at)) {
      const path = join(at, each)
      if (statSync(path).isDirectory()) walk(path)
      else files.push(Object.defineProperty(new File([readFileSync(path)], each), "webkitRelativePath", { value: `${name}/${relative(root, path)}` }))
    }
  }
  walk(root)
  return files.reverse()
}
async function unpacked(bundle: Blob): Promise<string> {
  const at = folder()
  writeFileSync(join(at, "it.bundle"), new Uint8Array(await bundle.arrayBuffer()))
  git(at, "clone", "--quiet", "--branch", "main", "it.bundle", "copy")
  git(join(at, "copy"), "bundle", "verify", "../it.bundle")
  git(join(at, "copy"), "fsck", "--strict")
  return join(at, "copy")
}

describe("the sum that git names things by", () => {
  it("is the same as everybody else's, however the pieces fall", () => {
    const words = new Uint8Array(100_000).map((_, i) => (i * 7919) & 255)
    for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_000])
      for (const step of [1 + (length >> 1), 63, 64, 1000]) {
        const mine = sha1()
        for (let at = 0; at < length; at += step) mine.add(words.subarray(at, Math.min(length, at + step)))
        expect(hex(mine.end())).toBe(createHash("sha1").update(words.subarray(0, length)).digest("hex"))
      }
  })
})

describe("a folder as one file", () => {
  it("comes out of git as it went in", async () => {
    const root = write(folder(), {
      "index.html": "<h1>Plants</h1>\n",
      "copy.html": "<h1>Plants</h1>\n",
      "empty.txt": "",
      "pictures/leaf.bin": new Uint8Array(300_000).map((_, i) => (i * i) & 255),
      "a/b/c/deep.txt": "deep\n",
      // Git's order is its own: "lib.js" stands before the folder "lib", and "lib-old" too.
      "lib/one.js": "1\n",
      "lib.js": "2\n",
      "lib-old": "3\n",
      "Grüße/Café.txt": "groß\n",
    })
    const found = (await look(chosen(root)))!
    const seen: number[] = []
    const copy = await unpacked(await bundleOf(found.pieces, { at: Date.UTC(2026, 0, 5), told: (done) => seen.push(done) }))
    for (const { path } of found.pieces) expect(readFileSync(join(copy, path)).equals(readFileSync(join(root, path))), path).toBe(true)
    expect(git(copy, "-c", "core.quotePath=false", "ls-files").trim().split("\n").sort()).toEqual(found.pieces.map(({ path }) => path).sort())
    expect(git(copy, "log", "--format=%s %cs").trim()).toBe("The folder as it was when it was brought here 2026-01-05")
    expect(seen.at(-1)).toBe(9)
    expect(found).toMatchObject({ name: "garden-shop", keys: [], left: 0, git: false })
  })

  it("leaves out what git leaves out, what programs made, and every key", async () => {
    const root = write(folder(), {
      ".gitignore": "dist/\n*.log\n!keep.log\n/only-here\n# a note\n\ndata/**/raw\n",
      "app.js": "1\n",
      "dist/app.js": "made\n",
      "run.log": "x\n",
      "keep.log": "y\n",
      "only-here": "z\n",
      "deep/only-here": "stays\n",
      "data/2026/raw": "r\n",
      "data/2026/fine": "f\n",
      "part/.gitignore": "secret-plan\n",
      "part/secret-plan": "s\n",
      "secret-plan": "belongs\n",
      "node_modules/left-pad/index.js": "theirs\n",
      ".env": "PAY_KEY=1234\n",
      ".env.local": "PAY_KEY=1234\n",
      ".env.example": "PAY_KEY=\n",
      "keys/server.pem": "-----BEGIN\n",
      ".npmrc": "//shop/:_authToken=abc\n",
      "part/.npmrc": "save-exact=true\n",
      ".DS_Store": "mac\n",
    })
    const found = (await look(chosen(root)))!
    expect(found.pieces.map(({ path }) => path)).toEqual([".env.example", ".gitignore", "app.js", "data/2026/fine", "deep/only-here", "keep.log", "part/.gitignore", "part/.npmrc", "secret-plan"])
    expect(found.keys.sort()).toEqual([".env", ".env.local", ".npmrc", "keys/server.pem"])
    const copy = await unpacked(await bundleOf(found.pieces, { at: 0 }))
    expect(existsSync(join(copy, ".env"))).toBe(false)
  })

  it("agrees with git about what belongs to a repository, and about what can be started", async () => {
    const root = write(folder(), { ".gitignore": "made\nnotes.txt\n", "made": "m\n", "notes.txt": "kept on purpose\n", "start.sh": "#!/bin/sh\n", "src/app.js": "1\n", "src/new.js": "nobody told git yet\n", "node_modules/ours/index.js": "ours\n", "node_modules/theirs/index.js": "theirs\n" })
    chmodSync(join(root, "start.sh"), 0o755)
    git(root, "init", "--quiet")
    git(root, "add", ".gitignore", "start.sh", "src/app.js")
    git(root, "add", "--force", "notes.txt", "node_modules/ours/index.js")
    const found = (await look(chosen(root)))!
    expect(found.git).toBe(true)
    expect(found.pieces.map(({ path }) => path)).toEqual([".gitignore", "node_modules/ours/index.js", "notes.txt", "src/app.js", "src/new.js", "start.sh"])
    const copy = await unpacked(await bundleOf(found.pieces, { at: 0 }))
    expect(statSync(join(copy, "start.sh")).mode & 0o111).not.toBe(0)
    expect(statSync(join(copy, "src/app.js")).mode & 0o111).toBe(0)
  })

  it("does without git's list when it cannot read it", () => {
    expect(tracked(new Uint8Array(4))).toBeNull()
    expect(tracked(new Uint8Array([0x44, 0x49, 0x52, 0x43, 0, 0, 0, 4, 0, 0, 0, 1]))).toBeNull()
    expect(tracked(new Uint8Array([0x44, 0x49, 0x52, 0x43, 0, 0, 0, 2, 0, 0, 0, 9, 1, 2]))).toBeNull()
  })

  it("stops when nobody wants it any more", async () => {
    const stop = new AbortController()
    stop.abort()
    await expect(bundleOf([{ path: "a", file: new Blob(["a"]) }], { at: 0, stop: stop.signal })).rejects.toThrow()
  })

  it("has nothing to say about an empty folder", async () => expect(await look([])).toBeNull())
})

describe("what a person reads of it", () => {
  it.each([["garden-shop", "Garden shop"], ["my_app.git", "My app"], ["  ", ""], ["Café", "Café"]])("%s is %s", (from, to) => expect(nameFrom(from)).toBe(to))
  it.each([[0, "1 KB"], [340_000, "340 KB"], [3_140_000, "3.1 MB"], [88_000_000, "88 MB"]])("%i is %s", (bytes, says) => expect(sizeOf(bytes)).toBe(says))
})
