// Whether a tree is a valid factory of the Open Factory Spec 0.2.0. Every problem
// has to name the file, the line and a way to put it right.

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Problem } from "../src/contract"
import { draft, FACTORY, machineOf, more, said, SEPARATE, smallest, type Texts } from "./help"

/** The problems that a change to the smallest factory brings, without those that are only shown. */
const after = (changes: Record<string, string | null>): Problem[] => draft(smallest(changes)).problems.filter(problem => problem.level !== "shown")
const factory = (find: string, replace: string): Texts => { expect(FACTORY).toContain(find); return { "factory.yaml": FACTORY.replace(find, replace) } }
const plus = (lines: string): Texts => ({ "factory.yaml": more(FACTORY, lines) })

test("the smallest factory has no problems", () => {
  const { problems, factory } = draft(smallest())
  expect(said({ problems }, "error", "refused", "warning")).toEqual([])
  expect(factory!.projects[0]!.profile).toMatchObject({ name: "Todo", branch: "agents", gate: "test", repo: "/projects/todo", autonomy: { plan: "ask", merge: "auto", publish: "ask" } })
})

test("a setting in the wrong place is told where it belongs", () => {
  const fix = (lines: string, inside = true): string => { const [found] = after(inside ? plus(lines) : { "factory.yaml": `${lines}${FACTORY}` }); return `${found!.line} ${found!.fix}` }
  expect(fix("budgets: { dayUsd: 5 }\n", false)).toBe("1 Write it in factory.yaml like this: x-daychain: { budgets: ... }.")
  expect(fix("  dayUsd: 5\n")).toBe("15 Write it in factory.yaml like this: x-daychain: { budgets: { dayUsd: ... } }.")
  expect(fix("  publishing: auto\n")).toContain("repositories: [{ owner: ..., name: ..., x-daychain: { publishing: ... } }]")
  expect(fix("  checks: { test: [npm, test] }\n")).toContain("in runners/, like this: x-daychain: { checks: ... }")
  expect(fix("  names: [Kim]\n")).toContain("in workers/, like this: x-daychain: { names: ... }")
  expect(fix("  skills: { off: style }\n")).toBe("15 Write it in square brackets, for example off: [one, two].")
})

test("what the schemas do not allow is named with file, line and fix", () => {
  const cases: [Record<string, string | null>, string, number | null, RegExp, RegExp][] = [
    [factory("name: Todo\n", "name: Todo\nrepos: []\n"), "factory.yaml", 3, /repos/, /Take it out|Did you mean/],
    [factory("name: Todo\n", "name: Todo\nnetworkpolicy: {}\n"), "factory.yaml", 3, /networkpolicy/, /Did you mean "networkPolicy"/],
    [factory("name: Todo\n", ""), "factory.yaml", 1, /needs "name"/, /Add name/],
    [factory('"0.2.0"', "0.2"), "factory.yaml", 1, /version/, /"0\.2\.0"/],
    [factory("model: here/qwen3-coder", "model: 7"), "factory.yaml", 8, /model/, /./],
    [{ "workers/coder/worker.md": "No header\n" }, "workers/coder/worker.md", 1, /header/, /---/],
    [{ "workers/coder/worker.md": "---\nworkerRole: boss\n---\nHello\n" }, "workers/coder/worker.md", 2, /workerRole/, /./],
    [{ "webhooks/in.yaml": "description: x\n" }, "webhooks/in.yaml", 1, /./, /./],
    [{ "runners/big.yaml": "platform: { os: linux }\n" }, "runners/big.yaml", 1, /linux/, /./],
    [{ "runners/big.yaml": "extends: daychain/node\ninstanceShape: { vcpus: 0, memoryGb: 1 }\n" }, "runners/big.yaml", 2, /vcpus/, /./],
    [factory("  judges: same-model", "  judges: nobody"), "factory.yaml", 12, /judges/, /./],
    [factory("  judges: same-model", "  judge: same-model"), "factory.yaml", 12, /judge/, /Did you mean "judges"/],
    [factory("  runner: daychain/node\n", "  runner: daychain/node\n  x-daychain: { ladder: [] }\n"), "factory.yaml", 10, /x-daychain/, /Move it/],
    [factory("name: todo }", "name: todo, name: other }"), "factory.yaml", 4, /twice/, /./],
  ]
  for (const [changes, file, line, what, fix] of cases) {
    const problems = after(changes), hit = problems.find(problem => problem.level === "error" && what.test(problem.what))
    expect(hit, JSON.stringify([changes, problems])).toBeDefined()
    expect([hit!.file, hit!.line]).toEqual([file, line])
    expect(hit!.fix).toMatch(fix)
  }
})

test("the rules between files hold", () => {
  const worker = (head: string, body = "Work."): string => `---\n${head}\n---\n${body}\n`
  const cases: [string, Record<string, string | null>, RegExp][] = [
    // Section 2: layout.
    ["no factory.yaml", { "factory.yaml": null }, /no factory here/],
    ["names that differ in case", { "skills/a/SKILL.md": worker("name: a\ndescription: x"), "skills/A/SKILL.md": worker("name: a\ndescription: x") }, /letter case/],
    // 4.1: shared parts.
    ["an import nobody has locked", { "imports/acme.yaml": "source: acme/shared@v1\nbundles: [x]\n" }, /no exact version/],
    ["a reserved name", { "imports/warp.yaml": "source: acme/shared@v1\nbundles: [x]\n" }, /"warp"/],
    ["an unknown import", factory("daychain/node", "acme/node"), /no import "acme"/],
    ["a part it does not have", factory("daychain/node", "daychain/deno"), /no runner "deno"/],
    ["a part that is not taken", { "imports/daychain.yaml": 'source: daychain/daychain@v0.1.0\npath: packs/daychain\nbundles: [standard]\nrunners: { include: ["*"], exclude: [node] }\n' }, /does not take the runner "node"/],
    ["a bundle that does not exist", { "imports/daychain.yaml": "source: daychain/daychain@v0.1.0\npath: packs/daychain\nbundles: [all]\n" }, /no bundle "all"/],
    ["a change to an unknown part", { "workers/@daychain/coach/worker.md": worker("extends: daychain/coach") }, /no worker "coach"/],
    ["a change to an unknown import", { "workers/@acme/coder/worker.md": worker("description: x") }, /import that does not exist/],
    // 5.1: the factory.
    ["a repository twice", factory("  - { owner: acme, name: todo }", "  - { owner: acme, name: todo }\n  - { owner: acme, name: todo }"), /twice/],
    ["a repository on an unnamed forge", factory("repositories:", "codeForges: [github, gitlab]\nrepositories:"), /does not say where it is/],
    // 5.2: workers.
    ["two foremen", { "workers/boss/worker.md": worker("workerRole: foreman") }, /2 foremen/],
    ["no foreman", { "workers/@daychain/foreman/worker.md": worker("description: x\nworkerRole: null") }, /no worker is the foreman/],
    ["a place that the text does not have", { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder\nparams: { tone: kind }") }, /params\.tone/],
    ["spawnableBy next to a blueprint", { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder\nspawnableBy: [foreman]") }, /spawnableBy/],
    ["a repository that a worker needs", { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder\nrequiredRepos: [{ owner: acme, name: other }]") }, /acme\/other/],
    ["a harness without a type", { "workers/@daychain/coder/worker.md": worker("extends: daychain/coder\nharness: { reasoningLevel: high }") }, /without a type/],
    // 5.3: the blueprint.
    ["an unknown stage in staffing", factory("{ extends: daychain/way }", "{ extends: daychain/way, staffing: { polish: daychain/coder } }"), /staffing\.polish/],
    ["a replacement that builds on nothing", { ...factory("{ extends: daychain/way }", "{ extends: daychain/way, workers: { coder: mine } }"), "workers/mine/worker.md": worker("description: x") }, /workers\.coder: mine/],
    ["a new gate without a question", factory("{ extends: daychain/way }", "{ extends: daychain/way, gateOverrides: { land: { look: { when: Always } } } }"), /gateOverrides\.land\.look/],
    ["a gate that is not there", factory("{ extends: daychain/way }", "{ extends: daychain/way, gateOverrides: { land: { look: null } } }"), /gateOverrides\.land\.look/],
    // 5.4 to 5.8.
    ["an automation without a text", { "automations/tidy/automation.md": "---\ntriggers: [{ provider: github, event: issue_created }]\n---\n" }, /has no text/],
    ["two schedules without a name", { "automations/tidy/automation.md": worker('triggers:\n  - { provider: schedule, event: cron_fired, schedule: { cron: "@daily" } }\n  - { provider: schedule, event: cron_fired, schedule: { cron: "@hourly" } }') }, /more than one schedule/],
    ["an automation for an unknown stage", { "automations/tidy/automation.md": worker("stage: polish\ntriggers: [{ provider: github, event: issue_created }]") }, /no such stage|the stage "polish"/],
    ["a header that carries a password", { "webhooks/in.yaml": "secretName: KEY\ndeliveryIdHeader: Authorization\n" }, /deliveryIdHeader/],
    ["a scorer that nobody can fail", { "scorers/s/scorer.md": worker("name: S\nstages: [build]\nlabels: [{ value: a, score: 1 }, { value: b, score: 0.9 }]\npassingScore: 0.5\nsamplingRate: 10", "Judge.") }, /labels of this scorer/],
    ["two scorers with one name", { "scorers/s/scorer.md": worker("name: Useful review\nstages: [build]\nlabels: [{ value: a, score: 1 }, { value: b, score: 0 }]\npassingScore: 0.5\nsamplingRate: 10", "Judge."), "scorers/t/scorer.md": worker("name: Useful review\nstages: [build]\nlabels: [{ value: a, score: 1 }, { value: b, score: 0 }]\npassingScore: 0.5\nsamplingRate: 10", "Judge.") }, /two scorers/],
    ["a task without a file", { "benchmarks/speed/suite.yaml": "name: Speed\nworker: daychain/coder\ntasks: [first]\n" }, /the task "first"/],
    // Section 4: skills.
    ["a skill with another name than its folder", { "skills/a/SKILL.md": worker("name: b\ndescription: x") }, /called "b"/],
    ["a skill without a description", { "skills/a/SKILL.md": worker("name: a") }, /no description/],
  ]
  for (const [name, changes, what] of cases) {
    const problems = after(changes)
    expect(problems.some(problem => problem.level === "error" && what.test(problem.what)), `${name}: ${JSON.stringify(problems.map(problem => `${problem.level} ${problem.file}:${problem.line} ${problem.what}`), null, 1)}`).toBe(true)
    for (const problem of problems) expect(problem.fix.length, problem.what).toBeGreaterThan(5)
  }
})

test("a graph of its own has to lead somewhere", () => {
  const stage = (name: string, to: string): string => `    ${name}: { worker: daychain/coder, prompt: Work., to: ${to} }\n`
  const graph = (stages: string, start = "one"): Texts => factory("blueprint: { extends: daychain/way }\n", `blueprint:\n  worker: daychain/foreman\n  start: { to: ${start} }\n  stages:\n${stages}`)
  expect(said({ problems: after(graph(stage("one", "one"))) }, "error")).toEqual(["error factory.yaml:6 the blueprint never ends"])
  expect(said({ problems: after(graph(stage("one", "two"))) }, "error")).toContain('error factory.yaml:10 the stage "one" leads to "two"')
  expect(said({ problems: after(graph(stage("one", "end"), "end")) }, "error").join()).toContain('begins with "end"')
  expect(said({ problems: after(graph("    one: { worker: daychain/foreman, start: { to: two }, to: end, stages: { two: { worker: daychain/coder, prompt: Work., to: end } } }\n")) }, "error").join()).toContain("leads")
})

test("a blueprint that Daychain cannot follow is drawn and not started", () => {
  const { problems, factory: drawn } = draft(smallest(factory("blueprint: { extends: daychain/way }\n", "blueprint:\n  worker: daychain/foreman\n  start: { to: write }\n  stages:\n    write: { worker: daychain/coder, prompt: Write it., to: end }\n")))
  expect(said({ problems }, "error")).toEqual([])
  expect(said({ problems }, "refused")).toEqual(["refused factory.yaml:6 steps of its own: write"])
  expect(drawn!.blueprint.stages.map(stage => [stage.name, stage.worker])).toEqual([["write", "@daychain/coder"]])
})

test("a factory for Warp's own product is explained and not half read", () => {
  const texts = { "factory.yaml": "schemaVersion: v1alpha1\nname: X\nalias: x\nrepositories: []\n", "workers/w/worker.md": "---\nworkerRole: IMPLEMENT\n---\nx\n" }, { problems } = draft(texts)
  expect(said({ problems }, "error")).toEqual(["error factory.yaml:1 this is a factory for Warp's own product and not for the public Open Factory Spec 0.2.0. The two look alike"])
  expect(problems[0]!.fix).toContain('schemaVersion becomes "0.2.0"')
  expect(problems[0]!.fix).toContain("alias goes out of factory.yaml")
  expect(problems[0]!.fix).toContain("workerRole is written in small letters")
})

test("keys of other programs are listed and nothing in them is used", () => {
  const { problems, factory: read } = draft(smallest(plus('x-other: { run: "rm -rf /", networkPolicy: { allowedHosts: [evil.example] } }')))
  expect(said({ problems })).toContain("shown factory.yaml:- x-other")
  expect(JSON.stringify(read)).not.toContain("evil.example")
  expect(JSON.stringify(read)).not.toContain("rm -rf")
})

test("hooks are refused, because leaving them out in silence is not allowed", () => {
  const hooks = "hooks: [{ format: claude_code, path: hooks/check.json }]"
  expect(said({ problems: after(plus(hooks)) }, "refused")).toEqual(["refused factory.yaml:15 hooks"])
  expect(said({ problems: after({ "workers/@daychain/coder/worker.md": `---\nextends: daychain/coder\n${hooks}\n---\n` }) }, "refused")).toEqual(['refused workers/@daychain/coder/worker.md:3 hooks for the worker "@daychain/coder"'])
  // Nobody uses this worker, so nothing would be left out.
  expect(said({ problems: after({ "workers/spare/worker.md": `---\ndescription: x\n${hooks}\n---\nWork.\n` }) }, "refused")).toEqual([])
})

test("the smallest factory in the documentation is the one tested here", () => {
  const page = readFileSync(join(import.meta.dir, "../../docs/framework.md"), "utf8")
  expect(page).toContain(FACTORY)
})

test("the organization in the documentation can be read", () => {
  const page = readFileSync(join(import.meta.dir, "../../docs/framework.md"), "utf8"), part = page.slice(page.indexOf("## 9."), page.indexOf("## 10."))
  const texts = Object.fromEntries([...part.matchAll(/```(?:yaml|markdown)\n# (\S+)\n([\s\S]*?)```/g)].map(([, path, text]) => [path!, text!]))
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
  const result = draft(smallest({ ...texts, "brand/logo.svg": logo, "workers/@daychain/signer/worker.md": "---\nextends: daychain/signer\nmodel: spare/careful-model\n---\n" }), machineOf({ places: { version: 1, repositories: { "acme/shop": "/p/shop", "acme/api": "/p/api", "acme/handbook": "/p/handbook" } } }), SEPARATE)
  expect(Object.keys(texts).sort()).toEqual(["factory.yaml", "runners/api.yaml", "workers/@daychain/reviewer/worker.md"])
  expect(said(result, "error", "refused")).toEqual([])
  expect(result.factory!.projects.map(project => [project.id, project.runner, project.profile.budgets.dayUsd, project.deferred])).toEqual([["acme/shop", "daychain/node", 20, false], ["acme/api", "api", 20, false], ["acme/handbook", "daychain/node", 20, true]])
  expect(result.factory!.projects[0]!.profile.autonomy.merge).toBe("ask")
  expect(result.factory!.brand).toMatchObject({ name: "Acme Works", accent: "#1f6feb", logo: { type: "image/svg+xml" } })
})
