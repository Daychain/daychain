// Finding, explaining and changing settings, on a real factory on disk.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { same } from "../../../factory/src/files"
import type { Change, Step, Value, Where } from "../../contract"
import { settingOf, settings, works } from "../../settings"
import { apply, approve, choose, resolve } from "../../../factory/src/index"
import { changeSetting, changeSettings, explain, findSettings, fit, page, shows } from "../../src/settings"
import { clean, factory, fault, skill, value } from "../plugins/help"

afterEach(clean)
const ME = "person:owner" as const
const main = (where: Where): string => readFileSync(join(where.tree, "factory.yaml"), "utf8")
const step = async (where: Where, key: string, to: Value | undefined): Promise<Step> => value(await changeSetting(where, key, to, ME))
/** Does what the step says, and gives the yes that it asks for. */
async function done(where: Where, key: string, to: Value | undefined): Promise<{ asked: string[]; change: Change | null }> {
  const what = await step(where, key, to)
  if (what.by === "elsewhere") throw new Error(`${key} is elsewhere`)
  if (what.by === "choose") { value(await choose(where, { key: what.key as never, value: what.value as never, by: ME })); return { asked: [], change: null } }
  const now = value(await apply(where, what.change))
  expect(now.asks.map(ask => ask.key).sort()).toEqual(what.asks.map(ask => ask.key).sort())
  if (now.toApprove) value(await approve(where, { digest: now.toApprove, by: ME, via: "terminal" }))
  return { asked: what.asks.map(ask => ask.key), change: what.change }
}

describe("finding one", () => {
  const first = (words: string): string | undefined => findSettings(words)[0]?.key
  for (const [words, key] of [
    ["budget", "budgets.dayUsd"], ["budgte", "budgets.dayUsd"], ["how much may it spend per day", "budgets.dayUsd"], ["port", "service.port"], ["timezone", "service.zone"], ["parallel agents", "limits.slots"],
    ["which model writes the code", "workers/<worker>/model"], ["firewall", "networkPolicy"], ["docker image", "<project>/image"], ["keychain", "vault.place"], ["files nobody may change", "paths.locked"], ["dark mode", "look.theme"], ["budgets.goalUsd", "budgets.goalUsd"],
  ] as const) test(`"${words}"`, () => expect(first(words)).toBe(key))
  test("by its own title, each of them", () => {
    const wrong = settings.filter(item => works(item)).filter(item => !findSettings(item.title).slice(0, 4).includes(item)).map(item => item.title)
    expect(wrong).toEqual([])
  })
  test("nothing for nonsense and for words that say nothing", () => {
    expect(findSettings("qwxz")).toEqual([])
    expect(findSettings("how do I change the settings")).toEqual([])
    expect(findSettings("budget qwxz")).toEqual([])
  })
})

test("a value in words", () => {
  const as = (key: string, item: Value): string => shows(settingOf(key)!, item)
  expect([as("budgets.dayUsd", 7.5), as("budgets.dayMinutes", null), as("budgets.dayMinutes", 1), as("judges", "other-model"), as("limits.slots", 3)]).toEqual(["$7.50", "No limit", "1 minute", expect.stringContaining("model"), "3"])
  expect(as("acme/todo/setup", [["sh", "-c", "npm ci && npm run build"]])).toBe('"npm ci && npm run build"')
  expect(as("acme/todo/checks/test", ["npm", "test"])).toBe("npm test")
  expect(as("paths.locked", [])).not.toBe("")
  expect(as("workers/coder/model", { type: "claude-code", model: "sonnet" })).toBe("sonnet, with claude-code")
  expect(as("description", "A\u202eB")).toContain("\\u{202e}")
  expect(as("service.computersMb", 4096)).toBe("4,096 MB")
})

test("what is so already makes no version, also when nobody has said it yet", async () => {
  const { where } = await factory(), now = await resolve(where), said: string[] = []
  // Words for a worker are added to what it is told already, so the same words again are something else.
  for (const { key, value: is } of settings.filter(({ key, standard }) => !key.includes("<") && standard !== null).map(({ key }) => ({ key, value: explain(now, key)?.value ?? null }))) {
    if (is === null) continue
    const made = await changeSetting(where, key, is, ME, { files: true })
    if (made.ok && made.value.by === "files" && made.value.change.files.length) said.push(`${key}: ${made.value.change.says[0]}`)
  }
  expect(said).toEqual([])
  expect(fault(await changeSetting(where, "talk.voices", true, ME))).toBe("it is On already. There is nothing to change.")
  value(await changeSetting(where, "talk.voices", false, ME))
})

test("a language in words is answered with how it is written", async () => {
  const { where } = await factory()
  expect(fault(await changeSetting(where, "language", "Dutch", ME))).toContain("Write the short code of the language, for example nl for Dutch")
  expect((await step(where, "language", "nl")).by).toBe("files")
})

test("a check that somebody adds is not said to stop every piece of work: only the one that decides does", () => {
  expect(settingOf("acme/todo/checks/lint")!.does).toBe("The planner can choose it for a task. What every change has to pass is the check named under gate.")
  expect(settingOf("acme/todo/gate")!.says).toBe("The check that work has to pass before it goes in.")
})

test("an empty list says that what the factory builds on stays, and takes out what was added", async () => {
  const { where } = await factory(), empty = async () => { const made = await changeSetting(where, "paths.sensitive", [], ME); return made.ok ? null : made.problems[0]!.fix }
  expect(await empty()).toBe("This entry comes with what the factory builds on, and stays. Your own are added to it, and go again when you reset this setting.")
  await done(where, "paths.sensitive", ["src/pay/**"])
  const { change } = await done(where, "paths.sensitive", [])
  expect(change!.says[0]).toMatch(/"src\/pay\/\*\*" becomes /)
  expect((await resolve(where)).settings.find(({ key }) => key === "paths.sensitive")!.value).not.toContain("src/pay/**")
})

test("where a value comes from, what is below it, and what cannot be changed", async () => {
  const { where } = await factory()
  await done(where, "limits.slots", 5)
  const now = await resolve(where), line = main(where).split("\n").findIndex(text => text.includes("slots")) + 1
  expect(explain(now, "limits.slots")).toMatchObject({ value: 5, shows: "5", from: `factory.yaml line ${line}`, below: { shows: "2", from: "Daychain's own value" }, fixed: null })
  expect(explain(now, "acme/todo/checks/test")).toMatchObject({ shows: "npm test", from: "Daychain's own value" })
  expect(explain(now, "panels")!.fixed).toBe("Daychain reads and checks them. The app does not draw them yet. A change would do nothing.")
  expect(explain(now, "autonomy.publish")!.fixed).toBe("It is fixed in Daychain.")
  expect(explain(now, "skills/@daychain/failing-test-first/roles")).toMatchObject({ value: expect.arrayContaining(["coder", "tester"]), fixed: null })
  expect(explain(now, "workers/nobody/model")).toBeNull()
  expect(explain(now, "nonsense")).toBeNull()
  // What the factory's files do not have, whoever keeps it says.
  expect(explain(now, "service.port")!.from).toBe("The settings of the service says it, and was not asked")
  expect(explain(now, "service.port", { "service.port": { value: 4200, from: "config.json" } })).toMatchObject({ value: 4200, from: "config.json" })

  value(await choose(where, { key: "budgets.dayUsd", value: 3, by: ME }))
  expect(explain(await resolve(where), "budgets.dayUsd")).toMatchObject({ shows: "$3", from: "Chosen in the app by owner", below: { shows: "$20" } })
  writeFileSync(join(where.home, "policy.yaml"), "version: 1\nrequired: null\nceilings: { slots: 1 }\n")
  expect(explain(await resolve(where), "limits.slots")).toMatchObject({ value: 1, fixed: "This machine does not allow more.", below: { shows: "5" } })
})

test("a page has what works, and everything on request", async () => {
  const now = await resolve((await factory()).where), team = page(now, "team"), all = page(now, "team", true)
  expect(team.map(item => item.key)).toContain("workers/@daychain/coder/instructions")
  expect(team.every(item => works(item.setting))).toBe(true)
  expect(all.map(item => item.key)).toContain("workers/@daychain/coder/names")
  expect(page(now, "project").map(item => item.key)).toContain("acme/todo/limits.memoryMb")
  expect(page(now, "tools").map(item => item.key)).toEqual(["mcpServers"])
  expect(page(now, "tools", true).map(item => item.key)).toContain("workerDefaults.mcpServers")
})

describe("changing one", () => {
  test("in the files, with the lines of people left alone, and back again", async () => {
    const { where } = await factory(), before = main(where)
    const what = await step(where, "limits.fixRounds", 5)
    expect(what).toMatchObject({ by: "files", asks: [], change: { files: [{ path: ".daychain/factory.yaml" }], says: ["Rounds of repairs: 3 becomes 5.", expect.any(String), "It counts from the next task on."] } })
    expect(main(where)).toBe(before)
    await done(where, "limits.fixRounds", 5)
    expect((await resolve(where)).inForce!.projects[0]!.profile.limits.fixRounds).toBe(5)
    await done(where, "limits.fixRounds", undefined)
    expect(main(where)).toBe(before)
    expect(fault(await changeSetting(where, "limits.fixRounds", undefined, ME))).toContain("this factory says nothing about it")
  })
  test("what one click does is a choice, and no file", async () => {
    const { where } = await factory()
    expect(await step(where, "budgets.dayUsd", 7)).toEqual({ by: "choose", key: "budgets.dayUsd", value: 7 })
    await done(where, "budgets.dayUsd", 7)
    expect(await step(where, "budgets.dayUsd", undefined)).toEqual({ by: "choose", key: "budgets.dayUsd", value: null })
    expect(fault(await changeSetting(where, "autonomy.change", undefined, ME))).toContain("nothing to take back")
  })
  test("several at once are one change with one yes, and a choice can be written into the files", async () => {
    const { where } = await factory(), before = main(where)
    const both = value(await changeSettings(where, [["limits.slots", 3], ["budgets.goalUsd", 4]], ME))
    expect([both.change.files.length, both.asks, both.change.says.filter(line => / becomes /.test(line)).length]).toEqual([1, [], 2])
    expect(main(where)).toBe(before)
    value(await apply(where, both.change))
    const { settings: now } = await resolve(where), of = (key: string): Value | undefined => now.find(item => item.key === key)?.value
    expect([of("limits.slots"), of("budgets.goalUsd")]).toEqual([3, 4])
    // One wrong value, and nothing of it is a change. What is chosen for a computer alone does not go with the files.
    expect((await changeSettings(where, [["limits.slots", 2], ["limits.nothing", 1]], ME)).ok).toBe(false)
    expect((await changeSettings(where, [["limits.slots", 2]], "agent:coder:1" as never)).ok).toBe(false)
    expect((await step(where, "budgets.dayUsd", 40)).by).toBe("choose")
    const written = value(await changeSetting(where, "budgets.dayUsd", 40, ME, { files: true }))
    expect(written.by === "files" && written.asks.map(({ key }) => key)).toEqual(["budgets.dayUsd"])
  })
  test("what others keep is handed to them, checked", async () => {
    const { where } = await factory()
    expect(await step(where, "service.port", 4200)).toEqual({ by: "elsewhere", at: { in: "service", at: "port" }, value: 4200 })
    expect(fault(await changeSetting(where, "service.port", 0, ME))).toContain("Give a number from 1 to 65535")
    expect(fault(await changeSetting(where, "service.localSignIn", "yes", ME))).toContain("true or false")
  })
  test("less careful waits for a yes, more careful does not", async () => {
    const { where } = await factory()
    expect((await done(where, "networkPolicy", ["registry.npmjs.org"])).asked).toEqual(["computer.hosts"])
    expect((await resolve(where)).inForce!.projects[0]!.profile.recipe.allowHosts).toEqual(["registry.npmjs.org"])
    expect((await done(where, "networkPolicy", [])).asked).toEqual([])
    expect((await done(where, "paths.locked", ["infra/**"])).asked).toEqual([])
    // The owner once agreed to a factory without this list, so taking it back is nothing new to agree to.
    expect((await done(where, "paths.locked", undefined)).asked).toEqual([])
    expect((await done(where, "limits.diffLines", 2_000)).asked).toEqual(["limits.diffLines"])
  })
  test("what is wrong, unknown, not there yet or without effect is refused with a way out", async () => {
    const { where } = await factory(), said = async (key: string, to: Value | undefined): Promise<string> => fault(await changeSetting(where, key, to, ME))
    expect(await said("limits.slots", 0)).toContain("Give a number from 1 to 64")
    expect(await said("limits.slots", "many")).toContain("does not fit")
    expect(await said("limits.slots", 2)).toContain("it is 2 already")
    expect(await said("budget.daily", 3)).toContain("Did you mean budgets.dayUsd")
    expect(await said("brand", { accent: "#000000" })).toContain("A change would do nothing")
    expect(await said("machine.keep", 30)).toContain("does not work yet")
    expect(await said("acme/todo/publishing", "auto")).toContain("A change would do nothing")
    expect(await said("workers/nobody/model", "here/x")).toContain("there is no workers/nobody/model")
    expect(await said("workers/@daychain/coder/model", "unheard")).toContain("unheard")
    expect(await said("<project>/branch", "x")).not.toContain("it went well")
    expect(await said("description", "one\ntwo")).toContain("one line")
    expect(fault(await changeSetting(where, "limits.slots", 3, "agent:coder"))).toContain("only a person")
    writeFileSync(join(where.home, "policy.yaml"), "version: 1\nrequired: null\nceilings: { slots: 2 }\n")
    expect(await said("limits.slots", 9)).toContain("this machine does not allow more than 2")
  })
  test("a note between the parts is not lost, and the line is said", async () => {
    const { where } = await factory(), path = join(where.tree, "factory.yaml")
    writeFileSync(path, main(where).replace("  judges: same-model\n", "  judges: same-model\n  budgets: {\n    goalUsd: 4, # agreed in May\n    taskUsd: 1 }\n"))
    const result = await changeSetting(where, "budgets.taskUsd", 2, ME)
    expect(result).toMatchObject({ ok: false, problems: [{ file: "factory.yaml", line: expect.any(Number), what: expect.stringContaining("note") }] })
  })
  test("a skill of this factory, its line and who gets it", async () => {
    const { where, say } = await factory({ "skills/prices/SKILL.md": skill("prices") })
    expect((await say()).state).toBe("ready")
    await done(where, "skills/prices", "How prices are written.")
    // One that names nobody goes to those who make things, so fewer of them is no question.
    expect((await done(where, "skills/prices/roles", ["coder"])).asked).toEqual([])
    const { inForce } = await resolve(where)
    expect(inForce!.crew.coder.skills.find(item => item.name === "prices")!.description).toBe("How prices are written.")
    expect(inForce!.crew.planner.skills.some(item => item.name === "prices")).toBe(false)
    expect((await done(where, "skills/prices/roles", ["coder", "reviewer"])).asked).toEqual(["judging"])
    expect(fault(await changeSetting(where, "skills/prices/roles", ["cook"], ME))).toContain("there is no cook")
    // One of a shared part is given to others in the main file, without a copy of it.
    const shared = "skills/@daychain/handing-over/roles", before = explain(await resolve(where), shared)!.value
    expect((await done(where, shared, ["coder"])).asked).toEqual(["judging"])
    expect(explain(await resolve(where), shared)).toMatchObject({ value: ["coder"], from: expect.stringMatching(/^factory\.yaml line \d+$/) })
    expect(fault(await changeSetting(where, shared, [], ME))).toContain("switch it off: skills/@daychain/handing-over/on")
    expect((await done(where, shared, undefined)).asked).toEqual(["judging"])
    expect([explain(await resolve(where), shared)!.value, main(where).includes("skills:")]).toEqual([before, false])
    // Switched off it is offered to nobody and stays in the files. A judge is told less then.
    expect((await done(where, "skills/prices/on", false)).asked).toEqual(["judging"])
    expect((await resolve(where)).inForce!.crew.coder.skills.some(item => item.name === "prices")).toBe(false)
    expect(explain(await resolve(where), "skills/prices/on")).toMatchObject({ shows: "Off", below: null })
    expect((await done(where, "skills/@daychain/handing-over/on", false)).asked).toEqual(["judging"])
    expect((await resolve(where)).inForce!.skills.off).toEqual(["@daychain/handing-over", "prices"])
    expect((await done(where, "skills/prices/on", true)).asked).toEqual(["judging"])
    expect((await done(where, "skills/@daychain/handing-over/on", undefined)).asked).toEqual(["judging"])
    expect((await resolve(where)).inForce!.skills.off).toEqual([])
    expect(main(where)).not.toContain("skills:")
    expect(fault(await changeSetting(where, "skills/@daychain/handing-over", "x", ME))).toContain("shared part")
  })
})

test("a value that somebody types is fitted, not guessed", () => {
  expect(fit(settingOf("acme/shop/checks/test")!, "npm test")).toEqual({ value: ["npm", "test"] })
  expect(fit(settingOf("budgets.dayMinutes")!, null)).toEqual({ value: null })
  expect(fit(settingOf("limits.slots")!, null)).toMatchObject({ fix: expect.stringContaining("reset") })
  expect(fit(settingOf("judges")!, "nobody")).toMatchObject({ fix: expect.stringContaining("other-model") })
})

/** For each setting that a person can change in the files: another value that it can hold. */
const OTHER: Record<string, Value> = {
  "budgets.dayMinutes": 60, "budgets.goalUsd": 4, "budgets.taskUsd": 1, "budgets.attemptMinutes": 12, "budgets.attemptTurns": 40, "limits.slots": 3, "limits.attemptsPerModel": 2, "limits.fixRounds": 1, "limits.rescueRounds": 1,
  "workers/@daychain/coder/model": "here/other", "workers/@daychain/coder/ladder": ["here/bigger"], judges: "other-model", "providers.here": { speaks: "openai", url: "http://localhost:11500/v1", local: true }, "models.here/qwen3-coder": { contextTokens: 32000 },
  "routing.threshold": 0.6, "routing.minSamples": 10, "routing.explore": 0.2, name: "Shop", description: "Sells things.", manner: "Short.", language: "de", "talk.between": false, "talk.names": "roles", "talk.voices": false, "talk.model": "here/small", "talk.usdPerDay": 3, "talk.usdForQuin": 4,
  "workers/@daychain/coder/names": ["Kim"], "workers/@daychain/coder/voices": { others: { is: "You are quick and practical." } }, "workers/@daychain/coder/instructions": "Prices are shown with tax.", "workerDefaults.model": "here/other", "workerDefaults.runner": "daychain/python",
  "blueprint/build/worker": "daychain/senior", "skills/prices": "How prices are written.", "skills/prices/roles": ["coder"], "skills/prices/on": false, "limits.scopeGrowth": 0.3, "limits.diffLines": 300, branch: "work", "paths.locked": ["infra/**"], "paths.sensitive": ["pay/**"], "paths.promises": ["legal/**"], "paths.untested": ["docs/**"], "paths.shared": ["lock.json"],
  "acme/todo/branch": "todo", "acme/todo/paths.locked": ["keys/**"], "acme/todo/runner": "daychain/python", "acme/todo/image": "node:26-slim", "acme/todo/setup": ["npm ci", "npm run build"], "acme/todo/services": [{ name: "db", command: ["postgres"], port: 5432 }], "acme/todo/checks/test": "npm run test:all", "acme/todo/gate": "lint", "acme/todo/env": { CI: "1" }, "acme/todo/workdir": "/app",
  "acme/todo/limits.cpus": 2, "acme/todo/limits.memoryMb": 2048, "acme/todo/limits.diskMb": 2048, "acme/todo/limits.minutes": 10, "acme/todo/limits.pids": 512, networkPolicy: ["registry.npmjs.org"], secrets: ["SHOP_TEST_KEY"], "acme/todo/hosts": ["api.example.com"], "acme/todo/secrets": ["SHOP_TEST_KEY"], repositories: [{ owner: "acme", name: "shop" }],
}

test("no setting that says it works does nothing: each one is changed, reaches what the engine gets, and goes back", async () => {
  const judge = (name: string): Record<string, string> => ({ [`workers/@daychain/${name}/worker.md`]: `---\nextends: daychain/${name}\nmodel: here/judge\n---\n` })
  const MORE = { ...judge("reviewer"), ...judge("signer"), ...judge("user_tester"), "runners/@daychain/node.yaml": "extends: daychain/node\nx-daychain:\n  checks: { test: [npm, test], lint: [npm, run, lint] }\n  gate: test\n", "skills/prices/SKILL.md": skill("prices") }, seen = new Set<string>(), wrong: string[] = []
  // Only shown, or not kept in the files, or a choice of the owner.
  const inFiles = settings.filter(item => works(item) && item.who !== "nobody" && !item.quick && ["factory", "repository", "runner", "worker", "blueprint", "skill"].includes(item.lives.in)
    // A connected service is changed by its own commands, which show what agents would read. test/commands.test.ts and server/test/extend.api.test.ts have them.
    && !/^(mcpServers$|connectors\/)/.test(item.key)).map(item => item.key)
  for (const [key, to] of Object.entries(OTHER)) {
    const { where } = await factory(MORE), before = await resolve(where), made = await changeSetting(where, key, to, ME)
    seen.add(settingOf(key)!.key)
    if (!made.ok || made.value.by !== "files") { wrong.push(`${key}: ${made.ok ? made.value.by : fault(made)}`); continue }
    const files = Object.fromEntries(made.value.change.files.map(({ path }) => { const at = join(where.tree, "..", path); return [at, existsSync(at) ? readFileSync(at, "utf8") : null] })), after = value(await apply(where, made.value.change))
    // A name in this list gives nobody a key yet. It only allows that a worker or the product is given it.
    if (after.asked?.digest === before.asked!.digest && key !== "secrets") wrong.push(`${key}: the factory is the same`)
    if (same(explain(after, key)?.value, explain(before, key)?.value)) wrong.push(`${key}: it still says ${explain(after, key)?.shows}`)
    const guards = settingOf(key)!.guard, may: readonly string[] = guards === null ? [] : [guards].flat(), others = made.value.asks.filter(ask => !may.includes(ask.key)).map(ask => ask.key)
    // Another project is new as a whole, with everything that protects it.
    if (others.length && key !== "repositories") wrong.push(`${key}: asks about ${others.join(", ")}, and the map does not say so`)
    // Taking it back gives what counted before, as far as a file of the factory did not say it.
    const back = await changeSetting(where, key, undefined, ME)
    if (back.ok && back.value.by === "files") { value(await apply(where, back.value.change)); if (Object.values(files).every(text => text === null || !text.includes(key.split(/[./]/).at(-1)!)) && !same(explain(await resolve(where), key)?.value, explain(before, key)?.value)) wrong.push(`${key}: not back`) }
  }
  expect(wrong).toEqual([])
  expect(inFiles.filter(key => !seen.has(key))).toEqual([])
}, 60_000)
