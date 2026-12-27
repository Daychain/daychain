import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { detect } from "../../src/computer/detect.ts"
import { defaultLimits, loadRecipe, parseRecipe, RecipeError, validateRecipe } from "../../src/computer/recipe.ts"

const folders: string[] = []
function project(files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), "daychain-recipe-"))
  folders.push(folder)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(folder, name, ".."), { recursive: true })
    writeFileSync(join(folder, name), content)
  }
  return folder
}
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true })))

function problems(value: unknown): string[] {
  try {
    validateRecipe(value)
  } catch (error) {
    if (error instanceof RecipeError) return error.problems
    throw error
  }
  return []
}

test("a full recipe loads, and missing parts get defaults", async () => {
  const folder = project({
    ".daychain/computer.yaml": `
image: node:26-bookworm-slim
setup: [[npm, ci]]
services:
  - { name: web, command: [npm, start], port: 3000, ready: /health }
checks: { test: [npm, test] }
env: { PORT: 3000, MODE: demo }
secrets: [API_TOKEN]
allowHosts: [registry.npmjs.org]
limits: { memoryMb: 768 }
`,
  })
  expect(await loadRecipe(folder)).toEqual({
    image: "node:26-bookworm-slim",
    workdir: "/work",
    setup: [["npm", "ci"]],
    services: [{ name: "web", command: ["npm", "start"], port: 3000, ready: "/health", readySeconds: 60 }],
    checks: { test: ["npm", "test"] },
    env: { PORT: "3000", MODE: "demo" },
    secrets: ["API_TOKEN"],
    allowHosts: ["registry.npmjs.org"],
    limits: { ...defaultLimits, memoryMb: 768 },
  })
})

test("a checked recipe passes the check again unchanged", () => {
  const recipe = parseRecipe("image: python:3.12-slim")
  expect(validateRecipe(recipe)).toEqual(recipe)
})

test("a missing, broken or linked file is explained", async () => {
  expect(loadRecipe(project({}))).rejects.toThrow("does not exist")
  expect(loadRecipe(project({ ".daychain/computer.yaml": "image: [" }))).rejects.toThrow("not valid YAML")
  const folder = project({ elsewhere: "image: node:26", ".daychain/x": "" })
  symlinkSync(join(folder, "elsewhere"), join(folder, ".daychain/computer.yaml"))
  expect(loadRecipe(folder)).rejects.toThrow("must not be a link")
})

test("every problem is reported at once", () => {
  expect(problems({ image: "--privileged", workdir: "/", services: [{ name: "Web", command: "npm start", port: 0 }], volumes: ["/:/host"] })).toHaveLength(6)
})

test.each([
  ["image as an option", { image: "--volume=/:/host" }],
  ["workdir over the system", { image: "a", workdir: "/usr" }],
  ["workdir climbing out", { image: "a", workdir: "/work/../etc" }],
  ["workdir with mount options", { image: "a", workdir: "/work,readonly" }],
  ["workdir over the home directory", { image: "a", workdir: "/home/computer/x" }],
  ["shell text as a command", { image: "a", setup: ["npm ci"] }],
  ["too much memory", { image: "a", limits: { memoryMb: 1e9 } }],
  ["no process limit", { image: "a", limits: { pids: -1 } }],
  ["limit that is not a number", { image: "a", limits: { cpus: Number.NaN } }],
  ["wildcard host", { image: "a", allowHosts: ["*.example.com"] }],
  ["address as a host", { image: "a", allowHosts: ["169.254.169.254"] }],
  ["local host name", { image: "a", allowHosts: ["localhost"] }],
  ["host with a port", { image: "a", allowHosts: ["example.com:22"] }],
  ["two services on one port", { image: "a", services: [{ name: "a", command: ["x"], port: 80 }, { name: "b", command: ["x"], port: 80 }] }],
  ["readiness path without a port", { image: "a", services: [{ name: "a", command: ["x"], ready: "/" }] }],
  ["readiness path that adds a header", { image: "a", services: [{ name: "a", command: ["x"], port: 80, ready: "/ HTTP/1.1\r\nX: y" }] }],
  ["a name that is both plain and secret", { image: "a", env: { A: "1" }, secrets: ["A"] }],
])("refuses %s", (_what, recipe) => {
  expect(problems(recipe)).toHaveLength(1)
})

// Put together here so that no scanner mistakes this file for a leak.
const fakeSecrets: [string, string][] = [
  ["DB_PASSWORD", "hunter2"],
  ["GITHUB_TOKEN", "abc"],
  ["ANYTHING", "ghp" + "_" + "a1B2".repeat(9)],
  ["ANYTHING", "AK" + "IA" + "ABCDEFGHIJKLMNOP"],
  ["ANYTHING", "-----BEGIN " + "PRIVATE KEY-----"],
  ["DATABASE_URL", "postgres://app:" + "pw@db.example.com/app"],
  ["ANYTHING", "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b"],
]
test.each(fakeSecrets)("refuses a secret in env without repeating it: %s", (name, value) => {
  const found = problems({ image: "a", env: { [name]: value } })
  expect(found).toHaveLength(1)
  expect(found[0]).toContain("looks like a secret")
  expect(found[0]).not.toContain(value)
})

test("a small file cannot keep the engine busy", () => {
  const word = "-eyJ".repeat(6000)
  const started = performance.now()
  const aliased = (list: string) => () => parseRecipe(`image: a\nsetup:\n${list}`)
  expect(aliased(` - [&s "${word}"${",*s".repeat(255)}]\n`)).toThrow("more than 4096 characters")
  expect(aliased(` - &a ["${word}"]\n${" - *a\n".repeat(300)}`)).toThrow("more than 200 entries")
  expect(aliased(` - &a [${`"${"-eyJ".repeat(1000)}",`.repeat(10)}]\n${" - *a\n".repeat(199)}`)).not.toThrow()
  expect(performance.now() - started).toBeLessThan(500)
})

test("ordinary settings are not mistaken for secrets", () => {
  const env = {
    TOKEN_LIMIT: "4096",
    USE_TOKEN: "false",
    KEYBOARD: "querty",
    DATABASE_URL: "postgres://dev:dev@127.0.0.1:5432/app",
    PATH: "/usr/local/bin:/usr/bin:/bin",
    FILE: "/work/packages/server/src/generated/v1/schema2.json",
    NAME: "a-perfectly-ordinary-but-rather-long-name-1",
  }
  expect(problems({ image: "a", env })).toEqual([])
})

test("detect proposes a recipe from each kind of manifest", async () => {
  const node = await detect(project({
    "package.json": JSON.stringify({ scripts: { dev: "vite", test: "vitest", lint: 'echo "no test specified"' }, devDependencies: { vite: "7" } }),
    "package-lock.json": "{}",
  }))
  expect(node).toMatchObject({
    proposal: true,
    from: "package.json",
    recipe: {
      setup: [["npm", "ci"]],
      services: [{ name: "app", command: ["npm", "run", "dev"], port: 5173 }],
      checks: { test: ["npm", "run", "test"] },
      allowHosts: ["registry.npmjs.org"],
    },
  })
  expect(node!.assumptions.length).toBeGreaterThan(0)

  const bare = await detect(project({ "package.json": "{}" }))
  expect(bare!.recipe).toMatchObject({ setup: [], services: [], allowHosts: [] })

  const python = await detect(project({ "pyproject.toml": '[project]\nname = "x"\ndependencies = ["pytest"]' }))
  expect(python!.recipe.checks).toEqual({ test: ["python", "-m", "pytest"] })
  expect((await detect(project({ "Cargo.toml": "[package]" })))!.recipe.checks.test).toEqual(["cargo", "test"])
  expect(await detect(project({ "README.md": "" }))).toBeNull()
  expect(detect(project({ "package.json": "{" }))).rejects.toThrow("package.json could not be read")
})
