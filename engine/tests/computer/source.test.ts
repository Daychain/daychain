import { afterAll, beforeAll, expect, test } from "bun:test"
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { packSource } from "../../src/computer/source.ts"

let folder: string
let source: string
let copy: string
const leftOut: string[] = []
const longName = `${"deep-folder-name/".repeat(8)}${"n".repeat(90)}-é.txt`

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "daychain-source-"))
  source = join(folder, "project")
  copy = join(folder, "copy")
  mkdirSync(copy)
  const files = {
    "src/main.js": "main",
    "run.sh": "#!/bin/sh",
    "empty": "",
    "exact": "x".repeat(512),
    [longName]: "long",
    ".git/config": "history",
    "packages/a/node_modules/x/index.js": "dependency",
    "target/debug/app": "build",
    ".env": "A=1",
    "packages/a/.env.local": "A=1",
    "id_ed25519": "key",
    "certs/server.pem": "key",
    ".npmrc": "//registry.example.com/:_authToken=x",
    ".aws/credentials": "x",
    ".Docker/config.json": "{}",
    "Service-Account.json": "{}",
    "prod.env": "A=1",
    ".ENV": "A=1",
    "settings.json": `{ "key": "${"ghp" + "_" + "a1B2".repeat(9)}" }`,
    "token.test.js": `check("${"ghp" + "_" + "a1B2".repeat(9)}")`,
    "large.bin": "12345678".repeat(400_000),
    "renamed-key": "-----BEGIN OPENSSH PRIVATE KEY-----\nx",
    ".gitignore": "x",
  }
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(source, name, ".."), { recursive: true })
    writeFileSync(join(source, name), content)
  }
  chmodSync(join(source, "run.sh"), 0o755)
  writeFileSync(join(folder, "private.txt"), "outside")
  mkdirSync(join(folder, "project-other"))
  symlinkSync("src/main.js", join(source, "inside-link"))
  symlinkSync(join(source, "src"), join(source, "absolute-link"))
  symlinkSync("../private.txt", join(source, "escaping-link"))
  symlinkSync("../project-other", join(source, "sibling-link"))
  symlinkSync("/etc/passwd", join(source, "system-link"))
  symlinkSync("escaping-link", join(source, "chained-link"))
  symlinkSync("missing", join(source, "dangling-link"))
  symlinkSync(".env", join(source, "settings-link"))

  const tar = Bun.spawn(["tar", "-xf", "-", "-C", copy], { stdin: "pipe" })
  for await (const chunk of packSource(source, (path) => leftOut.push(path))) tar.stdin.write(chunk)
  await tar.stdin.end()
  expect(await tar.exited).toBe(0)
})
afterAll(() => rmSync(folder, { recursive: true }))

const exists = (name: string) => lstatSync(join(copy, name), { throwIfNoEntry: false }) !== undefined

test("project files arrive intact", () => {
  expect(readFileSync(join(copy, "src/main.js"), "utf8")).toBe("main")
  expect(readFileSync(join(copy, "exact"), "utf8")).toBe("x".repeat(512))
  expect(readFileSync(join(copy, longName), "utf8")).toBe("long")
  expect(lstatSync(join(copy, "empty")).size).toBe(0)
  expect(lstatSync(join(copy, "run.sh")).mode & 0o111).toBe(0o111)
  expect(exists(".gitignore")).toBe(true)
  expect(readFileSync(join(copy, "large.bin"), "utf8")).toBe("12345678".repeat(400_000))
  // A made-up token in a test is not a leak, and the product needs its code.
  expect(exists("token.test.js")).toBe(true)
})

test("what stays behind is reported, except what is made again inside", () => {
  expect(leftOut).toContain("settings.json")
  expect(leftOut).toContain("packages/a/.env.local")
  expect(leftOut).toContain("escaping-link")
  expect(leftOut.filter((path) => /node_modules|target|\.git$/.test(path))).toEqual([])
})

test("a file that is too large stays behind before it is read, and the rest is copied", async () => {
  const large = mkdtempSync(join(folder, "large-"))
  writeFileSync(join(large, "zeros"), "")
  truncateSync(join(large, "zeros"), 101 * 1024 ** 2)
  const before = process.memoryUsage().rss
  writeFileSync(join(large, "small"), "x")
  const behind: string[][] = [], came: string[] = []
  for await (const _ of packSource(large, (...left) => behind.push(left), path => came.push(path)));
  expect([behind, came]).toEqual([[["zeros", "it is larger than 100 MB"]], ["small"]])
  expect(process.memoryUsage().rss - before).toBeLessThan(50 * 1024 ** 2)
})

test.each([".npmrc", ".aws", ".Docker", "Service-Account.json", "prod.env", ".ENV", "settings.json", ".git", "packages/a/node_modules", "target", ".env", "packages/a/.env.local", "id_ed25519", "certs/server.pem", "renamed-key"])(
  "%s stays behind",
  (name) => expect(exists(name)).toBe(false),
)

test("links inside the project are kept and never show a path of this machine", () => {
  expect(readlinkSync(join(copy, "inside-link"))).toBe("src/main.js")
  expect(readlinkSync(join(copy, "absolute-link"))).toBe("src")
})

test.each(["escaping-link", "sibling-link", "system-link", "chained-link", "dangling-link", "settings-link"])("%s stays behind", (name) =>
  expect(exists(name)).toBe(false),
)
