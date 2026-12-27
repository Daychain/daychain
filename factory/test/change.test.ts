// Setting up a factory and changing it. Every change is worked out first and
// written afterwards, as a whole or not at all.

import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { box, boxFiles } from "../src/box"
import { digest, folderDigest, type Files } from "../src/files"
import * as factory from "../src/index"
import type { Answers, Change, Lock, Recipe, Resolution, Where } from "../src/contract"
import { ANSWERS, clean, fetched, folder, FOUND, good, here, NODE, project, put, running, yes } from "./disk"
import { said } from "./help"

afterAll(clean)

const found = (recipe: Partial<Recipe> | null = {}, gate: string | null = "test") => ({ ...FOUND, recipe: recipe && { ...NODE, ...recipe }, gate })
const JUDGE = { harness: "claude", provider: null, model: "careful", effort: "high" }
const setUp = async (answers: Partial<Answers> = {}, look = found(), root = project({}, "https://github.com/acme/todo.git")) => { const where = here(root); return { root, where, change: good(await factory.setUp(where, look, { ...ANSWERS, ...answers })) } }
const text = (change: Change, path: string): string => String(change.files.find(file => file.path === path)?.content)
const problems = (result: Resolution): string[] => said(result, "error", "refused", "warning")
const wrong = (result: { ok: boolean; problems?: { what: string }[] }): string => (result.ok ? "fine" : result.problems!.map(item => item.what).join())

// ── Set up ───────────────────────────────────────────────────────────────────

test("a normal project gets two short files, and a factory that only needs the yes", async () => {
  const { root, where, change } = await setUp()
  expect(change.files.map(file => file.path)).toEqual([".daychain/factory.yaml", ".daychain/imports/daychain.yaml", ".daychain/daychain.lock.json", "AGENTS.md"])
  expect(text(change, ".daychain/factory.yaml")).toBe(`schemaVersion: "0.2.0"
name: Todo
description: A list of things to do.
repositories:
  - { owner: acme, name: todo }
extends: daychain/standard
blueprint: { extends: daychain/way }
workerDefaults:
  model: here/qwen3-coder
  runner: daychain/node
networkPolicy: { allowedHosts: [registry.npmjs.org] }
x-daychain:
  judges: same-model
  providers: { here: { speaks: openai, url: "http://localhost:11434/v1", local: true } }
`)
  expect(readdirSync(root)).toEqual([".git"])
  expect(existsSync(where.home)).toBe(false)
  const result = await running(where, change)
  expect([result.state, problems(result)]).toEqual(["ready", []])
  expect(result.factory.id).toMatch(/^[0-9a-f-]{36}$/)
  expect(wrong(await factory.setUp(where, found(), ANSWERS))).toBe("there already is a factory here")
})

test("the three presets differ only in what a person decides", async () => {
  const autonomy = async (preset: Answers["preset"]) => { const { where, change } = await setUp({ preset }), result = await running(where, change); expect(problems(result)).toEqual([]); const { publish: _, change: __, lesson: ___, ...rest } = result.inForce!.projects[0]!.profile.autonomy; return rest }
  expect(await autonomy("careful")).toEqual({ intake: "ask", plan: "ask", merge: "ask" })
  expect(await autonomy("balanced")).toEqual({ intake: "ask", plan: "ask", merge: "auto" })
  expect(await autonomy("hands-off")).toEqual({ intake: "auto", plan: "auto", merge: "auto" })
})

test("a second model judges, whatever program it runs in", async () => {
  const { where, change } = await setUp({ judge: JUDGE, dayUsd: 5 })
  expect(text(change, ".daychain/workers/@daychain/signer/worker.md")).toBe("---\nextends: daychain/signer\nharness: { type: claude-code, model: careful, reasoningLevel: high }\n---\n")
  const { inForce } = await running(where, change), { roles, budgets } = inForce!.projects[0]!.profile
  expect(inForce!.judges).toBe("other-model")
  expect([roles.coder[0], roles.reviewer[0], roles.signer[0], budgets.dayUsd]).toEqual([{ harness: "pi", model: "qwen3-coder", effort: "", provider: "here" }, { harness: "claude", model: "careful", effort: "high" }, { harness: "claude", model: "careful", effort: "high" }, 5])
  // The same model in another program is still the same model.
  expect(text((await setUp({ judge: { ...JUDGE, model: "qwen3-coder" } })).change, ".daychain/factory.yaml")).toContain("judges: same-model")
})

test("a runner says only what is different, and an unknown project gets one to fill in", async () => {
  const runner = async (recipe: Partial<Recipe> | null, gate: string | null = "test") => { const { where, change } = await setUp({}, found(recipe, gate)), result = good(await factory.apply(where, change)); return { text: text(change, ".daychain/runners/project.yaml"), says: change.says.join(" "), problems: problems(result), recipe: result.asked?.projects[0]?.profile.recipe } }
  const web = { setup: [["npm", "install"], ["sh", "-c", "a && b"]], checks: { test: ["npm", "run", "test all"], build: ["npm", "run", "build"] }, services: [{ name: "app", command: ["npm", "start"], port: 3000, ready: "/", readySeconds: 90 }], env: { PORT: "3000" }, limits: { ...NODE.limits, memoryMb: 3000, pids: 512 } }
  const node = await runner(web)
  expect(node.text).toBe(`extends: daychain/node
instanceShape: { vcpus: 1, memoryGb: 3 }
setupCommands: [npm install, "a && b"]
x-daychain:
  checks: { test: [npm, run, test all], build: [npm, run, build] }
  services:
    - { name: app, command: [npm, start], port: 3000, ready: "/", readySeconds: 90 }
  env: { PORT: "3000" }
  limits: { pids: 512 }
`)
  expect(node.problems).toEqual([])
  expect(node.recipe).toMatchObject({ checks: web.checks, services: web.services, env: web.env, limits: { memoryMb: 3072, pids: 512 } })
  const go = await runner({ image: "golang:1.27", setup: [["go", "mod", "download"]], checks: { test: ["go", "test", "./..."] } })
  expect(go.text).toStartWith("description:")
  expect([go.problems, go.recipe!.image, go.recipe!.checks]).toEqual([[], "golang:1.27", { test: ["go", "test", "./..."] }])
  // A project without tests, where a change only has to build. The runner of the box names its tests as what has to pass, and there are none.
  const untested = await runner({ checks: { build: ["npm", "run", "build"] } }, "build")
  expect([untested.problems, untested.recipe!.checks]).toEqual([[], { build: ["npm", "run", "build"] }])
  expect(untested.text).toContain("gate: build")
  const unknown = await runner(null, null)
  expect(unknown.problems).toEqual(["refused runners/project.yaml:9 the runner of acme/todo has no check"])
  expect(unknown.says).toContain("Fill in .daychain/runners/project.yaml")
})

test("names and texts of a stranger's project cannot become settings", async () => {
  const evil = 'x"\nnetworkPolicy: { allowedHosts: [evil.example] }\n#', { where, change } = await setUp({ name: evil, about: `${evil}\u202e` }, { ...found(), repository: { owner: "acme", name: "todo", codeForge: "github" } }), result = good(await factory.apply(where, change))
  expect(problems(result)).toEqual([])
  expect(result.asked!.projects[0]!.profile.recipe.allowHosts).toEqual(["registry.npmjs.org"])
  expect(result.asked!.name).toContain('x" networkPolicy')
})

test("every starter becomes a project with a factory, and its own tests pass", async () => {
  for (const starter of ["web", "api", "cli"] as const) {
    const root = project({}), where = here(root), result = await running(where, good(await factory.setUp(where, { ...FOUND, repository: { owner: "local", name: "todo", codeForge: null } }, { ...ANSWERS, starter })))
    expect([starter, result.state, problems(result)]).toEqual([starter, "ready", []])
    expect(result.inForce!.projects[0]!.profile.recipe).toMatchObject({ setup: [], allowHosts: [], checks: { test: ["npm", "test"] } })
    expect(readFileSync(join(root, "README.md"), "utf8")).toStartWith("# Your ")
    const run = Bun.spawnSync(["node", "--test"], { cwd: root, env: { PATH: process.env["PATH"], HOME: root } })
    expect(run.exitCode, run.stdout.toString()).toBe(0)
  }
  const { root } = await setUp()
  put(root, { "index.js": "" })
  expect(wrong(await factory.setUp(here(root), FOUND, { ...ANSWERS, starter: "web" }))).toBe("this folder is not empty")
}, 20_000)

test("two lines in AGENTS.md, added once and never through a link", async () => {
  const root = project({ "AGENTS.md": "# Rules\n\nBe kind.\n" }), { change } = await setUp({}, found(), root)
  expect(text(change, "AGENTS.md")).toBe("# Rules\n\nBe kind.\n\nThis project is worked on by a Daychain factory, described in `.daychain/`.\nTo change the factory, run `daychain guide` first.\n")
  put(root, { "AGENTS.md": text(change, "AGENTS.md") })
  expect((await setUp({}, found(), root)).change.files.map(file => file.path)).not.toContain("AGENTS.md")
  const linked = project({})
  symlinkSync(join(root, "AGENTS.md"), join(linked, "AGENTS.md"))
  expect((await setUp({}, found(), linked)).change.files.map(file => file.path)).not.toContain("AGENTS.md")
})

// ── Apply ────────────────────────────────────────────────────────────────────

test("a change is written as a whole or not at all", async () => {
  const { root, where, change } = await setUp(), before = digest("old\n")
  put(root, { "a.txt": "old\n", "b.txt": "changed since\n" })
  const file = (path: string, content: string | null, was: Change["files"][number]["before"] = null) => ({ path, content, before: was }), outside = folder()
  const cases: [Change["files"], string][] = [
    [[file("a.txt", "new\n", before), file("b.txt", "new\n", before)], "changed since"],
    [[file("new.txt", "x"), file("a.txt", "new\n")], "changed since"],
    [[file("../x.txt", "x")], "leaves the project"], [[file("/tmp/x.txt", "x")], "not a valid path"], [[file(".git/hooks/pre-commit", "x")], "git's own files"], [[file(".GIT/config", "x")], "git's own files"],
    [[file("x/y.txt", "1"), file("X/y.txt", "2")], "letter case"], [[file("link/x.txt", "x")], "is a link"], [[file("a.txt/x", "x")], "a folder is needed"],
  ]
  symlinkSync(outside, join(root, "link"))
  for (const [files, what] of cases) {
    expect(wrong(await factory.apply(where, { files, says: [] })), what).toContain(what)
    expect([readFileSync(join(root, "a.txt"), "utf8"), readdirSync(root).sort(), readdirSync(outside)]).toEqual(["old\n", [".git", "a.txt", "b.txt", "link"], []])
  }
  // A fault while writing puts everything back.
  mkdirSync(join(root, "full"))
  expect(factory.apply(where, { files: [file("a.txt", null, before), file("deep/er/x.txt", "x"), file(`${"n".repeat(250)}.txt`, "x")], says: [] })).rejects.toThrow()
  await Bun.sleep(50)
  expect([readFileSync(join(root, "a.txt"), "utf8"), readdirSync(root).sort()]).toEqual(["old\n", [".git", "a.txt", "b.txt", "full", "link"]])
  good(await factory.apply(where, change))
  expect(readdirSync(join(root, ".daychain")).sort()).toEqual(["daychain.lock.json", "factory.yaml", "imports"])
})

test("a stricter change by hand comes into force without a question", async () => {
  const { where, change } = await setUp()
  await running(where, change)
  const file = join(where.tree, "factory.yaml")
  writeFileSync(file, readFileSync(file, "utf8").replace("  judges:", "  budgets: { dayUsd: 7 }\n  judges:"))
  expect(await factory.resolve(where)).toMatchObject({ state: "ready", inForce: { projects: [{ profile: { budgets: { dayUsd: 7 } } }] } })
})

// ── Make and eject ───────────────────────────────────────────────────────────

test("what is made works at once, and says what comes next", async () => {
  const { where, change } = await setUp()
  await running(where, change)
  for (const [part, name, path] of [["worker", "designer", "workers/designer/worker.md"], ["worker", "coder", "workers/@daychain/coder/worker.md"], ["skill", "brand-voice", "skills/brand-voice/SKILL.md"], ["runner", "api", "runners/api.yaml"], ["runner", "daychain/python", "runners/@daychain/python.yaml"]] as const) {
    const made = good(await factory.make(where, part, name))
    expect(made.files.map(file => file.path)).toEqual([`.daychain/${path}`])
    expect(problems(good(await factory.apply(where, made))), path).toEqual([])
    expect(wrong(await factory.make(where, part, name))).toBe("this file is there already")
  }
  expect(wrong(await factory.make(where, "worker", "../x y"))).toContain("the name")
  expect(wrong(await factory.make(where, "skill", "Brand_Voice"))).toContain("the name")
  expect(wrong(await factory.make(where, "worker", "acme/coder"))).toContain('no worker "coder" in "acme"')
})

test("a copied part does the same as before, and the lock remembers its original", async () => {
  const { where, change } = await setUp(), before = await running(where, change)
  for (const [part, path] of [["workers/reviewer", "workers/@daychain/reviewer/worker.md"], ["runners/daychain/node", "runners/@daychain/node.yaml"], ["skills/handing-over", "skills/handing-over/SKILL.md"]] as const) {
    const copied = good(await factory.eject(where, part)), lock = JSON.parse(text(copied, ".daychain/daychain.lock.json")) as Lock, original = path.replace("@daychain/", "")
    expect(lock.ejected.at(-1)).toEqual({ file: path, source: box.source, from: box.digest, original: digest(boxFiles.get(original)!) })
    const after = good(await factory.apply(where, copied))
    expect(problems(after)).toEqual([])
    expect(after.asked!.crew.reviewer.instructions).toBe(before.asked!.crew.reviewer.instructions)
    expect(after.asked!.projects[0]!.profile).toEqual(before.asked!.projects[0]!.profile)
    expect(wrong(await factory.eject(where, part))).toBe("this file is there already")
  }
  expect(wrong(await factory.eject(where, "workers/nobody"))).toBe("no import has workers/nobody")
  expect(wrong(await factory.eject(where, "settings/standard"))).toContain("not a part that can be copied")
})

test("copied steps are the same steps, and can then be changed", async () => {
  const { where, change } = await setUp({ preset: "careful" }), before = await running(where, change), copied = good(await factory.eject(where, "blueprint"))
  const after = good(await factory.apply(where, copied)), plain = (result: Resolution) => result.asked!.blueprint.stages.map(({ gates, ...stage }) => ({ ...stage, gates: gates.map(({ origin: _, ...gate }) => gate) }))
  expect(plain(after)).toEqual(plain(before))
  expect([problems(after), after.asks.map(ask => ask.key)]).toEqual([[], []])
  expect(after.asked!.projects[0]!.profile).toEqual(before.asked!.projects[0]!.profile)
  // The rest of the file is as it was.
  expect(readFileSync(join(where.tree, "factory.yaml"), "utf8")).toStartWith('schemaVersion: "0.2.0"\nname: Todo\ndescription: A list of things to do.\n')
  expect(text(copied, ".daychain/factory.yaml").split("\nworkerDefaults:")[1]).toBe(text(change, ".daychain/factory.yaml").split("\nworkerDefaults:")[1]!)
  put(where.tree, { "stages/review.md": "Look twice.\n" })
  expect((await factory.resolve(where)).asks).toMatchObject([{ key: "blueprint", says: [expect.stringContaining('stages, review, prompt: ')] }])
  expect(wrong(await factory.eject(where, "blueprint"))).toBe("the blueprint is yours already")
})

// ── Upgrade ──────────────────────────────────────────────────────────────────

/** A factory made with an earlier Daychain, whose box allowed less and had another text for the reviewer. */
async function older(): Promise<{ where: Where; result: Resolution }> {
  const { root, where, change } = await setUp(), old: Files = new Map(boxFiles), reviewer = "workers/reviewer/worker.md"
  const replace = (path: string, find: string, by: string): void => void old.set(path, new TextEncoder().encode(Buffer.from(old.get(path)!).toString().replace(find, by)))
  replace("settings/standard.yaml", "dayUsd: 20", "dayUsd: 15")
  replace(reviewer, "You review one change.", "You look at one change.")
  const entry = { ...box, alias: "daychain", ref: "v0.0.9", digest: folderDigest(old) }, lock: Lock = { version: 1, daychain: "0.0.9", sources: [entry], ejected: [{ file: "workers/@daychain/reviewer/worker.md", source: box.source, from: entry.digest, original: digest(old.get(reviewer)!) }] }
  put(root, Object.fromEntries(change.files.map(file => [file.path, String(file.content).replace("@v0.1.0", "@v0.0.9")])))
  put(where.tree, { "daychain.lock.json": JSON.stringify(lock), "workers/@daychain/reviewer/worker.md": "---\ndescription: Ours.\nworkerRole: review\n---\nLook.\n" })
  fetched(where, { files: old, entry })
  return { where, result: await yes(where, good(await factory.apply(where, { files: [], says: [] }))) }
}

test("a newer Daychain runs a factory with the box it was made with, until it is upgraded", async () => {
  const { where, result } = await older()
  expect([result.state, problems(result), result.inForce!.projects[0]!.profile.budgets.dayUsd]).toEqual(["ready", [], 15])

  const upgrade = good(await factory.upgrade(where))
  expect([upgrade.from, upgrade.to]).toEqual(["0.0.9", factory.version])
  expect(upgrade.differences).toEqual([{ key: "budgets.dayUsd", says: ["15 becomes 20"] }])
  expect(upgrade.ejected).toEqual([{ file: "workers/@daychain/reviewer/worker.md", says: [expect.stringMatching(/^adds "You review one/), expect.stringMatching(/^takes out "You look at/)] }])
  expect(upgrade.change.files.map(file => file.path)).toEqual([".daychain/imports/daychain.yaml", ".daychain/daychain.lock.json"])
  expect(text(upgrade.change, ".daychain/imports/daychain.yaml")).toBe("source: daychain/daychain@v0.1.0\npath: packs/daychain\nbundles: [standard]\n")

  // It allows more, so it waits. Until then the old box stays in force.
  const after = good(await factory.apply(where, upgrade.change))
  expect([after.state, after.asks.map(ask => ask.key), after.inForce!.projects[0]!.profile.budgets.dayUsd]).toEqual(["waiting", ["sources", "budgets.dayUsd"], 15])
  expect((await yes(where, after)).inForce!.projects[0]!.profile.budgets.dayUsd).toBe(20)
  expect(good(await factory.upgrade(where))).toMatchObject({ from: factory.version, differences: [], ejected: [{ file: "workers/@daychain/reviewer/worker.md" }], change: { files: [] } })
})

test("an older Daychain does not start a newer factory", async () => {
  const { where, change } = await setUp()
  await running(where, change)
  const file = join(where.tree, "daychain.lock.json")
  writeFileSync(file, readFileSync(file, "utf8").replace('"daychain": "0.1.0"', '"daychain": "9.0.0"'))
  const result = await factory.resolve(where)
  expect([result.state, said(result, "refused")]).toEqual(["refused", [`refused daychain.lock.json:- this factory was made with Daychain 9.0.0, and this is ${factory.version}`]])
  expect(wrong(await factory.upgrade(where))).toContain("9.0.0")
})

test("a box that is not on this machine is explained", async () => {
  const { where } = await older(), other = { tree: where.tree, home: join(folder(), "state") }, result = await factory.resolve(other)
  expect(result.problems.map(item => [item.what, item.fix])).toEqual([["the factory in the box of Daychain 0.0.9 is not on this machine", "Run daychain upgrade to use the one of this Daychain. It first shows what changes."]])
  const upgrade = good(await factory.upgrade(other))
  expect(good(await factory.apply(other, upgrade.change)).state).toBe("waiting")
})

// ── What this machine says ───────────────────────────────────────────────────

test("a place is a repository that agents may work in", async () => {
  const tree = project({}, "https://github.com/acme/factory.git"), where: Where = { tree, home: join(folder(), "state") }, todo = project({}, "git@github.com:me/todo.git")
  await running(where, good(await factory.setUp(where, found(), ANSWERS)))
  expect((await factory.resolve(where)).asked!.projects[0]!.path).toBeNull()
  expect(wrong(await factory.place(where, "acme/todo", folder()))).toContain("not a git repository")
  expect(wrong(await factory.place(where, "acme/todo", tree))).toContain("holds the factory")
  expect(wrong(await factory.place(where, "acme/todo", "todo"))).toContain("not a folder")
  expect(wrong(await factory.place(where, "acme/shop", todo))).toContain("not a project of this factory")
  const placed = good(await factory.place(where, "acme/todo", todo))
  expect([placed.state, placed.inForce!.projects[0]!.path, placed.inForce!.projects[0]!.profile.repo]).toEqual(["ready", todo, todo])
  expect(problems(placed)).toEqual(["warning -:- the folder for acme/todo belongs to github.com:me/todo"])
})

test("a model that a factory only names gets its source on this machine", async () => {
  const { where, change } = await setUp()
  good(await factory.apply(where, change))
  const file = join(where.tree, "factory.yaml")
  writeFileSync(file, readFileSync(file, "utf8").replace("model: here/qwen3-coder", "model: fast"))
  expect((await factory.resolve(where)).state).toBe("refused")
  const mine = { speaks: "openai" as const, url: "http://localhost:1/v1", local: true }
  expect(wrong(await factory.name(where, "fast", { choice: { harness: "pi", provider: "gone", model: "x", effort: "" }, provider: null }))).toBe('the provider "gone"')
  const named = good(await factory.name(where, "fast", { choice: { harness: "pi", provider: "mine", model: "tiny:1b", effort: "" }, provider: mine }))
  expect([named.state, named.asked!.projects[0]!.profile.roles.coder[0]!.model]).toEqual(["waiting", "tiny:1b"])
  expect(good(await factory.name(where, "fast", null)).state).toBe("refused")
})

test("the owner sets the daily limit in the app, and it is asked again only when a layer below becomes stricter", async () => {
  const { where, change } = await setUp(), day = (result: Resolution): number => result.inForce!.projects[0]!.profile.budgets.dayUsd
  await running(where, change)
  const chosen = good(await factory.choose(where, { key: "budgets.dayUsd", value: 60, by: "person:owner" }))
  expect([chosen.state, day(chosen), chosen.settings.find(item => item.key === "budgets.dayUsd")]).toMatchObject(["ready", 60, { value: 60, origin: { layer: "machine", chosen: { by: "person:owner" } }, under: [{ value: 20 }, { value: 20 }] }])
  const file = join(where.tree, "factory.yaml")
  writeFileSync(file, readFileSync(file, "utf8").replace("  judges:", "  budgets: { dayUsd: 5 }\n  judges:"))
  const stricter = await factory.resolve(where)
  expect([stricter.state, stricter.asks.map(ask => ask.key), day(stricter)]).toEqual(["waiting", ["budgets.dayUsd"], 20])
  const back = good(await factory.choose(where, { key: "budgets.dayUsd", value: null, by: "person:owner" }))
  expect([back.state, day(back)]).toEqual(["ready", 5])
  for (const value of [0, -1, NaN, "ask" as const]) expect(wrong(await factory.choose(where, { key: "budgets.dayUsd", value, by: "person:owner" }))).toContain("budgets.dayUsd")
  expect(good(await factory.choose(where, { key: "autonomy.merge", value: "ask", by: "person:owner" })).inForce!.projects[0]!.profile.autonomy.merge).toBe("ask")
})

test("the state folder is private, and nothing is written there by looking", async () => {
  const { where, change } = await setUp()
  await factory.resolve(where)
  expect(existsSync(where.home)).toBe(false)
  await running(where, change)
  const stat = (path: string): string => (statSync(join(where.home, path)).mode & 0o777).toString(8)
  expect([stat("."), stat("trees"), stat(join("trees", readdirSync(join(where.home, "trees"))[0]!)), stat("copies"), stat("factories")]).toEqual(["700", "700", "600", "700", "700"])
})
