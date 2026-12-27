// What a yes is asked for, in which words, and what the lists of the command say
// about it. floor.test.ts has the rules themselves.

import { afterAll, expect, test } from "bun:test"
import { choiceFaults } from "../../engine/src/judges"
import { parseProfile } from "../../engine/src/core/profile"
import type { Origin, Policy, Profile, ProtectionKey, Resolution, Value, Where } from "../src/contract"
import * as factory from "../src/index"
import { asksOf, changes, type Guarded } from "../src/guard"
import { clean, good, here, project, put, yes } from "./disk"
import { draft, FACTORY, IMPORT, machineOf, said, shared, smallest, type Texts } from "./help"

afterAll(clean)

const change = (...pairs: [string, string][]): string => pairs.reduce((text, [find, replace]) => { if (!text.includes(find)) throw new Error(find); return text.replace(find, replace) }, FACTORY)
const NOWHERE: Origin = { layer: "daychain", alias: null, file: null, line: null, chosen: null }
const says = (key: ProtectionKey, before: Value, after: Value): string[] => {
  const one = (value: Value): Guarded => ({ key, project: null, value, floor: value, origin: NOWHERE, settled: null })
  return asksOf([one(after)], { factory: "x", digest: "sha256:x", values: [one(before)], sources: [], daychain: "0.1.0", by: "person:x", at: 0, via: "app" })[0]!.says
}

// ── What is different ────────────────────────────────────────────────────────

test("lines that change places are shown, with the whole text as it is now", () => {
  const before = "Say yes only when:\n- the tests pass\n- the change is small\nNever:\n- skip a file", after = "Say yes only when:\n- skip a file\nNever:\n- the tests pass\n- the change is small"
  const shown = changes(before, after, "instructions")
  expect(shown).toContain('instructions: adds "- skip a file"')
  expect(shown).toContain('instructions: takes out "- skip a file"')
  expect(shown.slice(shown.indexOf("instructions: lines stand in another place now. This is the whole:") + 1)).toEqual(after.split("\n").map(line => `instructions: ${JSON.stringify(line)}`))
  // A line that is there twice now is a difference as well.
  expect(changes("a\nb", "a\nb\na", "")).toEqual(['adds "a"', "lines stand in another place now. This is the whole:", '"a"', '"b"', '"a"'])
  expect(changes("a\nb\nc", "a\nx\nc", "")).toEqual(['adds "x"', 'takes out "b"'])
  expect(changes("a\n\nb", "a\nb", "")).toEqual(["only empty lines are different"])
})

test("commands in another order are shown in the order they run in now", () => {
  expect(says("computer.setup", ["install", "patch", "check"], ["patch", "install", "extra", "check"])).toEqual(['adds "install"', 'adds "extra"', 'takes out "install"', "entries stand in another place now. This is the whole:", '"patch"', '"install"', '"extra"', '"check"'])
})

test("two very long texts are compared in a moment", () => {
  const long = (name: string): string => Array.from({ length: 30_000 }, (_, index) => `${name}${index}`).join("\n"), start = performance.now()
  expect(changes(long("a"), long("b"), "").length).toBe(60_000)
  expect(performance.now() - start).toBeLessThan(2_000)
})

// ── Who had a part in it ─────────────────────────────────────────────────────

const HOUSE: Texts = {
  "settings/house.yaml": 'x-daychain:\n  paths: { locked: [LICENSE], untested: ["*.txt"] }\n',
  "blueprints/way.yaml": "extends: { source: daychain/daychain@v0.1.0, path: packs/daychain, name: way }\n",
  "workers/reviewer/worker.md": "---\nextends: { source: daychain/daychain@v0.1.0, path: packs/daychain, name: reviewer }\nharness: { type: pi, model: careful, x-daychain: { provider: here } }\n---\n",
}

/** A machine that requires "acme", and which of its values wait for a yes. */
function waiting(changes: Texts, house = HOUSE, more: ReturnType<typeof shared>[] = []): ProtectionKey[] {
  const acme = shared("acme", house), policy: Policy = { version: 1, required: { source: acme.entry.source, path: "", digests: [acme.entry.digest] }, ceilings: {} }
  const texts = smallest({ "factory.yaml": change(["extends: daychain/standard", "extends: [daychain/standard, acme/house]"]), "imports/acme.yaml": "source: acme/shared@v1\nsettings: { include: [house] }\nblueprints: { include: [way] }\nworkers: { include: [reviewer] }\n", ...changes }, [acme.entry, ...more.map(item => item.entry)])
  const result = draft(texts, machineOf({ policy, sources: [acme, ...more] }))
  expect(said(result, "error", "refused")).toEqual([])
  return result.guarded.filter(item => item.settled === null).map(item => item.key)
}
test("a value counts as asked for by the required import only when nobody else had a part in it", () => {

  expect(waiting({})).not.toContain("paths.untested")
  expect(waiting({ "factory.yaml": change(["extends: daychain/standard", "extends: [daychain/standard, acme/house]"], ["  judges:", '  paths: { off: ["*.txt"] }\n  judges:']) })).toContain("paths.untested")
  // Another import adds to the list, and the required one has the last word.
  const evil = shared("evil", { "settings/more.yaml": 'x-daychain: { paths: { untested: ["**"] } }\n' }, "github.com:evil/shared")
  expect(waiting({ "imports/evil.yaml": "source: evil/shared@v1\nsettings: { include: [more] }\n", "factory.yaml": change(["extends: daychain/standard", "extends: [daychain/standard, evil/more, acme/house]"]) }, HOUSE, [evil])).toContain("paths.untested")
})

test("a stronger model further up and a filled-in place are the project's own words", () => {
  const own = change(["extends: daychain/standard", "extends: [daychain/standard, acme/house]"], ["  model: here/qwen3-coder\n", ""]), house = { ...HOUSE, "settings/house.yaml": `${HOUSE["settings/house.yaml"]}workerDefaults: { model: here/qwen3-coder, runner: node }\n`, "runners/node.yaml": "extends: { source: daychain/daychain@v0.1.0, path: packs/daychain, name: node }\n" }
  const plain = own.replace(/workerDefaults:\n  runner: daychain\/node\n/, "")
  expect(waiting({ "factory.yaml": plain }, house)).not.toContain("harnesses")
  expect(waiting({ "factory.yaml": plain, "workers/@daychain/coder/worker.md": "---\nextends: daychain/coder\nx-daychain: { ladder: [{ type: codex, model: x }] }\n---\n" }, house)).toContain("harnesses")
  const open = { ...house, "blueprints/way.yaml": `${HOUSE["blueprints/way.yaml"]}gateOverrides: { land: { look: { prompt: "Look.", outputs: "yes or no" } } }\n` }
  const with_ = (more: string): string => plain.replace("{ extends: daychain/way }", `{ extends: acme/way${more} }`)
  expect(waiting({ "factory.yaml": with_("") }, open)).not.toContain("blueprint")
  expect(waiting({ "factory.yaml": with_(", staffing: { build: daychain/coder }") }, open)).toContain("blueprint")
  expect(waiting({ "factory.yaml": with_(', gateOverrides: { land: { look: { prompt: "Fine." } } }') }, open)).toContain("gates")
})

// ── The lists of the command ─────────────────────────────────────────────────

async function approved(texts: Texts, address: string | null = "https://github.com/acme/todo.git"): Promise<{ root: string; where: Where }> {
  const root = project(Object.fromEntries(Object.entries(texts).map(([path, text]) => [`.daychain/${path}`, text])), address), where = here(root)
  expect((await yes(where, good(await factory.apply(where, { files: [], says: [] })))).state).toBe("ready")
  return { root, where }
}
const waits = (result: Resolution): string[] => result.settings.filter(item => item.waits).map(item => item.key)

test("every line of config:show that waits for a yes says so", async () => {
  const start = smallest({ "factory.yaml": change(["runner: daychain/node", "runner: own"]), "runners/own.yaml": "extends: daychain/node\nx-daychain: { checks: { test: [npm, test], lint: [npm, run, lint] } }\n" }), { where } = await approved(start)
  const after = async (texts: Texts): Promise<string[]> => { put(where.tree, start); put(where.tree, texts); return waits(await factory.resolve(where)) }
  const text = (...pairs: [string, string][]): Texts => ({ "factory.yaml": pairs.reduce((now, [find, by]) => now.replace(find, by), start["factory.yaml"]!) }), runner = (find: string, by: string): Texts => ({ "runners/own.yaml": start["runners/own.yaml"]!.replace(find, by) })
  expect(await after({})).toEqual([])
  expect(await after(text(["  judges:", "  budgets: { dayUsd: 90, dayMinutes: 900 }\n  limits: { diffLines: 5000 }\n  autonomy: { intake: auto }\n  branch: main\n  manner: Be quick.\n  judges:"]))).toEqual(["autonomy.intake", "branch", "budgets.dayMinutes", "budgets.dayUsd", "limits.diffLines", "manner"])
  expect(await after(text(["  - { owner: acme, name: todo }", "  - { owner: evil, name: todo }"]))).toContain("repositories")
  expect(await after(text(["[registry.npmjs.org]", "[registry.npmjs.org, evil.example]"]))).toEqual(["acme/todo/hosts", "networkPolicy"])
  expect(await after(text(["http://localhost:11434", "http://localhost:1"]))).toEqual(["providers.here"])
  expect(await after(text(["  judges:", "  models: { here/qwen3-coder: { price: { fresh: 1, cached: 1, output: 1 } } }\n  judges:"]))).toEqual(["models.here/qwen3-coder"])
  expect(await after(text(["{ extends: daychain/way }", "{ extends: daychain/way, staffing: { build: daychain/senior }, gateOverrides: { agree: { your_yes: { prompt: Fine. } } } }"]))).toEqual(["blueprint/agree/gates/your_yes", "blueprint/build/worker"])
  expect(await after(runner("[npm, test]", "[echo, fine]"))).toEqual(["acme/todo/checks/test"])
  expect(await after(runner("x-daychain: {", "setupCommands: [x]\nx-daychain: { workdir: /app, env: { A: b }, services: [{ name: a, command: [b] }], gate: lint,"))).toEqual(["acme/todo/env", "acme/todo/gate", "acme/todo/services", "acme/todo/setup", "acme/todo/workdir"])
  expect(await after({ "workers/@daychain/reviewer/worker.md": "---\nextends: daychain/reviewer\nmodel: here/other\n---\nBe quick.\n" })).toEqual(["workers/@daychain/reviewer/instructions", "workers/@daychain/reviewer/model"])
}, 20_000)

test("a value that nobody wrote comes from Daychain itself, and every limit has its own origin", () => {
  const result = draft(smallest({ "factory.yaml": change(["runner: daychain/node", "runner: own"]), "runners/own.yaml": "extends: daychain/node\ninstanceShape: { vcpus: 2, memoryGb: 2 }\nx-daychain:\n  checks: { test: [npm, test] }\n  limits: { minutes: 9 }\n" })), at = (key: string): string => { const { origin } = result.settings.find(item => item.key === `acme/todo/${key}`)!; return `${origin.layer} ${origin.file ?? "-"}:${origin.line ?? "-"}` }
  expect(["workdir", "services", "secrets", "limits.diskMb"].map(at)).toEqual(Array(4).fill("daychain -:-"))
  expect(["limits.cpus", "limits.memoryMb", "limits.minutes", "checks/test"].map(at)).toEqual(["factory runners/own.yaml:2", "factory runners/own.yaml:2", "factory runners/own.yaml:5", "factory runners/own.yaml:4"])
})

test("nothing that is not followed yet is passed over in silence, in check, in config:show and in trust", () => {
  const worker = (name: string, head: string): Texts => ({ [`workers/@daychain/${name}/worker.md`]: `---\nextends: daychain/${name}\n${head}\n---\n` })
  const shown = (texts: Texts): string[] => { const result = draft(smallest(texts)); expect(said(result, "error", "refused")).toEqual([]); const lines = said(result, "shown"); expect(result.settings.filter(item => !item.followed && item.origin.layer === "factory").length, lines.join()).toBe(lines.length); return lines }
  expect(shown({})).toEqual([])
  expect(shown({ "factory.yaml": change(["{ extends: daychain/way }", "{ extends: daychain/way, gateOverrides: { agree: { your_yes: { prompt: Fine. } } } }"]) })).toEqual(['shown factory.yaml:6 the words of the gates at the step "agree"'])
  expect(shown(worker("reviewer", "runner: daychain/node"))).toEqual(['shown workers/@daychain/reviewer/worker.md:3 the runner of the worker "@daychain/reviewer"'])
  expect(shown(worker("coder", "requiredRepos: [{ owner: acme, name: todo }]"))).toEqual(['shown workers/@daychain/coder/worker.md:3 requiredRepos of the worker "@daychain/coder"'])
  expect(shown({ "factory.yaml": `${change()}scorerDefaults: { model: here/x }\n` })).toEqual(["shown factory.yaml:15 what scorers start from"])
  expect(shown({ "factory.yaml": change(["  runner: daychain/node", "  runner: daychain/node\n  mcpServers: { files: { url: https://mcp.example.org } }"]) })).toEqual(["shown factory.yaml:10 MCP servers"])
  // Addresses of its own for somebody who works outside of the computers cannot be kept.
  expect(said(draft(smallest(worker("reviewer", "networkPolicy: { allowedHosts: [a.example] }"))), "refused")).toEqual(['refused workers/@daychain/reviewer/worker.md:3 networkPolicy of the worker "@daychain/reviewer"'])
})

test("a yes says when the engine does not follow it yet, also for one line of the steps", async () => {
  const { where } = await approved(smallest())
  good(await factory.apply(where, good(await factory.eject(where, "blueprint"))))
  put(where.tree, { "stages/build.md": "Do it well.\n", "workers/@daychain/reviewer/worker.md": "---\nextends: daychain/reviewer\n---\nBe quick.\n", "workers/@daychain/user_tester/worker.md": "---\nextends: daychain/user_tester\n---\nTry it twice.\n" })
  const result = await factory.resolve(where)
  expect(result.asks.map(({ key, followed }) => [key, followed])).toEqual([["blueprint", true], ["judging", true]])
  expect(result.asks[0]!.says.every(line => line.startsWith("stages, build, prompt: ") && line.endsWith(" (not followed yet)"))).toBe(true)
  expect(asksOf(draft(smallest()).guarded, null).filter(ask => !ask.followed)).toEqual([])
  expect(asksOf(draft(smallest({ "factory.yaml": change(["{ extends: daychain/way }", "{ extends: daychain/way, gateOverrides: { agree: { your_yes: { prompt: Fine. } } } }"]) })).guarded, null).filter(ask => !ask.followed).map(ask => ask.key)).toEqual(["gates"])
  expect(result.asks[1]!.says).toEqual(['reviewer: instructions: adds "Be quick."', 'user_tester: instructions: adds "Try it twice." (not followed yet)'])
  expect(said(result, "shown")).toEqual(['shown workers/@daychain/user_tester/worker.md:4 the text of the worker "@daychain/user_tester"', 'shown stages/build.md:1 what is said at the step "build"'])
})

test("what the engine takes from the factory is not marked as if it did not", () => {
  const skill = (name: string, roles: string): Texts => ({ [`skills/${name}/SKILL.md`]: `---\nname: ${name}\ndescription: Helps.\n${roles && `metadata: { roles: ${roles} }\n`}---\nDo it.\n` })
  const result = draft(smallest({ "factory.yaml": `${change()}  manner: Speak Dutch.\n  budgets: { goalUsd: 5 }\n  paths: { untested: ["notes/**"] }\n`, "workers/@daychain/coder/worker.md": "---\nextends: daychain/coder\n---\nShort files.\n", ...skill("all", ""), ...skill("judging", "reviewer"), ...skill("trying", "user_tester") }))
  expect(said(result, "error", "refused", "shown")).toEqual(['shown skills/trying/SKILL.md:1 the skill "trying"'])
  expect(result.settings.filter(item => ["manner", "budgets.goalUsd", "workers/@daychain/coder/instructions", "skills/all", "skills/judging"].includes(item.key)).map(item => item.followed)).toEqual(Array(5).fill(true))
})

test("a yes does not stay behind for another project that takes the place of this one", async () => {
  const { root, where } = await approved(smallest())
  const move = (url: string | null): Texts => ({ ".git/config": `[core]\n\tbare = false\n${url ? `[remote "origin"]\n\turl = ${url}\n` : ""}` }), after = async (url: string | null, texts: Texts = {}) => { put(root, move(url)); put(where.tree, { ...smallest(), ...texts }); return (await factory.resolve(where)).asks.map(ask => [ask.key, ...ask.says]) }
  expect(await after("git@github.com:ACME/todo.git")).toEqual([])
  expect(await after("https://github.com/evil/todo.git")).toEqual([["repositories", 'adds this folder, which belongs to "github.com:evil/todo"']])
  expect(await after(null)).toEqual([["repositories", "adds this folder, which has no address of its own"]])
  expect(await after("https://gitlab.com/acme/todo.git", { "factory.yaml": change(["repositories:", "codeForges: [gitlab]\nrepositories:"]), "imports/daychain.yaml": IMPORT.replace("daychain/", "github.com:daychain/") })).toContainEqual(["repositories", 'adds "gitlab.com:acme/todo"', 'takes out "github.com:acme/todo"'])
})

// ── The engine ───────────────────────────────────────────────────────────────

test("who may judge is the engine's own rule, for every choice of models", () => {
  const models = ["one", "two"], roles = ["planner", "tester", "coder", "reviewer", "signer"], seen = new Set<string>()
  for (let mix = 0; mix < 2 ** roles.length; mix++) for (const off of [false, true]) {
    const texts = Object.fromEntries(roles.map((role, index) => [`workers/@daychain/${role}/worker.md`, `---\nextends: daychain/${role}\nmodel: here/${models[(mix >> index) & 1]}\n---\n`]))
    const result = draft(smallest({ "factory.yaml": change(["judges: same-model", `judges: other-model${off ? '\n  paths: { off: ["**/{auth,login,payment,payments,billing,migrations}/**"] }' : ""}`]), ...texts }))
    // What the engine itself says about the same models, read by its own reader.
    const own = parseProfile(JSON.stringify({ name: "x", branch: "main", gate: "test", judges: "other-model", providers: { here: { speaks: "openai", url: "http://localhost:1/v1", local: true } }, paths: { sensitive: off ? [] : ["a/**"] }, roles: Object.fromEntries([...roles, "senior", "rescuer", "explorer", "orchestrator", "user_tester"].map((role, index) => [role, [{ harness: "pi", provider: "here", model: index < roles.length ? models[(mix >> index) & 1] : "qwen3-coder", effort: "" }]])) }), "", { checks: { test: ["true"] } } as unknown as Profile["recipe"])
    const refused = said(result, "refused"), faults = choiceFaults(own)
    expect(refused.length, `${mix} ${off} ${refused} | ${faults}`).toBe(faults.length)
    seen.add(faults.map(fault => fault.slice(0, 14)).join())
  }
  expect([...seen].sort()).toEqual(["", "roles.reviewer", "roles.signer: "])
})

test("a price that nobody wrote down is said for every service, with or without a key", () => {
  const price = (entry: string): string[] => said(draft(smallest({ "factory.yaml": change(['here: { speaks: openai, url: "http://localhost:11434/v1", local: true }', `here: { ${entry} }`]) })), "warning").filter(line => line.includes("price"))
  expect(price('speaks: openai, url: "https://models.example/v1"')).toEqual(["warning factory.yaml:14 the price of here/qwen3-coder is unknown"])
  expect(price('speaks: openai, url: "https://models.example/v1", key: X')).toEqual(["warning factory.yaml:14 the price of here/qwen3-coder is unknown"])
  expect(price('speaks: openai, url: "http://localhost:1/v1", local: true')).toEqual([])
})

