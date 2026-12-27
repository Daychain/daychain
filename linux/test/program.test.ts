import { expect, test } from "bun:test"
import { generateKeyPairSync } from "node:crypto"
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { codes } from "../../cli/src/trouble"
import { version } from "../../factory/src/box"
import { compile } from "../../tools/compile"
import { versionsApart } from "../../tools/compile"
import { packages } from "../../tools/licences"
import { SERVER_COMMANDS } from "../src/contract"
import type { Part } from "../src/program/inside"
import { publicHalf, seal, trusted } from "../src/program/release"
import { RELEASE_KEY } from "../src/program/release-key"

const REPOSITORY = join(import.meta.dir, "../..")

/**
 * In one compiled program there is no file beside the source. Each of these was looked at: linux/README.md says what becomes of it.
 * Whoever adds a new one has to do the same, or the program works here and stops on a server.
 */
test("every place that looks for a file beside its source is a known one", () => {
  const found = ["api", "cli", "engine", "extend", "factory", "linux", "server", "vault"].flatMap(part => {
    const root = join(REPOSITORY, part, "src")
    return (readdirSync(root, { recursive: true }) as string[]).filter(name => name.endsWith(".ts")).flatMap(name => {
      const text = readFileSync(join(root, name), "utf8")
      return /import\.meta\.(?:dir|dirname|path|file|filename|url|resolve)\b|__dirname|__filename/.test(text) ? [`${part}/src/${name}`] : []
    })
  }).sort()
  expect(found).toEqual(["cli/src/program.ts", "factory/src/carried.ts", "linux/src/commands.ts", "linux/src/program/carry.ts", "linux/src/update/hands.ts", "server/src/engines/index.ts", "server/src/main.ts", "server/src/update/program.ts"])
})

test("a package that is not there is named, with what gets it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-missing-"))
  try {
    writeFileSync(join(folder, "main.ts"), 'import "@somebody/not-there"\n')
    expect(await compile(join(folder, "main.ts"), join(folder, "program"))).toMatch(/Not there: @somebody\/not-there\..*bun install --frozen-lockfile/)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test("nothing is built while a package is missing, or comes without its licence", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-parts-")), put = (path: string, value: object) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), JSON.stringify(value)) }
  try {
    put("engine/package.json", {}); put("app/package.json", {}); put("extend/package.json", { dependencies: { "@somebody/client": "1.0.0" } })
    expect(() => packages(root)).toThrow("The program is not built without @somebody/client, which extend/ needs. Get it: cd extend && bun install --frozen-lockfile")
    put("extend/node_modules/@somebody/client/package.json", { name: "@somebody/client", version: "1.0.0", license: "MIT" })
    expect(() => packages(root)).toThrow("The program is not built: @somebody/client 1.0.0, which extend/ needs, comes without its licence.")
    writeFileSync(join(root, "extend/node_modules/@somebody/client/LICENSE"), "Copyright somebody\n")
    expect(packages(root)).toEqual([{ name: "@somebody/client", version: "1.0.0", licence: "MIT", texts: ["Copyright somebody"] }])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("nothing is built while the program and its service would say different versions", () => {
  const root = mkdtempSync(join(tmpdir(), "dx-version-")), put = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text) }
  try {
    put("factory/src/box.ts", 'export const version = "0.2.0"\n'); put("server/package.json", '{ "version": "0.1.0" }')
    expect(versionsApart(root)).toBe("The program is not built: factory/src/box.ts says version 0.2.0 and server/package.json says 0.1.0. Write the same in both.")
    put("server/package.json", '{ "version": "0.2.0" }')
    expect([versionsApart(root), versionsApart(REPOSITORY)]).toEqual([null, null])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("one compiled program, alone in an empty folder, has everything that it needs", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-alone-")), program = join(folder, "daychain")
  try {
    expect(await compile(join(REPOSITORY, "linux/src/program.ts"), program)).toBe(null)
    const run = (...words: string[]) => { const { exitCode, stdout, stderr } = Bun.spawnSync([program, ...words], { cwd: folder, env: { PATH: "/usr/bin:/bin", HOME: folder } }); return { code: exitCode, out: stdout.toString(), said: stderr.toString() } }
    const { parts } = JSON.parse(run("inside", "--json").out) as { parts: Part[] }
    expect(parts.length).toBeGreaterThan(6)
    expect(parts.filter(({ found }) => !found).map(({ what }) => what)).toEqual([])
    expect(parts.map(({ what }) => what)).toContain("client for other services")
    for (const inside of ["@modelcontextprotocol/client 2.", "Apache License", "playwright-core 1."]) expect(run("licences").out).toContain(inside)
    expect(JSON.parse(run("--version", "--json").out)).toMatchObject({ ok: true, data: { version } })
    expect((JSON.parse(run("list", "--json").out) as { data: { commands: { name: string }[] } }).data.commands.map(({ name }) => name)).toEqual(expect.arrayContaining([...SERVER_COMMANDS, "init", "doctor", "goals:create", "mcp"]))
    expect(run("server:data", "look").code).toBe(2)
    expect(run("server:settle").code).toBe(2)
    // The service starts this same program for the engine of each project, and gives it its keys first.
    expect(run("engine").said).toContain("before it gave the keys")
  } finally { rmSync(folder, { recursive: true, force: true }) }
}, 60_000)

test("the public key is there in the right form, or not at all", () => {
  if (RELEASE_KEY !== null) expect(RELEASE_KEY).toMatch(/^[A-Za-z0-9_-]{43}$/)
})

test("a signed program still runs, can be signed again, and every changed byte shows", () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-sign-")), file = join(folder, "program"), { privateKey } = generateKeyPairSync("ed25519"), key = publicHalf(privateKey)
  try {
    writeFileSync(file, "#!/bin/sh\necho works; exit 0\n")
    chmodSync(file, 0o755)
    const before = readFileSync(file)
    seal(file, { version: "1.2.3", system: "linux-arm64" }, privateKey)
    expect(Bun.spawnSync([file]).stdout.toString()).toBe("works\n")
    expect(trusted(file, key)).toMatchObject({ version: "1.2.3", system: "linux-arm64", bytes: before.length })
    seal(file, { version: "1.2.4", system: "linux-arm64" }, privateKey)
    expect(trusted(file, key)).toMatchObject({ version: "1.2.4", bytes: before.length })
    expect(() => trusted(file, publicHalf(generateKeyPairSync("ed25519").privateKey))).toThrow("not signed by Daychain")
    const whole = readFileSync(file)
    for (let at = 0; at < whole.length; at++) {
      const other = Buffer.from(whole)
      other[at] = other[at]! ^ 1
      writeFileSync(file, other)
      expect(() => trusted(file, key)).toThrow()
    }
    writeFileSync(file, whole)
    appendFileSync(file, "\n")
    expect(() => trusted(file, key)).toThrow()
    for (const version of ["1.2", "../1.0.0", "1.0.0/..", ""]) expect(() => seal(file, { version, system: "linux-arm64" }, privateKey)).toThrow("is not a version")
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test("linux/README.md says the exit codes of the server commands as they are", () => {
  const said = readFileSync(join(REPOSITORY, "linux/README.md"), "utf8").split("\n").find(line => line.startsWith("A command ends with"))!
  for (const part of [
    `${codes.done} when it is done`, `${codes.failed} when it is not done and nothing was changed`, `${codes.usage} when it was called wrongly`,
    `${codes.needsYes} when it waits for a yes`, `${codes.undone} when it was undone`, `${codes.halfway} when it stopped halfway`,
  ]) expect(said).toContain(part)
})
