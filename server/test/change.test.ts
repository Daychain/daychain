// A factory that is changed only with calls: each change is shown in plain words, written as one version, and taken back. Who has to say yes, and
// what a yes is given to, is tried with the whole api in api/test/factory.test.ts.

import { afterAll, afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { place } from "../../factory/src/index"
import { removeTempDirs } from "./helpers"
import { git, type Harness, harness, person, program, refused, running } from "./service.harness"

const services: Harness[] = []
const begin = (...o: Parameters<typeof harness>): Harness => { const it = harness(...o); services.push(it); return it }
afterEach(async () => { for (const it of services.splice(0)) await it.service.stop() })
afterAll(removeTempDirs)
const files = (it: Harness, id: string) => { const folder = join(it.home, "projects", id); return { folder, text: (path: string): string => readFileSync(join(folder, ".daychain", path), "utf8"), there: (path: string): boolean => existsSync(join(folder, ".daychain", path)), log: (): string => git(folder, "log", "-1", "--format=%s") } }

test("a worker is made from words and gets a step in the same change, and is changed, read and taken away again", async () => {
  const it = begin(), id = await running(it), at = files(it, id)
  const wanted = { kind: "worker" as const, name: "gardener", about: "Builds what people see.", says: "You build pages for people with small gardens.", picks: [{ program: "claude-code", provider: null, model: "opus", effort: "high" }, { program: "claude-code", provider: null, model: "sonnet", effort: "" }], step: "build" }
  const shown = await it.call("parts.create", wanted, { try: true })
  expect(shown).toMatchObject({ written: false, needsYes: false })
  expect(shown.says.join("\n")).toContain('Makes the worker "gardener".')
  expect(shown.says).toContain("Who does this step (build): @daychain/coder becomes gardener.")
  expect(shown.asks!.join("\n")).toContain("A step that checks the work could be done differently or by somebody else.")
  expect(shown.says.join("\n")).not.toMatch(/Nobody uses it yet|before your yes/)
  expect(at.there("workers/gardener/worker.md")).toBe(false)

  expect(await it.call("parts.create", wanted)).toMatchObject({ written: true, needsYes: true })
  expect(at.text("workers/gardener/worker.md")).toBe('---\ndescription: Builds what people see.\nharness: { type: claude-code, model: opus, reasoningLevel: high }\nx-daychain: { names: [Gardener], ladder: [{ type: claude-code, model: sonnet, reasoningLevel: null }] }\n---\nYou build pages for people with small gardens.\n')
  expect(at.log()).toBe("Add the worker gardener")
  expect((await it.call("routing.get", {})).roles.find(({ role }) => role === "coder")!.picks.map(({ pick }) => [pick.model, pick.effort])).not.toEqual([])

  const part = await it.call("parts.get", { kind: "worker", name: "gardener" })
  expect(part).toMatchObject({ from: "factory", file: "workers/gardener/worker.md", text: at.text("workers/gardener/worker.md"), problems: [] })
  expect((await it.call("parts.list", { kind: "worker", limit: 200 })).items.find(({ name }) => name === "gardener")!.version).toBe(part.version)
  const text = part.text!.replace("small gardens", "gardens of every size")
  expect((await refused(it.call("parts.change", { kind: "worker", name: "gardener", text }, { if: "sha256:other" }))).code).toBe("changed")
  expect(await it.call("parts.change", { kind: "worker", name: "gardener", text }, { if: part.version! })).toMatchObject({ written: true })
  expect(at.text("workers/gardener/worker.md")).toContain("gardens of every size")
  // Somebody still works with it, so it does not go before its step does.
  expect((await refused(it.call("parts.remove", { kind: "worker", name: "gardener" }))).message).toContain("is still used")
  await it.call("settings.reset", { key: "blueprint/build/worker" })
  expect(await it.call("parts.remove", { kind: "worker", name: "gardener" })).toMatchObject({ written: true })
  expect(at.there("workers/gardener/worker.md")).toBe(false)
}, 30_000)

test("a rule for one kind of work, a part that nobody uses yet, and what cannot be made", async () => {
  const it = begin(), id = await running(it), at = files(it, id)
  const made = await it.call("parts.create", { kind: "skill", name: "prices", about: "When you show a price to a person.", says: "Always show the price with tax.", roles: ["coder", "senior"] })
  expect(made).toMatchObject({ written: true, needsYes: false })
  expect(made.says).toEqual(['Makes the skill "prices".', "It is offered to coder, senior, and to nobody else.", "It is one version of the factory, and can be taken back."])
  expect(at.text("skills/prices/SKILL.md")).toBe("---\nname: prices\ndescription: When you show a price to a person.\nmetadata: { roles: coder senior }\n---\nAlways show the price with tax.\n")
  await it.call("parts.create", { kind: "worker", name: "designer", about: "Draws.", says: "You draw." })
  expect((await it.call("parts.list", { kind: "worker", limit: 200 })).items.find(({ name }) => name === "designer")).toMatchObject({ about: "Draws.", from: "factory" })
  for (const [input, code, says] of [
    [{ kind: "skill", name: "tax", says: "Add tax." }, "refused", "Say in one sentence when it helps."],
    [{ kind: "skill", name: "tax", text: "x", about: "y" }, "wrong", "Not both."],
    [{ kind: "skill", name: "tax", about: "a", says: "b", step: "build" }, "wrong", "Only a worker does a step"],
    [{ kind: "worker", name: "cook", about: "a", says: "b", step: "cooking" }, "not-found", "There are: agree,"],
    [{ kind: "worker", name: "designer", about: "a", says: "b" }, "refused", "there already"],
  ] as const) { const no = await refused(it.call("parts.create", input as never)); expect([no.code, no.message]).toEqual([code, expect.stringContaining(says)]) }
}, 30_000)

test("models of a role, a model service and a name for a model", async () => {
  const it = begin(), id = await running(it), at = files(it, id)
  expect(await it.call("providers.add", { name: "acme", speaks: "openai", url: "https://models.example.com/v1", secret: "ACME_MODELS" })).toMatchObject({ written: true })
  expect((await refused(it.call("providers.add", { name: "acme", speaks: "openai", url: "https://other.example.com/v1" }))).code).toBe("wrong")
  expect((await it.call("providers.change", { name: "acme", url: "https://new.example.com/v1" })).files[0]!.diff).toContain("https://new.example.com/v1")
  expect(at.text("factory.yaml")).toContain("ACME_MODELS")

  const set = await it.call("routing.set", { role: "coder", picks: [{ program: "claude-code", provider: null, model: "haiku", effort: "low" }, { program: "claude-code", provider: null, model: "sonnet", effort: "" }] })
  expect(set).toMatchObject({ written: true, needsYes: false })
  expect(set.says[0]).toContain("Model of this worker (coder): ")
  expect((await it.call("routing.get", {})).roles.find(({ role }) => role === "coder")!.picks.map(({ pick }) => [pick.program, pick.model, pick.effort])).toEqual([["claude-code", "haiku", "low"], ["claude-code", "sonnet", ""]])
  expect((await it.call("routing.set", { role: "coder", picks: [{ program: "claude-code", provider: null, model: "haiku", effort: "low" }, { program: "claude-code", provider: null, model: "sonnet", effort: "" }] })).written).toBe(false)
  // Source code goes to a new place, and nobody has said yes to that yet.
  const away = await it.call("routing.set", { role: "coder", picks: [{ program: "pi", provider: "acme", model: "big", effort: "" }] })
  expect(away.needsYes).toBe(true)
  expect(away.asks!.join("\n")).toContain("Your source code goes to this address.")
  expect((await refused(it.call("routing.set", { role: "cook", picks: [{ program: "claude-code", provider: null, model: "haiku", effort: "" }] }))).message).toContain("There are: ")
  expect((await refused(it.call("providers.remove", { name: "acme" }))).code).toBe("refused")

  expect((await refused(it.call("models.name", { name: "strong", pick: { program: "pi", provider: "nobody", model: "x", effort: "" } }))).code).toBe("not-found")
  expect((await it.call("models.name", { name: "strong", pick: { program: "claude-code", provider: null, model: "opus", effort: "high" } })).says[0]).toBe('On this computer "strong" means opus (high), with claude-code, wherever the files of a factory say it.')
  await it.call("settings.set", { key: "workerDefaults.model", value: "strong" })
  expect((await it.call("settings.check", {})).problems.filter(({ what }) => what.includes("strong"))).toEqual([])
}, 30_000)

test("a name for a model holds for every project, so it says who gets which model before anything is written, and that is no small thing", async () => {
  const it = begin(), shop = await running(it), other = await running(it, "Workshop"), strong = (model: string) => ({ project: shop, name: "strong", pick: { program: "claude-code" as const, provider: null, model, effort: "" } })
  expect((await it.call("models.name", strong("opus"))).says).toEqual(['On this computer "strong" means opus, with claude-code, wherever the files of a factory say it.', "No factory here says that name yet."])
  const judge = (await it.call("settings.list", { project: other, limit: 200 })).items.map(({ key }) => key).find(key => /^workers\/.*reviewer\/model$/.test(key))!
  await it.call("settings.set", { project: other, key: judge, value: "strong" })
  await it.call("settings.set", { project: other, key: "workerDefaults.model", value: "strong" })
  const before = await it.call("approvals.get", { project: other })
  if (before.digest) await it.call("approvals.give", { project: other, seen: before.digest })
  const shown = await it.call("models.name", strong("haiku"), { try: true })
  expect([shown.says[1], shown.says[2]]).toEqual(['Who judges in "Workshop" (tester, reviewer, user tester): opus, with claude-code becomes haiku, with claude-code.', expect.stringMatching(/^Who works in "Workshop" \(.*coder.*\): opus, with claude-code becomes haiku, with claude-code\.$/)])
  expect(shown.says).toContain('In "Workshop" an owner has to say yes to that as well. Until then everything goes on there as it was.')
  expect(shown.written).toBe(false)
  const picks = async () => (await it.call("routing.get", { project: other })).roles.find(({ role }) => role === "reviewer")!.picks.map(({ pick }) => pick.model)
  expect(await picks()).toEqual(["opus"])
  // Nobody changes who judges somewhere else without a person's word.
  expect((await refused(it.call("models.name", strong("haiku"), { by: program }))).message).toBe("Only a person decides this. Work that goes by this name gets other models.")
  expect(await picks()).toEqual(["opus"])
  await it.call("models.name", strong("haiku"))
  expect((await it.call("approvals.get", { project: other })).asks.map(({ key }) => key)).toContain("judges.models")
}, 60_000)

test("settings at the level where they count, and a sentence for each that is kept elsewhere", async () => {
  const it = begin(), id = await running(it), at = files(it, id)
  const less = await it.call("settings.set", { key: "limits.slots", value: "3" })
  expect(less).toMatchObject({ written: true, needsYes: false })
  expect(at.text("factory.yaml")).toMatch(/slots: 3/)
  expect((await it.call("settings.get", { key: "limits.slots" })).setting).toMatchObject({ value: 3, from: "factory" })
  await it.call("settings.reset", { key: "limits.slots" })
  expect(at.text("factory.yaml")).not.toMatch(/slots: 3/)
  // In the files a higher limit waits. As a choice of the owner it counts here at once, and stands in no file.
  expect(await it.call("settings.set", { key: "budgets.dayUsd", value: 4 })).toMatchObject({ written: true, needsYes: false })
  const chosen = await it.call("settings.set", { key: "budgets.dayUsd", value: 6, layer: "person" })
  expect([chosen.files, chosen.written]).toEqual([[], true])
  expect((await it.call("settings.get", { key: "budgets.dayUsd" })).setting).toMatchObject({ value: 6, from: "person" })
  expect(at.text("factory.yaml")).toMatch(/dayUsd: 4/)
  await it.call("settings.set", { key: "budgets.dayUsd", value: 5 })
  expect((await it.call("settings.get", { key: "budgets.dayUsd" })).setting).toMatchObject({ value: 5, from: "person" })
  await it.call("settings.reset", { key: "budgets.dayUsd" })
  expect((await it.call("settings.get", { key: "budgets.dayUsd" })).setting).toMatchObject({ value: 4, from: "factory" })
  for (const [key, value, code, says] of [
    ["service.port", 4400, "refused", "factory.change_settings changes it."], ["service.bind", "0.0.0.0", "refused", "factory.change_settings changes it."], ["service.name", "Ours", "refused", "factory.rename changes it."], ["places.acme/shop", "/tmp", "refused", "projects.place changes it."], ["look.theme", "dark", "refused", "changed there"], ["alerts.spendAt", 50, "refused", "notices.change changes it."],
    ["limits.slots", "many", "refused", "Give a number"], ["limits.slot", 3, "refused", "Did you mean limits.slots"], ["vault.place", "file", "refused", "fixed in Daychain"],
  ] as const) { const no = await refused(it.call("settings.set", { key, value })); expect([key, no.code, no.message]).toEqual([key, code, expect.stringContaining(says)]) }
  expect((await refused(it.call("settings.set", { key: "limits.slots", value: 3, layer: "organization" }))).code).toBe("refused")
  expect((await refused(it.call("settings.set", { key: "limits.slots", value: 3, layer: "person" }))).code).toBe("wrong")
  // What nobody has set yet can be looked at and found by words.
  expect(await it.call("settings.get", { key: "language" })).toMatchObject({ setting: { value: null, from: "daychain" }, fixed: null })
  expect((await it.call("settings.list", { find: "how much may it spend per day" })).items.map(({ key }) => key)).toContain("budgets.dayUsd")
  await it.call("settings.set", { key: "language", value: "nl" })
  expect(at.text("factory.yaml")).toContain("language: nl")
}, 30_000)

test("what is so already makes no version, and says so", async () => {
  const it = begin(), id = await running(it), at = files(it, id), before = at.text("factory.yaml"), last = at.log()
  for (const [key, value] of [["talk.voices", true], ["talk.usdPerDay", 1]] as const) {
    const done = await it.call("settings.set", { key, value })
    expect(done).toMatchObject({ written: false, needsYes: false })
    expect(done.says.join("\n")).toMatch(/: it is (On|\$1) already\. There is nothing to change\./)
  }
  expect([at.text("factory.yaml"), at.log()]).toEqual([before, last])
  expect(await it.call("settings.set", { key: "talk.voices", value: false })).toMatchObject({ written: true })
}, 30_000)

test("back over five versions in one step, and forward again", async () => {
  const it = begin(), id = await running(it), at = files(it, id), before = at.text("factory.yaml")
  for (const [key, value] of [["limits.slots", 3], ["limits.fixRounds", 1], ["budgets.goalUsd", 4], ["language", "nl"], ["talk.names", "roles"]] as const) await it.call("settings.set", { key, value })
  await it.call("parts.create", { kind: "skill", name: "prices", about: "When you show a price.", says: "With tax." })
  const { items } = await it.call("history.list", { limit: 50 }), [now] = items
  expect(items.length).toBeGreaterThanOrEqual(7)
  expect(now).toMatchObject({ now: true, counted: true, says: expect.arrayContaining(['Makes the skill "prices".']) })
  const then = items[6]!, after = at.text("factory.yaml")
  expect((await it.call("history.back", { version: then.id }, { try: true })).written).toBe(false)
  const gone = await it.call("history.back", { version: then.id.slice(0, 10) })
  expect(gone).toMatchObject({ written: true, needsYes: false })
  expect([at.text("factory.yaml"), at.there("skills/prices/SKILL.md")]).toEqual([before, false])
  expect(at.log()).toBe("Go back to an earlier version of the factory")
  await it.call("history.back", {})
  expect([at.text("factory.yaml"), at.there("skills/prices/SKILL.md")]).toEqual([after, true])
  expect((await refused(it.call("history.back", { version: "ffffffffff" }))).code).toBe("not-found")
}, 60_000)

/** More lines than a list of differences used to show. */
const RULES = Array.from({ length: 30 }, (_, i) => `Rule ${i + 1}: ask Anna before you change ${"abcdefghij"[i % 10]}${i}.`)

test("whoever goes back reads every line that agents are told again", async () => {
  const it = begin(); await running(it)
  await it.call("parts.create", { kind: "worker", name: "gardener", about: "Builds.", says: RULES.join("\n") })
  await it.call("parts.create", { kind: "skill", name: "prices", about: "When you show a price.", says: RULES.join("\n") })
  await it.call("parts.create", { kind: "skill", name: "nobodys", about: "Never.", says: "Only for nobody.", roles: ["nobody"] })
  const { id: full } = (await it.call("history.list", { limit: 50 })).items[0]!
  for (const [kind, name] of [["skill", "nobodys"], ["skill", "prices"], ["worker", "gardener"]] as const) {
    const gone = await it.call("parts.remove", { kind, name })
    if (name === "prices") for (const line of RULES) expect(gone.says).toContain(`  takes out ${JSON.stringify(line)}`)
  }
  const { says } = await it.call("history.back", { version: full }, { try: true })
  for (const title of ["What this worker is told (gardener):", "What this skill says (prices):"]) { const at = says.indexOf(title); expect([title, says.slice(at + 1, at + 1 + RULES.length)]).toEqual([title, RULES.map(line => `  adds ${JSON.stringify(line)}`)]) }
  // What nobody is told is not among it.
  expect(says.join("\n")).not.toContain("Only for nobody.")
  // It is what agents are told, so a program cannot do it by itself.
  expect((await refused(it.call("history.back", { version: full }, { by: program }))).message).toContain("Only a person decides this.")
}, 60_000)

test("what comes from somebody else is read whole before it is taken, and once more where it changed", async () => {
  const it = begin(), id = await running(it), source = join(it.root, "shared")
  for (const [path, text] of [["skills/tax/SKILL.md", `---\nname: tax\ndescription: When it is about tax.\n---\n${RULES.join("\n")}\n`], ["skills/tax/table.md", "Nine per cent for plants.\n"], ["workers/cook/worker.md", `---\ndescription: Cooks.\n---\n${RULES.join("\n")}\n`]] as const) { mkdirSync(dirname(join(source, path)), { recursive: true }); writeFileSync(join(source, path), text) }
  const commit = (says: string): void => { git(source, "add", "--all"); git(source, "commit", "--quiet", "-m", says) }
  git(source, "init", "--quiet", "--initial-branch=main"); commit("Begin")
  await place(it.service.projects.where(id)!, "github.com:acme/shared", source)
  const { says } = await it.call("imports.add", { source: "acme/shared@main skills/tax workers/cook" }, { try: true })
  for (const [title, lines] of [["What this skill says (tax):", [...RULES, "table.md:", "Nine per cent for plants."]], ["What this worker is told (cook):", RULES]] as const) { const at = says.indexOf(title); expect([title, says.slice(at + 1, at + 1 + lines.length)]).toEqual([title, lines.map(line => `  adds ${JSON.stringify(line)}`)]) }
  await it.call("imports.add", { source: "acme/shared@main skills/tax workers/cook" })
  writeFileSync(join(source, "skills/tax/table.md"), "Twenty-one per cent for all.\n"); commit("More tax")
  const { says: moved } = await it.call("imports.update", {}, { try: true })
  expect(moved.filter(line => line.includes("Twenty-one per cent"))).toEqual(['  adds "Twenty-one per cent for all."'])
}, 60_000)

test("a copy of a part says that it is yours now, and not that others lose it", async () => {
  const it = begin(); await running(it)
  const { says } = await it.call("parts.eject", { kind: "skill", name: "handing-over" })
  expect(says).toEqual(["Copies skills/handing-over from daychain. It is yours then: an upgrade leaves it as it is and shows what changed in the original.", "It is one version of the factory, and can be taken back."])
  // One that says something else in its place is told as what it is.
  const text = (await it.call("parts.get", { kind: "skill", name: "handing-over" })).text!
  expect((await it.call("parts.change", { kind: "skill", name: "handing-over", text: `${text}\nAlways write to Anna.\n` })).says).toContain('What this skill says (handing-over): adds "Always write to Anna."')
}, 60_000)

test("words that are used again and again, by a member too", async () => {
  const it = begin(), id = await running(it), ben = person("member", "ben"), saved = await it.call("library.save", { title: "Weekly report", text: "Tell me what was finished for {{project}}." }, { by: ben })
  expect(saved).toMatchObject({ id: "weekly-report", blanks: ["project"], from: "factory" })
  expect((await it.call("library.list", { find: "finished" })).items).toEqual([saved])
  expect(await it.call("library.use", { id: "weekly-report", blanks: ["project=the shop"] })).toEqual({ text: "Tell me what was finished for the shop." })
  expect((await refused(it.call("library.use", { id: "weekly-report" }))).message).toContain("still empty")
  expect((await refused(it.call("library.save", { title: "Weekly report", text: "x" }))).message).toContain("already")
  expect((await it.call("library.save", { id: "weekly-report", title: "Weekly report", text: "Shorter." }, { by: program })).text).toBe("Shorter.")
  expect(await it.call("library.remove", { id: "weekly-report" })).toEqual({ ok: true })
  expect((await it.call("library.list", { project: id })).items).toEqual([])
}, 30_000)

test("a change of somebody with an editor, a moment before, is not written over", async () => {
  const it = begin(), id = await running(it), at = files(it, id), file = join(at.folder, ".daychain/factory.yaml")
  await Promise.all([it.call("settings.set", { key: "limits.slots", value: 3 }), it.call("settings.set", { key: "limits.fixRounds", value: 1 }), it.call("settings.set", { key: "budgets.goalUsd", value: 4 })])
  expect(at.text("factory.yaml")).toMatch(/slots: 3[\s\S]*fixRounds: 1|fixRounds: 1[\s\S]*slots: 3/)
  writeFileSync(file, `${at.text("factory.yaml")}# A line of a person.\n`)
  await it.call("settings.set", { key: "limits.slots", value: 4 })
  expect(at.text("factory.yaml")).toMatch(/slots: 4/)
  expect(at.text("factory.yaml")).toContain("# A line of a person.")
}, 30_000)
