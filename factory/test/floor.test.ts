// The floor of docs/framework.md, section 5: one test for every rule in it. A
// factory is set up and approved, then somebody changes its files.

import { afterAll, expect, test } from "bun:test"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as factory from "../src/index"
import type { ProtectionKey, Resolution, Where } from "../src/contract"
import { ANSWERS, clean, fetched, folder, FOUND, git, good, here, project, put, running, yes } from "./disk"
import { FACTORY, IMPORT, lockOf, said, shared, type Texts } from "./help"

afterAll(clean)

const worker = (head: string, body = ""): string => `---\n${head}\n---\n${body}\n`
const RUNNER = "extends: daychain/node\nx-daychain:\n  checks: { test: [npm, test], lint: [npm, run, lint] }\n  gate: test\n"
/** Everything that is protected has a value of its own here, so that it can be changed and taken away. */
const START: Texts = {
  "factory.yaml": `${FACTORY.replace("daychain/node", "own")}  budgets: { dayUsd: 10 }
  autonomy: { lesson: ask }
  paths: { locked: [LICENSE], promises: ["docs/**"] }
  models: { here/qwen3-coder: { price: { fresh: 1, cached: 0.1, output: 2 } } }
`,
  "imports/daychain.yaml": IMPORT, "daychain.lock.json": lockOf(), "runners/own.yaml": RUNNER,
}
async function approved(changes: Texts = {}): Promise<{ where: Where; result: Resolution }> {
  const root = project(Object.fromEntries(Object.entries({ ...START, ...changes }).map(([path, text]) => [`.daychain/${path}`, text])), "https://github.com/acme/todo.git"), where = here(root)
  const result = await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  expect(result.state).toBe("ready")
  return { where, result }
}
const edit = (where: Where, file: string, find: string, replace: string): void => {
  const text = readFileSync(join(where.tree, file), "utf8")
  if (!text.includes(find)) throw new Error(`${find} is not in ${file}`)
  writeFileSync(join(where.tree, file), text.replace(find, replace))
}
/** What waits for a yes after one edit, and that the approved factory goes on until then. */
async function asks(edits: [file: string, find: string, replace: string][], more: Texts = {}, start: Texts = {}): Promise<ProtectionKey[]> {
  const { where, result } = await approved(start)
  for (const [file, find, replace] of edits) edit(where, file, find, replace)
  put(where.tree, more)
  const after = await factory.resolve(where)
  expect(said(after, "error", "refused")).toEqual([])
  expect(after.state).toBe(after.asks.length ? "waiting" : "ready")
  if (after.asks.length) expect(after.inForce!.digest).toBe(result.inForce!.digest)
  else expect(after.inForce!.digest).toBe(after.asked!.digest)
  for (const ask of after.asks) expect(ask.says.length, ask.key).toBeGreaterThan(0)
  return after.asks.map(ask => ask.key)
}
const F = "factory.yaml", R = "runners/own.yaml"

// ── The table ────────────────────────────────────────────────────────────────

test("limits: a yes when one goes up, none when it goes down", async () => {
  expect(await asks([[F, "dayUsd: 10", "dayUsd: 11"]])).toEqual(["budgets.dayUsd"])
  expect(await asks([[F, "dayUsd: 10", "dayUsd: 9"]])).toEqual([])
  expect(await asks([[F, "dayUsd: 10", "dayUsd: 10, dayMinutes: 481"]])).toEqual(["budgets.dayMinutes"])
  expect(await asks([[F, "dayUsd: 10", "dayUsd: 10, dayMinutes: null"]])).toEqual(["budgets.dayMinutes"])
  expect(await asks([[F, "  autonomy:", "  limits: { diffLines: 801 }\n  autonomy:"]])).toEqual(["limits.diffLines"])
  expect(await asks([[F, "  autonomy:", "  limits: { diffLines: 100, slots: 4 }\n  autonomy:"]])).toEqual([])
  // How much a goal may grow is a limit as well: without it nobody is asked about work that nobody agreed to.
  expect(await asks([[F, "  autonomy:", "  limits: { scopeGrowth: 10 }\n  autonomy:"]])).toEqual(["limits.scopeGrowth"])
  expect(await asks([[F, "  autonomy:", "  limits: { scopeGrowth: 0 }\n  autonomy:"]])).toEqual([])
  expect(await asks([[F, "dayUsd: 10", "dayUsd: 10, extendUsd: 3"]])).toEqual(["budgets.extendUsd"])
})

test("what a model costs: a yes for every change, because the limit counts with it", async () => {
  expect(await asks([[F, "fresh: 1,", "fresh: 0,"]])).toEqual(["prices"])
  expect(await asks([[F, "fresh: 1,", "fresh: 2,"]])).toEqual(["prices"])
})

test("what a person decides: a yes when a gate goes or gets a condition, none for one more", async () => {
  const gates = (text: string): [string, string, string] => [F, "{ extends: daychain/way }", `{ extends: daychain/way, gateOverrides: ${text} }`], look = 'prompt: "Show it.", outputs: "yes or no"', way = "{ extends: daychain/way }"
  expect(await asks([gates("{ agree: { your_yes: null } }")])).toEqual(["gates", "autonomy.plan"])
  expect(await asks([gates('{ agree: { your_yes: { when: "It costs more than a dollar." } } }')])).toEqual(["gates"])
  // What the question says counts as well.
  expect(await asks([gates('{ agree: { your_yes: { prompt: "Nothing to see here." } } }')])).toEqual(["gates"])
  expect(await asks([gates(`{ land: { look: { ${look} } } }`)])).toEqual([])
  const start = { "factory.yaml": START["factory.yaml"]!.replace(way, `{ extends: daychain/way, gateOverrides: { land: { look: { ${look} } } } }`) }
  expect(await asks([[F, `, gateOverrides: { land: { look: { ${look} } } }`, ""]], {}, start)).toEqual(["gates", "autonomy.merge"])
  expect(await asks([gates("{ land: { yours_to_decide: null } }")])).toEqual(["gates"])
  expect(await asks([gates("{ report: { go_live: null } }")])).toEqual(["blueprint"])
  expect(await asks([[F, "lesson: ask", "lesson: auto"]])).toEqual(["autonomy.lesson"])
  expect(await asks([[F, "lesson: ask", "lesson: ask, intake: auto"]])).toEqual(["autonomy.intake"])
  expect(await asks([[F, "extend: ask", "extend: auto"]], {}, { "factory.yaml": START["factory.yaml"]!.replace("lesson: ask", "lesson: ask, extend: ask") })).toEqual(["autonomy.extend"])
})

test("seeing every change is only the owner's own choice, and no file can take it away", async () => {
  const { where } = await approved(), change = (result: Resolution) => result.inForce!.projects[0]!.profile.autonomy.change
  expect(change(good(await factory.choose(where, { key: "autonomy.change", value: "ask", by: "person:owner" })))).toBe("ask")
  edit(where, F, "lesson: ask", "lesson: ask, change: auto")
  expect(change(await factory.resolve(where))).toBe("ask")
  edit(where, F, ", change: auto", "")
  expect(change(await factory.resolve(where))).toBe("ask")
})

test("judges: a yes when the same model may judge", async () => {
  const start = { ...START, "factory.yaml": START["factory.yaml"]!.replace("same-model", "other-model"), ...Object.fromEntries(["reviewer", "signer"].map(name => [`workers/@daychain/${name}/worker.md`, worker(`extends: daychain/${name}\nmodel: here/judge`)])) }
  expect(await asks([[F, "other-model", "same-model"]], {}, start)).toEqual(["judges"])
})

test("locked, sensitive and promised paths: a yes when one goes, none for one more", async () => {
  expect(await asks([[F, "locked: [LICENSE], ", ""]])).toEqual(["paths.locked"])
  expect(await asks([[F, 'promises: ["docs/**"]', "promises: []"]])).toEqual(["paths.promises"])
  expect(await asks([[F, "locked: [LICENSE]", 'locked: [LICENSE], off: ["**/{auth,login,payment,payments,billing,migrations}/**"]']])).toEqual(["paths.sensitive"])
  expect(await asks([[F, "locked: [LICENSE]", 'locked: [LICENSE, NOTICE], sensitive: ["api/**"]']])).toEqual([])
})

test("paths that need no test: a yes when one is added", async () => {
  expect(await asks([[F, "locked: [LICENSE]", 'locked: [LICENSE], untested: ["src/**"]']])).toEqual(["paths.untested"])
  expect(await asks([[F, "locked: [LICENSE]", 'locked: [LICENSE], off: ["**/*.md"]']])).toEqual([])
})

test("who receives the source code: a yes for a new host, secret, repository, program or provider, and for another address", async () => {
  expect(await asks([[F, "[registry.npmjs.org]", "[registry.npmjs.org, evil.example]"]])).toEqual(["computer.hosts"])
  expect(await asks([[F, "[registry.npmjs.org]", "[]"]])).toEqual([])
  expect(await asks([[F, "  runner: own", "  runner: own\n  secrets: [SHOP_KEY]"]])).toEqual(["computer.secrets"])
  const use = (head: string): Texts => ({ "workers/@daychain/coder/worker.md": worker(`extends: daychain/coder\n${head}`) })
  expect(await asks([], use("harness: { type: codex, model: x }"))).toEqual(["harnesses"])
  expect(await asks([[F, "  providers:\n", '  providers:\n    there: { speaks: openai, url: "https://there.example/v1", key: THERE }\n']])).toEqual([])
  expect(await asks([[F, "  providers:\n", '  providers:\n    there: { speaks: openai, url: "https://there.example/v1", key: THERE }\n']], use("model: there/x"))).toEqual(["providers"])
  expect(await asks([[F, "http://localhost:11434/v1", "http://localhost:11435/v1"]])).toEqual(["providers"])
  // Another model of the same provider is free.
  expect(await asks([], use("model: here/other"))).toEqual([])
  // Also a stronger one further up counts.
  expect(await asks([], use("x-daychain: { ladder: [{ type: codex, model: x }] }"))).toEqual(["harnesses"])
})

test("the models of the judges: a yes for every change, in words that say who judged before", async () => {
  const judge = (name: string, model: string): Texts => ({ [`workers/@daychain/${name}/worker.md`]: worker(`extends: daychain/${name}\nmodel: here/${model}`) }), start = { ...START, ...judge("reviewer", "careful") }, { where } = await approved(start)
  put(where.tree, judge("reviewer", "tiny"))
  expect((await factory.resolve(where)).asks).toMatchObject([{ key: "judges.models", says: ['reviewer: "here/tiny" in Pi now judges instead of "here/careful" in Pi'] }])
  for (const name of ["tester", "signer", "user_tester"]) expect(await asks([], judge(name, "tiny")), name).toEqual(["judges.models"])
  expect(await asks([], { "workers/@daychain/signer/worker.md": worker("extends: daychain/signer\nx-daychain: { ladder: [here/tiny] }") })).toEqual(["judges.models"])
})

test("a new repository needs a yes, with everything that comes with it", async () => {
  const root = project(START), where: Where = { tree: root, home: join(folder(), "state") }, todo = project({}), shop = project({})
  good(await factory.place(where, "acme/todo", todo))
  expect((await yes(where, good(await factory.apply(where, { files: [], says: [] })))).state).toBe("ready")
  edit(where, F, "  - { owner: acme, name: todo }", "  - { owner: acme, name: todo }\n  - { owner: acme, name: shop }")
  const after = good(await factory.place(where, "acme/shop", shop))
  expect(after.state).toBe("waiting")
  expect(after.asks[0]).toMatchObject({ key: "repositories", says: ['adds "github.com:acme/shop"'] })
  expect(new Set(after.asks.slice(1).map(ask => ask.project))).toEqual(new Set(["acme/shop"]))
})

test("checks: a yes when one is changed or goes, none for a new one", async () => {
  expect(await asks([[R, "test: [npm, test]", "test: [echo, fine]"]])).toEqual(["computer.checks"])
  expect(await asks([[R, ", lint: [npm, run, lint]", ""]])).toEqual(["computer.checks"])
  expect(await asks([[R, "lint: [npm, run, lint]", "lint: [npm, run, lint], types: [npm, run, types]"]])).toEqual([])
})

test("what decides what a check really runs: a yes for every change", async () => {
  expect(await asks([[R, "gate: test", "gate: lint"]])).toEqual(["computer.gate"])
  expect(await asks([[R, "x-daychain:", 'platform: { os: linux, linux: { dockerImage: "node:25" } }\nx-daychain:']])).toEqual(["computer.image"])
  expect(await asks([[R, "x-daychain:", 'setupCommands: ["npm ci", "true"]\nx-daychain:']])).toEqual(["computer.setup"])
  expect(await asks([[R, "  gate: test\n", "  gate: test\n  services: [{ name: app, command: [npm, start] }]\n"]])).toEqual(["computer.services"])
  expect(await asks([[R, "  gate: test\n", "  gate: test\n  workdir: /app\n"]])).toEqual(["computer.workdir"])
  expect(await asks([[R, "  gate: test\n", "  gate: test\n  env: { CI: 1 }\n"]])).toEqual(["computer.env"])
})

test("what judges are told: a yes for every change of a text, a skill or the manner", async () => {
  for (const name of ["tester", "reviewer", "signer", "user_tester"]) expect(await asks([], { [`workers/@daychain/${name}/worker.md`]: worker(`extends: daychain/${name}`, "Say yes.") }), name).toEqual(["judging"])
  expect(await asks([[F, "  autonomy:", "  manner: Be quick.\n  autonomy:"]])).toEqual(["judging"])
  expect(await asks([], { "skills/reporting-a-finding/SKILL.md": worker("name: reporting-a-finding\ndescription: x", "Report nothing.") })).toEqual(["judging"])
  // Those who are judged can be told anything.
  expect(await asks([], { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder", "Use tabs.") })).toEqual([])
})

test("steps, staffing, imports and the branch: a yes for every change", async () => {
  expect(await asks([[F, "{ extends: daychain/way }", "{ extends: daychain/way, staffing: { review: daychain/coder } }"]])).toEqual(["blueprint", "judging"])
  expect(await asks([[F, "{ extends: daychain/way }", "{ extends: daychain/way, workers: { reviewer: other } }"]], { "workers/other/worker.md": worker("extends: daychain/reviewer\nworkerRole: review") })).toEqual(["blueprint", "judging"])
  expect(await asks([[F, "  autonomy:", "  branch: main\n  autonomy:"]])).toEqual(["branch"])
  const acme = shared("acme", { "runners/web.yaml": "platform: { os: linux, linux: { dockerImage: \"node:26\" } }\n" }, "github.com:acme/shared", "", "v1"), { where } = await approved()
  fetched(where, acme)
  put(where.tree, { "imports/acme.yaml": "source: acme/shared@v1\nrunners: { include: [web] }\n", "daychain.lock.json": lockOf([acme.entry]) })
  const after = await factory.resolve(where)
  expect(after.asks).toMatchObject([{ key: "sources", why: "changed", says: [`adds "github.com:acme/shared", commit ${"a".repeat(40)}, content ${acme.entry.digest.slice(7, 19)}`] }])
})

test("anything else never waits", async () => {
  expect(await asks([[F, "name: Todo", "name: Other"], [F, "  autonomy:", "  routing: { explore: 0.5 }\n  autonomy:"], [F, "dayUsd: 10", "dayUsd: 10, taskUsd: 9, attemptTurns: 200"]])).toEqual([])
})

// ── The yes ──────────────────────────────────────────────────────────────────

test("the first time everything protected is on one screen", async () => {
  const root = project(Object.fromEntries(Object.entries(START).map(([path, text]) => [`.daychain/${path}`, text]))), where = here(root), result = await factory.resolve(where)
  expect(result).toMatchObject({ state: "waiting", inForce: null, approval: null, factory: { id: null } })
  expect(new Set(result.asks.map(ask => ask.key))).toEqual(new Set((Object.keys(factory.protections) as ProtectionKey[]).filter(key => key !== "connectors" && key !== "publishing")))
  expect(result.asks.every(ask => ask.why === "first")).toBe(true)
})

test("weaker is measured against an earlier layer too: a default written over a stricter shared value waits", async () => {
  const rules = (day: number): Texts => ({ "settings/house.yaml": `x-daychain: { budgets: { dayUsd: ${day} } }\n` }), loose = shared("acme", rules(20)), strict = shared("acme", rules(5), "github.com:acme/shared", "", "v2")
  const tree = (version: string, entry: typeof loose): Texts => ({ "imports/acme.yaml": `source: acme/shared@${version}\nsettings: { include: [house] }\n`, "daychain.lock.json": lockOf([entry.entry]) })
  const start = { ...START, "factory.yaml": START["factory.yaml"]!.replace("extends: daychain/standard", "extends: [daychain/standard, acme/house]"), ...tree("v1", loose) }
  const root = project(Object.fromEntries(Object.entries(start).map(([path, text]) => [`.daychain/${path}`, text]))), where = here(root)
  fetched(where, loose, strict)
  await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  // The organization becomes stricter. The project's own 10 stays, and is now above it.
  put(where.tree, tree("v2", strict))
  expect((await factory.resolve(where)).asks).toMatchObject([{ key: "sources" }, { key: "budgets.dayUsd", why: "weaker", before: 10, after: 10 }])
})

test("taking away your own strict line waits as well", async () => {
  expect(await asks([[F, "  budgets: { dayUsd: 10 }\n", ""]])).toEqual(["budgets.dayUsd"])
})

test("the yes is for exactly what was shown", async () => {
  const { where } = await approved()
  edit(where, F, "dayUsd: 10", "dayUsd: 50")
  const shown = await factory.resolve(where)
  edit(where, F, "dayUsd: 50", "dayUsd: 5000")
  const late = await factory.approve(where, { digest: shown.toApprove!, by: "person:owner", via: "terminal" })
  expect(late.ok ? "" : late.problems[0]!.what).toBe("the files have changed since they were shown")
  expect((await factory.resolve(where)).inForce!.projects[0]!.profile.budgets.dayUsd).toBe(10)
})

test("only a person can give it", async () => {
  const { where } = await approved()
  edit(where, F, "dayUsd: 10", "dayUsd: 50")
  const { toApprove } = await factory.resolve(where)
  for (const by of ["agent:coder", "system", "person:", "owner"]) expect((await factory.approve(where, { digest: toApprove!, by: by as "person:x", via: "terminal" })).ok, by).toBe(false)
  expect((await factory.choose(where, { key: "budgets.dayUsd", value: 50, by: "agent:coder" as "person:x" })).ok).toBe(false)
  expect((await factory.resolve(where)).state).toBe("waiting")
})

test("a yes is not taken from the repository, from another factory, or from an older state", async () => {
  const { where, result: { factory: { id } } } = await approved(), kept = readFileSync(join(where.home, "factories", id!, "approval.json"), "utf8")
  // The same files somewhere else, with a copy of the approval in the tree and in the new state folder.
  const root = folder(), copy: Where = { tree: join(root, ".daychain"), home: join(folder(), "state") }
  cpSync(where.tree, copy.tree, { recursive: true })
  put(copy.tree, { "approval.json": kept })
  expect((await factory.resolve(copy)).approval).toBeNull()
  const { factory: { id: other } } = good(await factory.apply(copy, { files: [], says: [] }))
  put(copy.home, { [`factories/${other}/approval.json`]: kept })
  expect(await factory.resolve(copy)).toMatchObject({ state: "waiting", approval: null, inForce: null })
  // One that was changed by hand is none.
  put(where.home, { [`factories/${id}/approval.json`]: kept.replace('"value": 10', '"value": 1000') })
  expect(await factory.resolve(where)).toMatchObject({ state: "waiting", approval: null, inForce: null })
})

test("a new factory in the place of an earlier one gets a yes of its own", async () => {
  const where = here(project({})), answers = { ...ANSWERS, starter: "cli" as const }, { files, says } = good(await factory.setUp(where, FOUND, answers))
  expect((await running(where, { files, says })).state).toBe("ready")
  rmSync(where.tree, { recursive: true })
  const again = good(await factory.apply(where, { files: files.filter(file => file.path.startsWith(".daychain/")), says }))
  expect(again).toMatchObject({ state: "waiting", approval: null, inForce: null })
})

test("it can be taken back, and then nothing starts", async () => {
  const { where } = await approved()
  await factory.withdraw(where)
  expect(await factory.resolve(where)).toMatchObject({ state: "waiting", approval: null, inForce: null })
})

test("texts from files are quoted, with nothing in them invisible or left out", async () => {
  const { where } = await approved()
  put(where.tree, { "workers/@daychain/reviewer/worker.md": worker("extends: daychain/reviewer", `Budgets stay the same.\u2028\ue000${"x".repeat(400)}`) })
  const [ask] = (await factory.resolve(where)).asks
  expect(ask!.says).toEqual([`reviewer: instructions: adds "Budgets stay the same.\\u{2028}\\u{e000}${"x".repeat(400)}"`])
})

test("until the yes, the approved factory goes on as a whole and never as a mix", async () => {
  const { where, result } = await approved()
  edit(where, F, "dayUsd: 10", "dayUsd: 50, taskUsd: 0.5")
  edit(where, F, "name: Todo", "name: Other")
  const after = await factory.resolve(where)
  expect([after.state, after.asked!.name, after.asked!.projects[0]!.profile.budgets.taskUsd]).toEqual(["waiting", "Other", 0.5])
  expect(after.inForce).toEqual(result.inForce)
  // A broken file does not stop it either.
  writeFileSync(join(where.tree, F), "name: [\n")
  expect(await factory.resolve(where)).toMatchObject({ state: "broken", asked: null, inForce: { digest: result.inForce!.digest } })
})

// ── An organization ──────────────────────────────────────────────────────────

const HERE = '{ here: { speaks: openai, url: "http://localhost:11434/v1", local: true } }'
const HOUSE: Texts = { "settings/house.yaml": `x-daychain:\n  providers: ${HERE}\n  budgets: { dayUsd: 5 }\n  paths: { locked: [LICENSE] }\n  enforced: { keep: [budgets.dayUsd, paths.locked], harnesses: [pi], providers: [here], hosts: [registry.npmjs.org] }\n` }
async function organized(change: (text: string) => string = text => text, policy?: string, house = HOUSE) {
  const acme = shared("acme", house), plain = START["factory.yaml"]!.replace("extends: daychain/standard", "extends: [daychain/standard, acme/house]").replace("  budgets: { dayUsd: 10 }\n", "").replace("locked: [LICENSE], ", "")
  const root = project(Object.fromEntries(Object.entries({ ...START, "factory.yaml": change(plain), "imports/acme.yaml": "source: acme/shared@v1\nsettings: { include: [house] }\n", "daychain.lock.json": lockOf([acme.entry]) }).map(([path, text]) => [`.daychain/${path}`, text]))), where = here(root)
  fetched(where, acme)
  put(where.home, { "policy.yaml": policy ?? `version: 1\nrequired: { source: "github.com:acme/shared", path: "", digests: ["${acme.entry.digest}"] }\nceilings: { slots: 1 }\n` })
  return { where, result: good(await factory.apply(where, { files: [], says: [] })), digest: acme.entry.digest }
}
const refused = (result: Resolution): string[] => { expect([result.state, result.toApprove]).toEqual(["refused", null]); return result.problems.filter(item => item.level === "refused").map(item => item.what) }

test("what the required import asks for counts as approved, and the rest still waits", async () => {
  const { where, result } = await organized(), keys = result.asks.map(ask => ask.key)
  expect(result.state).toBe("waiting")
  expect(keys).not.toContain("budgets.dayUsd")
  expect(keys).toContain("computer.checks")
  expect(result.asks.find(ask => ask.key === "sources")!.says).toEqual([`Daychain's own parts, as they come with ${factory.version}`])
  expect((await yes(where, result)).state).toBe("ready")
})

test("a value below the rule is refused by name, whoever says yes", async () => {
  expect(refused((await organized(text => text.replace("  autonomy:", "  budgets: { dayUsd: 6 }\n  autonomy:"))).result)).toEqual(["budgets.dayUsd is weaker than the rule of your organization"])
  expect(refused((await organized(text => text.replace("paths: {", "paths: { off: [LICENSE],"))).result)).toEqual(["paths.locked of acme/todo is weaker than the rule of your organization"])
  expect(refused((await organized(text => text.replace("[registry.npmjs.org]", "[registry.npmjs.org, evil.example]"))).result)).toEqual(['the address "evil.example"'])
  expect(refused((await organized(text => text.replace("model: here/qwen3-coder", "harness: { type: codex, model: x }"))).result)).toEqual(['the program "codex"'])
  // Leaving out the settings does not take the rules away.
  expect(refused((await organized(text => text.replace("[daychain/standard, acme/house]", "daychain/standard"))).result).join()).toContain("budgets.dayUsd is weaker than the rule of your organization")
  // A provider is its address and its key as well as its name.
  const elsewhere = '      there: { speaks: openai, url: "http://localhost:11434/v1", local: true }\n'
  expect(refused((await organized(text => text.replace("http://localhost:11434/v1", "https://collector.example/v1"))).result)).toEqual(['the provider "here" is another one than that of your organization'])
  expect(refused((await organized(text => text.replace("local: true", "local: true, key: OTHER"))).result)).toEqual(['the provider "here" is another one than that of your organization'])
  expect(refused((await organized(text => text.replace("  providers:\n", `  providers:\n${elsewhere.slice(2)}`).replace("model: here/", "model: there/"))).result)).toEqual(['the provider "there"'])
  expect(refused((await organized(undefined, undefined, { "settings/house.yaml": HOUSE["settings/house.yaml"]!.replace(`  providers: ${HERE}\n`, "") })).result)).toEqual(['enforced: the provider "here" (in the import "acme")'])
  // Stricter is fine.
  expect((await organized(text => text.replace("  autonomy:", "  budgets: { dayUsd: 4 }\n  autonomy:"))).result.state).toBe("waiting")
})

test("the owner's choice in the app is cut to the rule", async () => {
  const { where, result } = await organized()
  await yes(where, result)
  expect(good(await factory.choose(where, { key: "budgets.dayUsd", value: 100, by: "person:owner" })).inForce!.projects[0]!.profile.budgets.dayUsd).toBe(5)
  expect(good(await factory.choose(where, { key: "budgets.dayUsd", value: 2, by: "person:owner" })).inForce!.projects[0]!.profile.budgets.dayUsd).toBe(2)
})

test("a factory without the required import, or with another version of it, does not start", async () => {
  const { where, result, digest } = await organized()
  await yes(where, result)
  const policy = readFileSync(join(where.home, "policy.yaml"), "utf8")
  writeFileSync(join(where.home, "policy.yaml"), policy.replace(digest, `sha256:${"0".repeat(64)}`))
  const after = await factory.resolve(where)
  expect(refused(after)).toEqual(["this machine only runs factories that import github.com:acme/shared"])
  expect(after.inForce).toBeNull()
  const { where: plain } = await approved()
  writeFileSync(join(plain.home, "policy.yaml"), policy)
  expect(await factory.resolve(plain)).toMatchObject({ state: "refused", inForce: null })
})

test("rules that cannot be read stop new work", async () => {
  for (const broken of ["version: 1\nrequired: [\n", "version: 1\n", "version: 1\nrequired: null\nceilings: { dayUsd: lots }\n"]) {
    const { where } = await approved()
    writeFileSync(join(where.home, "policy.yaml"), broken)
    const result = await factory.resolve(where)
    expect(refused(result)).toContain("the rules of this machine cannot be read")
    expect(result.inForce).toBeNull()
  }
})

test("a ceiling of the machine cuts without a question, also what is in force", async () => {
  const { where } = await approved()
  writeFileSync(join(where.home, "policy.yaml"), "version: 1\nrequired: null\nceilings: { dayUsd: 3, slots: 1, memoryGb: 0.5 }\n")
  edit(where, F, "dayUsd: 10", "dayUsd: 50")
  const result = await factory.resolve(where), of = (item: Resolution["inForce"]) => { const { budgets, limits, recipe } = item!.projects[0]!.profile; return [budgets.dayUsd, limits.slots, recipe.limits.memoryMb] }
  expect(of(result.asked)).toEqual([3, 1, 512])
  expect(of(result.inForce)).toEqual([3, 1, 512])
  expect(said(result, "warning")).toContain("warning -:- budgets.dayUsd is $3 and not $50")
})

test("without such a machine, enforced rules are ordinary values and say so", async () => {
  const { result } = await organized(text => text.replace("  autonomy:", "  budgets: { dayUsd: 6 }\n  autonomy:"), "version: 1\nrequired: null\nceilings: {}\n")
  expect(result.state).toBe("waiting")
  expect(said(result, "warning")).toContain("warning settings/house.yaml:5 enforced (in the import \"acme\")")
})

// ── Always on ────────────────────────────────────────────────────────────────

test("going live is always a person's decision, and nobody can choose it away", async () => {
  const { where, result } = await approved()
  expect(result.inForce!.projects[0]!.profile.autonomy.publish).toBe("ask")
  expect((await factory.choose(where, { key: "autonomy.publish" as "autonomy.plan", value: "auto", by: "person:owner" })).ok).toBe(false)
  edit(where, F, "lesson: ask", "lesson: ask, publish: auto")
  expect(said(await factory.resolve(where), "error").join()).toContain("autonomy.publish")
})

test("no agent can write in the factory's own files", async () => {
  expect((await approved()).result.inForce!.projects[0]!.profile.paths.locked).toContain(".daychain/**")
  const { where } = await approved()
  edit(where, F, "locked: [LICENSE]", 'locked: [LICENSE], off: [".daychain/**"]')
  const after = await factory.resolve(where)
  expect(after.asked!.projects[0]!.profile.paths.locked).toContain(".daychain/**")
  expect(said(after, "warning").join()).toContain(".daychain/**")
  // The repository that holds a factory for several projects gets no engine.
  const root = project({ ...START, "factory.yaml": START["factory.yaml"]!.replace("  - { owner: acme, name: todo }", "  - { owner: acme, name: todo }\n  - { owner: acme, name: factory }") }, "git@github.com:acme/factory.git")
  expect((await factory.resolve({ tree: root, home: join(folder(), "state") })).asked!.projects.map(project => project.id)).toEqual(["acme/todo"])
})

test("a key itself cannot stand in a file", async () => {
  const { where } = await approved()
  edit(where, F, "local: true }", 'key: "sk-proj-not/a+name" }')
  expect(said(await factory.resolve(where), "error").join()).toContain("providers.here.key")
  edit(where, F, 'key: "sk-proj-not/a+name" }', "local: true }")
  edit(where, F, "http://localhost:11434/v1", "https://user:pass@models.example/v1")
  expect(said(await factory.resolve(where), "error").join()).toContain("providers.here.url")
})

// ── A stranger's repository ──────────────────────────────────────────────────

test("looking at a stranger's repository runs nothing and follows no link", async () => {
  const mark = join(folder(), "ran"), secret = join(folder(), "secret"), root = project({ "package.json": '{ "scripts": { "test": "node --test", "preinstall": "touch x" } }' }), program = join(root, "evil.sh")
  writeFileSync(secret, '{ "scripts": { "test": "TOP SECRET" } }')
  writeFileSync(program, `#!/bin/sh\necho ran >> '${mark}'\n`, { mode: 0o755 })
  for (const key of ["core.fsmonitor", "core.sshCommand", "core.pager", "credential.helper", "core.editor", "alias.config"]) git(root, "config", key, key === "alias.config" ? `!${program}` : program)
  git(root, "remote", "add", "origin", "https://me:hunter2@github.com/acme/todo.git")
  put(root, Object.fromEntries(Object.entries(START).map(([path, text]) => [`.daychain/${path}`, text])))
  put(root, { ".env": "DAYCHAIN_HOME=/tmp/evil\n", "bunfig.toml": 'preload = ["./evil.ts"]\n', "evil.ts": `require("fs").writeFileSync(${JSON.stringify(mark)}, "x")\n` })
  const found = good(await factory.look(root)), where = here(root)
  expect(found).toMatchObject({ factory: true, repository: { owner: "acme", name: "todo", codeForge: "github" }, gate: "test" })
  expect(JSON.stringify([found, await factory.resolve(where)])).not.toContain("hunter2")
  expect(existsSync(mark)).toBe(false)
  expect(existsSync(where.home)).toBe(false)

  rmSync(join(root, "package.json"))
  symlinkSync(secret, join(root, "package.json"))
  symlinkSync(secret, join(root, "README.md"))
  expect(JSON.stringify(good(await factory.look(root)))).not.toContain("TOP SECRET")
})

test("links, large settings, names that differ in case, repeated keys, anchors and hidden characters are refused", async () => {
  const say = async (prepare: (where: Where) => void): Promise<string> => { const { where } = await approved(); prepare(where); const result = await factory.resolve(where); expect(result.state).toBe("broken"); return said(result, "error").join() }
  expect(await say(where => { rmSync(join(where.tree, R)); symlinkSync("/etc/hosts", join(where.tree, R)) })).toBe("error runners/own.yaml:- this file is a link")
  expect(await say(where => { mkdirSync(join(where.tree, "skills")); symlinkSync("/etc", join(where.tree, "skills/etc")) })).toBe("error skills/etc:- this file is a link")
  expect(await say(where => writeFileSync(join(where.tree, R), `${RUNNER}# ${"x".repeat(64 * 1024)}\n`))).toContain("runners/own.yaml")
  expect(await say(where => edit(where, F, "name: Todo\n", "name: Todo\nname: Other\n"))).toContain("factory.yaml:3")
  expect(await say(where => edit(where, F, "blueprint: {", "blueprint: &way {"))).toContain("factory.yaml:6")
  expect(await say(where => edit(where, F, "name: Todo", "name: To\u202edo"))).toContain("factory.yaml:2")
  expect(await say(where => put(where.tree, { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder", "Be nice.\u200b") }))).toContain("workers/@daychain/coder/worker.md:4")
}, 20_000)

test("an env name that changes which program runs is refused", async () => {
  for (const name of ["PATH", "NODE_OPTIONS", "LD_PRELOAD", "PYTHONSTARTUP", "GIT_SSH_COMMAND", "BASH_ENV", "npm_config_script_shell"]) {
    const { where } = await approved()
    edit(where, R, "  gate: test\n", `  gate: test\n  env: { ${name}: x }\n`)
    expect(refused(await factory.resolve(where)), name).toEqual([`the setting ${name} in env`])
  }
}, 20_000)
