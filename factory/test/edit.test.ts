// Changing and taking away one part at a time, as the app and an outside agent do it.

import { afterAll, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import * as factory from "../src/index"
import type { Lock, Result, Tried, Where } from "../src/contract"
import { clean, good, here, project, put, yes } from "./disk"
import { FACTORY, smallest, type Texts } from "./help"

afterAll(clean)

const worker = (says = "Draw the pages.", head = "") => `---\ndescription: Draws pages.\n${head}---\n${says}\n`
const skill = (name: string, says = "Do it.") => `---\nname: ${name}\ndescription: Helps.\n---\n${says}\n`
/** With what stands in the box already, so that a test can change it. */
const MAIN = FACTORY.replace("  judges:", "  budgets: { dayUsd: 10 }\n  judges:"), MORE = MAIN.replace("dayUsd: 10", "dayUsd: 50")
const OWN: Texts = { "workers/designer/worker.md": worker(), "workers/@daychain/coder/worker.md": "---\nextends: daychain/coder\n---\nPrices with tax.\n", "skills/prices/SKILL.md": skill("prices"), "skills/prices/examples.md": "10 euro\n" }
async function made(texts: Texts = OWN): Promise<Where> {
  const where = here(project(Object.fromEntries(Object.entries(smallest(texts)).map(([path, text]) => [`.daychain/${path}`, text])), "https://github.com/acme/todo.git"))
  await yes(where, good(await factory.apply(where, { files: [], says: [] })))
  return where
}
const said = (result: Result<Tried>): string => { if (result.ok) throw new Error("it went well"); return result.problems.map(item => `${item.what}. ${item.fix}`).join("\n") }
const paths = ({ change }: Tried): (string | boolean)[][] => change.files.map(file => [file.path.replace(".daychain/", ""), file.content === null ? "gone" : "there"])

test("a part is changed as a whole, with what becomes different and what it would ask", async () => {
  const where = await made(), text = readFileSync(join(where.tree, "workers/designer/worker.md"), "utf8")
  const change = good(await factory.edit(where, "workers/designer", worker("Draw every page twice.")))
  expect([paths(change), change.asks, change.problems, change.change.says]).toEqual([[["workers/designer/worker.md", "there"]], [], [], ['Changes the worker "designer".']])
  expect(change.differences).toEqual([{ key: "workers/designer/instructions", says: ['"Draw the pages." becomes "Draw every page twice."'] }])
  // Nothing was written until somebody says so.
  expect(readFileSync(join(where.tree, "workers/designer/worker.md"), "utf8")).toBe(text)
  expect(good(await factory.apply(where, change.change)).state).toBe("ready")
  expect(good(await factory.edit(where, "workers/designer", worker("Draw every page twice."))).change.files).toEqual([])
  // The file of our own that adds to a shared part is found by the name of the part, and a file by its path.
  for (const name of ["workers/coder", "workers/daychain/coder", "workers/@daychain/coder"]) expect(paths(good(await factory.edit(where, name, "---\nextends: daychain/coder\n---\nWithout tax.\n")))).toEqual([["workers/@daychain/coder/worker.md", "there"]])
  expect(paths(good(await factory.edit(where, "skills/prices/examples.md", "12 euro")))).toEqual([["skills/prices/examples.md", "there"]])
  expect(paths(good(await factory.edit(where, "skills/prices/more.md", "13 euro")))).toEqual([["skills/prices/more.md", "there"]])
  const less = good(await factory.edit(where, "factory", MORE))
  expect([less.asks.map(ask => ask.key), less.differences.map(item => item.key)]).toEqual([["budgets.dayUsd"], ["budgets.dayUsd"]])
})

test("only what this change asks is named, also when lines above another question move", async () => {
  const where = await made()
  put(where.tree, { "factory.yaml": MORE })
  const change = good(await factory.edit(where, "factory", `# A note.\n${MORE}  limits: { diffLines: 900 }\n`))
  expect(change.asks.map(ask => ask.key)).toEqual(["limits.diffLines"])
})

test("what breaks the factory is refused, and what is broken is put right this way", async () => {
  const where = await made()
  expect(said(await factory.edit(where, "skills/prices", skill("costs")))).toContain('this skill is called "costs" and its folder "prices"')
  expect(said(await factory.edit(where, "factory", "name: [\n"))).toContain("never closed")
  put(where.tree, { "factory.yaml": "name: [\n", "skills/prices/SKILL.md": "no header" })
  expect((await factory.resolve(where)).state).toBe("broken")
  const first = good(await factory.edit(where, "factory", FACTORY))
  expect(first.problems.map(item => item.file)).toEqual(["skills/prices/SKILL.md"])
  good(await factory.apply(where, first.change))
  const second = good(await factory.edit(where, "skills/prices", skill("prices")))
  expect([second.problems, good(await factory.apply(where, second.change)).state]).toEqual([[], "ready"])
})

test("a part goes with everything in its folder, and the shared one counts again", async () => {
  const where = await made(), gone = good(await factory.remove(where, "skills/prices")), coder = good(await factory.remove(where, "workers/coder"))
  expect([paths(gone), gone.change.says[1]]).toEqual([[["skills/prices/SKILL.md", "gone"], ["skills/prices/examples.md", "gone"]], "Its other files go with it: skills/prices/examples.md."])
  expect([paths(coder), coder.change.says[1]]).toEqual([[["workers/@daychain/coder/worker.md", "gone"]], 'The one of "daychain" counts again.'])
  good(await factory.apply(where, gone.change))
  expect([existsSync(join(where.tree, "skills/prices/SKILL.md")), (await factory.resolve(where)).state]).toEqual([false, "ready"])
  // What is still used says where.
  put(where.tree, { "factory.yaml": FACTORY.replace("extends: daychain/way", "extends: daychain/way, staffing: { build: designer }") })
  expect(said(await factory.remove(where, "workers/designer"))).toMatch(/^the worker "designer" is still used\. Take it out first in factory\.yaml:\d+\.\n/)
})

test("copying a part or the steps and taking the copy away gives exactly what was there", async () => {
  const where = await made(), before = (await factory.resolve(where)).asked!, main = readFileSync(join(where.tree, "factory.yaml"), "utf8")
  for (const part of ["runners/node", "blueprint"]) {
    good(await factory.apply(where, good(await factory.eject(where, part))))
    const lock = (): Lock => JSON.parse(readFileSync(join(where.tree, "daychain.lock.json"), "utf8"))
    expect(lock().ejected.length).toBeGreaterThan(0)
    const back = good(await factory.remove(where, part))
    expect([part, back.asks]).toEqual([part, []])
    good(await factory.apply(where, back.change))
    expect([lock().ejected, (await factory.resolve(where)).asked!.digest]).toEqual([[], before.digest])
  }
  expect([Bun.YAML.parse(readFileSync(join(where.tree, "factory.yaml"), "utf8")), existsSync(join(where.tree, "stages/build.md"))]).toEqual([Bun.YAML.parse(main), false])
  expect(said(await factory.remove(where, "blueprint"))).toContain("not your own")
})

test("the steps are changed by themselves, with or without their name in front", async () => {
  const where = await made(), text = "extends: daychain/way\nstaffing: { build: daychain/senior }"
  for (const steps of [text, `blueprint:\n  ${text.replace("\n", "\n  ")}\n`]) {
    const change = good(await factory.edit(where, "blueprint", steps))
    expect([paths(change), change.differences[0]!.key]).toEqual([[["factory.yaml", "there"]], "blueprint/build/worker"])
    expect(Bun.YAML.parse(String(change.change.files[0]!.content))).toMatchObject({ blueprint: { staffing: { build: "daychain/senior" } }, name: "Todo" })
  }
  expect(said(await factory.edit(where, "blueprint", "a: [\n"))).toContain("Correct line 1 of it")
})

test("what is not the factory's own is refused with the way to it", async () => {
  const where = await made()
  expect(said(await factory.edit(where, "workers/reviewer", worker()))).toBe('workers/reviewer belongs to "daychain", and this factory has none of its own. Add to it with daychain make:worker reviewer, or copy it with daychain eject workers/reviewer.')
  expect(said(await factory.edit(where, "skills/handing-over", skill("handing-over")))).toContain("Copy it first with daychain eject skills/handing-over")
  expect(said(await factory.remove(where, "workers/desinger"))).toContain("Did you mean workers/designer?")
  for (const path of ["../outside.md", "skills/prices/../../../outside.md", "/etc/hosts", "skills/prices/.git/config"]) { const says = said(await factory.edit(where, path, "x")); expect(says, path).toContain("in the folder of the factory") }
  expect(said(await factory.edit(where, "daychain.lock.json", "{}"))).toContain("Daychain writes this file itself")
  expect(said(await factory.remove(where, "factory"))).toContain("cannot be taken away")
  expect(said(await factory.edit({ ...where, tree: join(where.tree, "nothing") }, "factory", "x"))).not.toBe("")
})

test("a new part gets the text that somebody gives, checked like any other", async () => {
  const where = await made(), change = good(await factory.make(where, "skill", "style", skill("style", "Short sentences.")))
  expect(change.files.map(file => [file.path, file.content])).toEqual([[".daychain/skills/style/SKILL.md", skill("style", "Short sentences.")]])
  expect(change.says[1]).toContain("everybody who makes things")
  const wrong = await factory.make(where, "skill", "style", "no header")
  expect(wrong.ok).toBe(false)
})

test("a worker and a skill are made from what somebody says about them, whatever signs stand in it", async () => {
  const where = await made(), models = [{ harness: "claude", provider: null, model: "opus", effort: "high" }, { harness: "claude", provider: null, model: "sonnet", effort: "" }]
  const gardener = good(await factory.make(where, "worker", "gardener", { about: 'Says "hello: you".', says: "---\nPlant: # it", models }))
  expect(gardener.says.join(" ")).toContain('Makes the worker "gardener".')
  expect(good(await factory.apply(where, gardener)).state).toBe("ready")
  const all = await factory.owned(where), own = all.find(({ name }) => name === "gardener")!, resolution = await factory.resolve(where)
  expect([own.kind, own.file, resolution.problems.filter(({ level }) => level !== "shown")]).toEqual(["worker", "workers/gardener/worker.md", []])
  expect(await factory.mine(where, "workers/gardener")).toEqual({ file: own.file, text: own.text })
  // What stands in the head is a head, and what somebody wrote with dashes in it stays their text.
  const head = Bun.YAML.parse(own.text.split("---\n")[1]!) as Record<string, any>
  expect([head["description"], head["harness"], head["x-daychain"].ladder.length, own.text.endsWith("---\nPlant: # it\n")]).toEqual(['Says "hello: you".', { type: "claude-code", model: "opus", reasoningLevel: "high" }, 1, true])
  good(await factory.apply(where, good(await factory.make(where, "skill", "tax", { about: "When there is a price.", says: "Add it.", roles: ["coder"] }))))
  expect((await factory.mine(where, "skills/tax"))!.text).toContain("roles: coder")
  // Everything that is the factory's own, and nothing of the box.
  expect((await factory.owned(where)).map(({ kind, name }) => `${kind} ${name}`).sort()).toEqual(["import daychain", "skill prices", "skill tax", "worker @daychain/coder", "worker designer", "worker gardener"])
  expect(await factory.mine(where, "workers/nobody")).toBeNull()
  expect((await factory.make(where, "skill", "empty", { says: "x" })).ok).toBe(false)
})

test("a change that is put together elsewhere is weighed as it is, with everything that it makes different", async () => {
  const where = await made(), { change } = good(await factory.edit(where, "factory", MORE)), weighed = good(await factory.weigh(where, change))
  expect([weighed.asks.map(({ key }) => key), weighed.differences.map(({ key }) => key), weighed.change.files.map(({ path }) => path)]).toEqual([["budgets.dayUsd"], ["budgets.dayUsd"], [".daychain/factory.yaml"]])
  expect(said(await factory.weigh(where, { says: [], files: [{ ...change.files[0]!, content: "- no factory\n" }] }) as Result<Tried>)).not.toBe("")
  expect(readFileSync(join(where.tree, "factory.yaml"), "utf8")).not.toContain("dayUsd: 50")
})
