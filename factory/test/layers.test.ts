// How the layers of a factory are put together, and where every value comes from.

import { expect, test } from "bun:test"
import type { ResolvedFactory, Setting as Shown } from "../src/contract"
import { INSIDE, draft, FACTORY, judged, machineOf, said, SEPARATE, shared, smallest, type Texts } from "./help"

type Setting = Omit<Shown, "waits">
const change = (...pairs: [string, string][]): string => pairs.reduce((text, [find, replace]) => { if (!text.includes(find)) throw new Error(find); return text.replace(find, replace) }, FACTORY)
const setting = (result: { settings: Setting[] }, key: string): Setting => { const found = result.settings.find(item => item.key === key); if (!found) throw new Error(`${key} is not there: ${result.settings.map(item => item.key).join(" ")}`); return found }
const from = ({ value, origin, under }: Setting) => ({ value, layer: origin.layer, alias: origin.alias, at: origin.file && `${origin.file}:${origin.line}`, under: under.map(item => item.value) })
const roles = (factory: ResolvedFactory | null, role: "coder" | "reviewer" | "signer" | "planner") => factory!.projects[0]!.profile.roles[role]
const problems = (result: Parameters<typeof said>[0]): string[] => said(result, "error", "refused")

const HOUSE = `description: House rules
networkPolicy: { allowedHosts: [pypi.org] }
workerDefaults: { model: here/house-model, runner: daychain/node }
x-daychain:
  budgets: { dayUsd: 10, taskUsd: 1 }
  paths: { sensitive: ["**/checkout/**"], off: ["**/*.md"] }
  providers:
    here: { speaks: openai, url: "http://localhost:1/v1", local: true }
    there: { speaks: anthropic, url: "https://there.example", key: THERE }
`

test("a step whose worker is not there is named, whichever step it is", () => {
  for (const step of ["review", "sign", "build", "test"]) expect(said(draft(smallest({ "factory.yaml": FACTORY.replace("{ extends: daychain/way }", `{ extends: daychain/way, staffing: { ${step}: nobody } }`) })), "error").join()).toContain("nobody")
})

test("a later layer wins, numbers one by one, everything else as a whole", () => {
  const acme = shared("acme", { "settings/house.yaml": HOUSE, "settings/base.yaml": "x-daychain: { limits: { slots: 5, diffLines: 300 } }\n", "settings/strict.yaml": "extends: base\nx-daychain: { limits: { diffLines: 100 } }\n" })
  const texts = smallest({
    "imports/acme.yaml": 'source: acme/shared@v1\nsettings: { include: ["*"] }\n',
    "factory.yaml": change(["extends: daychain/standard", "extends: [daychain/standard, acme/house, acme/strict]"], ["  judges: same-model\n", '  judges: same-model\n  models: { here/qwen3-coder: { contextTokens: 32000 } }\n  budgets: { taskUsd: 3 }\n  paths: { sensitive: ["api/**"] }\n']),
  }, [acme.entry])
  const result = draft(texts, machineOf({ sources: [acme] }))
  expect(problems(result)).toEqual([])

  expect(from(setting(result, "budgets.dayUsd"))).toEqual({ value: 10, layer: "import", alias: "acme", at: "settings/house.yaml:5", under: [20, 20] })
  expect(from(setting(result, "budgets.taskUsd"))).toEqual({ value: 3, layer: "factory", alias: null, at: "factory.yaml:14", under: [1, 2, 2] })
  expect(from(setting(result, "budgets.attemptTurns"))).toEqual({ value: 80, layer: "import", alias: "daychain", at: "settings/standard.yaml:17", under: [80] })
  expect(from(setting(result, "limits.slots"))).toMatchObject({ value: 5, at: "settings/base.yaml:1" })
  expect(from(setting(result, "limits.diffLines"))).toMatchObject({ value: 100, at: "settings/strict.yaml:2", under: [300, 800, 800] })
  // Lists of paths join, and "off" takes one out of whichever list it is in.
  expect(setting(result, "paths.sensitive").value).toEqual(["**/{auth,login,payment,payments,billing,migrations}/**", "**/checkout/**", "api/**"])
  expect(setting(result, "paths.untested").value).toEqual([])
  // Providers go by name, each as a whole. The network is one value.
  expect(result.factory!.providers).toMatchObject({ here: { url: "http://localhost:11434/v1", origin: { layer: "factory" } }, there: { url: "https://there.example", origin: { alias: "acme" } } })
  expect(result.factory!.projects[0]!.profile.recipe.allowHosts).toEqual(["registry.npmjs.org"])
  expect(roles(result.factory, "coder")).toEqual([{ harness: "pi", model: "qwen3-coder", effort: "", provider: "here" }])
  // The engine gets all of it, and only the providers that somebody works with.
  expect(result.factory!.projects[0]!.profile).toMatchObject({ judges: "same-model", budgets: { dayMinutes: 480 }, models: { "here/qwen3-coder": { contextTokens: 32000 } } })
  expect(Object.keys(result.factory!.projects[0]!.profile.providers)).toEqual(["here"])
})

test("what nobody says is what the box says, also without importing it", () => {
  const own: Texts = {
    "factory.yaml": 'schemaVersion: "0.2.0"\nname: Todo\nrepositories: [{ owner: acme, name: todo }]\nworkerDefaults: { model: here/m, runner: mine }\nblueprint:\n  worker: boss\n  start: { to: a }\n  stages:\n    a: { worker: boss, prompt: Work., to: end }\nx-daychain:\n  providers: { here: { speaks: openai, url: "http://localhost:1/v1", local: true } }\n',
    "workers/boss/worker.md": "---\nworkerRole: foreman\n---\nLead.\n", "runners/mine.yaml": "platform: { os: linux, linux: { dockerImage: \"node:26\" } }\nx-daychain: { checks: { test: [npm, test] } }\n",
  }
  const result = draft(own)
  expect(problems(result)).toEqual(["refused factory.yaml:5 steps of its own: a"])
  expect(from(setting(result, "budgets.dayUsd"))).toEqual({ value: 20, layer: "daychain", alias: null, at: null, under: [] })
  expect(from(setting(result, "autonomy.intake"))).toMatchObject({ value: "ask", layer: "daychain" })
  expect(result.factory!.sources).toEqual([])
})

test("a worker takes its own model before the common one, and a stronger one after it", () => {
  const result = draft(smallest({
    "factory.yaml": change(["  model: here/qwen3-coder", "  harness: { type: claude-code, model: small, reasoningLevel: low }"]),
    "workers/@daychain/coder/worker.md": "---\nextends: daychain/coder\nharness: { reasoningLevel: high }\nx-daychain: { ladder: [here/big, { type: codex, model: huge, reasoningLevel: xhigh }] }\n---\nUse tabs.\n",
    ...judged("here/judge"),
  }))
  expect(problems(result)).toEqual([])
  expect(roles(result.factory, "coder")).toEqual([{ harness: "claude", model: "small", effort: "high" }, { harness: "pi", model: "big", effort: "", provider: "here" }, { harness: "codex", model: "huge", effort: "xhigh" }])
  expect(roles(result.factory, "planner")).toEqual([{ harness: "claude", model: "small", effort: "low" }])
  expect(roles(result.factory, "reviewer")).toEqual([{ harness: "pi", model: "judge", effort: "", provider: "here" }])
  expect(from(setting(result, "workers/@daychain/reviewer/model"))).toMatchObject({ value: "here/judge", at: "workers/@daychain/reviewer/worker.md:3" })
  // The text of the box, with the project's own words at its end.
  const coder = result.factory!.workers.find(worker => worker.name === "@daychain/coder")!
  expect(coder.instructions).toStartWith("You write the code for one task.")
  expect(coder.instructions).toEndWith("\n\nUse tabs.")
  expect(coder.origins.map(origin => [origin.layer, origin.file])).toEqual([["import", "workers/coder/worker.md"], ["factory", "workers/@daychain/coder/worker.md"]])
})

test("a runner builds on another, and a project can have its own", () => {
  const texts = smallest({
    "factory.yaml": change(["  - { owner: acme, name: todo }", "  - { owner: acme, name: todo }\n  - { owner: acme, name: api, deferred: true, x-daychain: { runner: api, branch: work, paths: { locked: [LICENSE] } } }"]),
    "runners/api.yaml": "extends: daychain/python\ninstanceShape: { vcpus: 2, memoryGb: 4 }\nx-daychain:\n  checks: { test: [python, -m, unittest], types: [mypy] }\n  limits: { minutes: 10 }\n",
  })
  const result = draft(texts, machineOf({ places: { version: 1, repositories: { "acme/todo": "/p/todo" } } }), SEPARATE), [todo, api] = result.factory!.projects
  expect(problems(result)).toEqual([])
  expect(said(result, "warning")).toEqual(["warning factory.yaml:5 nobody has said where acme/api is on this machine"])
  expect([todo!.path, todo!.runner, todo!.profile.branch, todo!.profile.name]).toEqual(["/p/todo", "daychain/node", "agents", "todo"])
  expect([api!.path, api!.runner, api!.profile.branch, api!.deferred]).toEqual([null, "api", "work", true])
  expect(api!.profile.recipe).toMatchObject({ image: "python:3.12-slim", limits: { cpus: 2, memoryMb: 4096, minutes: 10 }, checks: { test: ["python", "-m", "unittest"], types: ["mypy"] } })
  expect(api!.profile.gate).toBe("test")
  expect(api!.profile.paths.locked).toContain("LICENSE")
  expect(todo!.profile.paths.locked).not.toContain("LICENSE")
  // Two engines, one limit.
  expect([todo!.profile.budgets.dayUsd, api!.profile.budgets.dayUsd]).toEqual([10, 10])
})

test("skills: a worker's own wins over the factory's, and that one over a shared one", () => {
  const skill = (name: string, text: string, roles = ""): string => `---\nname: ${name}\ndescription: ${text}\n${roles}---\n${text}\n`
  const result = draft(smallest({
    "skills/handing-over/SKILL.md": skill("handing-over", "Ours"), "skills/style/SKILL.md": skill("style", "For all"), "skills/style/words.txt": "one\n",
    "workers/@daychain/coder/worker.md": "---\nextends: daychain/coder\n---\n", "workers/@daychain/coder/skills/style/SKILL.md": skill("style", "For the coder"),
    "skills/secret/SKILL.md": skill("secret", "Only signer", 'metadata: { roles: "signer" }\n'),
  })), texts = (role: "coder" | "planner" | "signer" | "user_tester") => Object.fromEntries(result.factory!.crew[role].skills.map(item => [item.name, item.body]))
  expect(problems(result)).toEqual([])
  expect(texts("coder")).toMatchObject({ "handing-over": "Ours", style: "For the coder" })
  expect(texts("planner")).toMatchObject({ "handing-over": "Ours", style: "For all" })
  expect([Object.hasOwn(texts("planner"), "secret"), Object.hasOwn(texts("signer"), "secret")]).toEqual([false, true])
  // Whoever tries the product knows it from outside only.
  expect(Object.keys(texts("user_tester"))).toEqual(["reporting-a-finding", "trying-it-like-a-customer"])
  expect(result.factory!.crew.planner.skills.find(item => item.name === "style")!.files).toEqual([{ path: "words.txt", text: "one\n" }])
})

// ── Any model ────────────────────────────────────────────────────────────────

test("one model alone is enough, and it needs a yes and no error", () => {
  const silent = draft(smallest({ "factory.yaml": change(["  judges: same-model\n", ""]) }))
  expect(problems(silent)).toEqual([])
  expect(silent.factory!.judges).toBe("same-model")
  expect(silent.guarded.find(item => item.key === "judges")).toMatchObject({ value: "same-model", floor: "other-model" })
  // When a person has written the opposite, it is not decided for them.
  const strict = draft(smallest({ "factory.yaml": change(["judges: same-model", "judges: other-model"]) }))
  expect(problems(strict)).toEqual(['refused factory.yaml:8 the worker "@daychain/reviewer": qwen3-coder would have to judge its own work, and here a model may not do that'])
})

test("two providers at once, and another model for each worker", () => {
  const names = ["foreman", "explorer", "planner", "tester", "coder", "senior", "reviewer", "signer", "rescuer", "user_tester"]
  const result = draft(smallest({
    "factory.yaml": change(["  judges: same-model\n", ""], ["local: true }", 'local: true }\n    away: { speaks: anthropic, url: "https://away.example", key: AWAY }']),
    ...Object.fromEntries(names.map((name, index) => [`workers/@daychain/${name}/worker.md`, `---\nextends: daychain/${name}\nmodel: ${index % 2 ? "here" : "away"}/model-${index}\n---\n`])),
  }))
  expect(problems(result)).toEqual([])
  expect(result.factory!.judges).toBe("other-model")
  expect(new Set(result.factory!.workers.flatMap(worker => worker.picks.map(pick => `${pick.provider}/${pick.model}`))).size).toBe(10)
  expect(said(result, "shown")).toEqual([])
})

test("a model nobody has heard of has an unknown price, and works", () => {
  const url = "https://models.example/v1", texts = (extra = ""): Texts => smallest({ "factory.yaml": change(["here/qwen3-coder", "gate/brand-new:99b"], ['here: { speaks: openai, url: "http://localhost:11434/v1", local: true }', `gate: { speaks: openai, url: "${url}", key: GATE }${extra}`]) })
  const result = draft(texts())
  expect(problems(result)).toEqual([])
  expect(said(result, "warning")).toEqual(["warning factory.yaml:14 the price of gate/brand-new:99b is unknown"])
  expect(roles(result.factory, "coder")[0]!.model).toBe("brand-new:99b")
  expect(said(draft(texts("\n  models: { gate/brand-new:99b: { price: { fresh: 1, cached: 0.1, output: 2 } } }")), "warning")).toEqual([])
})

test("a name alone is looked up on this machine, and otherwise asked for", () => {
  const texts = smallest({ "factory.yaml": change(["here/qwen3-coder", "fast"]) }), unknown = draft(texts)
  expect(problems(unknown)).toEqual(['refused factory.yaml:8 where the model "fast" comes from'])
  const models = { version: 1 as const, providers: { mine: { speaks: "openai" as const, url: "http://localhost:9/v1", local: true } }, names: { fast: { harness: "pi", provider: "mine", model: "tiny", effort: "" } } }
  const known = draft(texts, machineOf({ models }))
  expect(problems(known)).toEqual([])
  expect(known.factory!.workers[0]!.picks).toEqual([{ harness: "pi", model: "tiny", effort: "", provider: "mine" }])
  expect(known.factory!.providers["mine"]!.origin).toMatchObject({ layer: "machine", file: "models.yaml" })
})

test("a program or a provider that is not there is refused by name", () => {
  const cases = { "harness: { type: cursor, model: x }": /the program "cursor"/, "harness: { type: pi, model: x, x-daychain: { provider: gone } }": /the provider "gone"/, "model: router:cheap": /router:cheap/, "harness: { type: pi, model: x, auth: { source: secret, secretName: KEY } }": /harness.auth/ }
  for (const [line, what] of Object.entries(cases)) expect(problems(draft(smallest({ "factory.yaml": change(["model: here/qwen3-coder", line]) }))).join(), line).toMatch(what)
})

// ── Steps and people ─────────────────────────────────────────────────────────

test("a gate more or less changes what a person decides", () => {
  const with_ = (more: string) => draft(smallest({ "factory.yaml": change(["{ extends: daychain/way }", `{ extends: daychain/way, gateOverrides: ${more} }`]) })), autonomy = (more: string) => with_(more).factory!.projects[0]!.profile.autonomy
  expect(autonomy("{}")).toMatchObject({ plan: "ask", merge: "auto", publish: "ask" })
  expect(autonomy("{ agree: { your_yes: null } }")).toMatchObject({ plan: "auto", merge: "auto" })
  expect(autonomy('{ land: { look: { prompt: "Show it.", outputs: "yes or no" } } }')).toMatchObject({ plan: "ask", merge: "ask" })
  const conditional = with_('{ land: { look: { when: "It is blue.", prompt: "Show it.", outputs: "yes or no" } } }')
  expect(conditional.factory!.projects[0]!.profile.autonomy.merge).toBe("ask")
  expect(said(conditional, "warning")).toEqual(['warning factory.yaml:6 the gate "look" asks every time'])
  expect(problems(with_('{ build: { look: { prompt: "Show it.", outputs: "yes or no" } } }'))).toEqual(['refused factory.yaml:6 the gate "look" on "build"'])
  expect(said(with_("{ report: { go_live: null } }"), "shown")).toContain('shown factory.yaml:6 "report" without the gate "go_live"')
})

test("somebody else can do a step", () => {
  const result = draft(smallest({ "factory.yaml": change(["{ extends: daychain/way }", "{ extends: daychain/way, staffing: { build: painter } }"]), "workers/painter/worker.md": "---\ndescription: Paints.\nmodel: here/paint\nx-daychain: { names: [Pablo] }\n---\nPaint {{it}}.\n" }))
  expect(problems(result)).toEqual([])
  expect(result.factory!.crew.coder).toMatchObject({ worker: "painter", instructions: "Paint {{it}}." })
  expect(roles(result.factory, "coder")[0]!.model).toBe("paint")
  expect(result.factory!.blueprint.stages.find(stage => stage.step === "build")!.worker).toBe("painter")
  const twice = draft(smallest({ "factory.yaml": change(["{ extends: daychain/way }", "{ extends: daychain/way, staffing: { build: painter } }"]), "workers/painter/worker.md": "---\ndescription: Paints.\nx-daychain: { names: [Greta] }\n---\nPaint.\n" }))
  expect(problems(twice).join()).toContain('the name "Greta"')
})

test("own workers without a blueprint are not left out in silence", () => {
  const result = draft(smallest({ "factory.yaml": change(["blueprint: { extends: daychain/way }\n", ""]), "workers/painter/worker.md": "---\ndescription: Paints.\n---\nPaint.\n" }))
  expect(problems(result)).toEqual(["refused workers/painter/worker.md:- workers without a place in the work: painter"])
  expect(result.problems.find(problem => problem.level === "refused")!.fix).toContain("staffing: { build: painter }")
  expect(problems(draft(smallest({ "factory.yaml": change(["blueprint: { extends: daychain/way }\n", ""]) })))).toEqual([])
})

test("the same files always give the same factory", () => {
  const texts = smallest(judged("here/judge")), turned = Object.fromEntries(Object.entries(texts).reverse())
  expect(draft(turned).factory!.digest).toBe(draft(texts).factory!.digest)
  expect(draft(texts, machineOf(), { ...INSIDE, root: "/elsewhere" }).factory!.digest).not.toBe(draft(texts).factory!.digest)
})
