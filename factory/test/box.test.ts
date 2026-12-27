// The factory in the box has to be a valid shared source of the Open Factory
// Spec, and its texts have to be the engine's own. The examples in
// docs/framework.md have to be valid too.

import { expect, test } from "bun:test"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createChecker } from "../src/schema"

const root = join(import.meta.dir, "../.."), box = join(root, "packs/daychain"), spec = join(root, "factory/spec/0.2.0/schemas")
const check = createChecker(Object.fromEntries(readdirSync(spec).map(file => [file, JSON.parse(readFileSync(join(spec, file), "utf8"))])))
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const yaml = (path: string): any => Bun.YAML.parse(readFileSync(join(box, path), "utf8"))
const names = (folder: string): string[] => readdirSync(join(box, folder)).map(name => name.replace(/\.yaml$/, "")).sort()
function markdown(path: string): { meta: any; body: string } {
  const [, meta, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(join(box, path), "utf8"))!
  return { meta: Bun.YAML.parse(meta!), body: body! }
}

const manifest = yaml("warp-factory-component-exports.yaml"), way = yaml("blueprints/way.yaml")
const stages: [string, any][] = Object.entries(way.stages)
const edges = (to: unknown): string[] => (typeof to === "string" ? [to] : (to as { stage: string }[]).map(edge => edge.stage))

test("every file fits the schemas", () => {
  expect(check("component-exports.schema.json", manifest)).toEqual([])
  expect(check("factory.schema.json#/$defs/blueprint", way)).toEqual([])
  for (const name of names("settings")) expect(check("settings.schema.json", yaml(`settings/${name}.yaml`))).toEqual([])
  for (const name of names("runners")) expect(check("runner.schema.json", yaml(`runners/${name}.yaml`))).toEqual([])
  for (const name of names("workers")) expect(check("worker.schema.json", markdown(`workers/${name}/worker.md`).meta)).toEqual([])
  for (const name of names("scorers")) expect(check("scorer.schema.json", markdown(`scorers/${name}/scorer.md`).meta)).toEqual([])
})

test("the manifest offers exactly what is there", () => {
  const offered = (kind: string): string[] => Object.values<any>(manifest.bundles).flatMap(bundle => bundle[kind] ?? []).sort()
  for (const kind of ["blueprints", "settings", "workers", "runners", "scorers", "skills"]) expect(offered(kind)).toEqual(names(kind))
})

test("the steps lead somewhere, and every worker has one", () => {
  const known = new Set(stages.map(([name]) => name))
  for (const to of edges(way.start.to)) expect(known).toContain(to)
  for (const [, stage] of stages) for (const to of edges(stage.to)) expect(to === "end" || known.has(to)).toBe(true)

  const reached = new Set(edges(way.start.to))
  for (const name of reached) if (name !== "end") for (const to of edges(way.stages[name].to)) reached.add(to)
  expect([...reached].sort()).toEqual([...known, "end"].sort())
  expect([...new Set(stages.map(([, stage]) => stage.worker))].sort()).toEqual(names("workers"))
  expect(names("workers").filter(name => markdown(`workers/${name}/worker.md`).meta.workerRole === "foreman")).toEqual([way.worker])
})

test("nothing lands without a check and a review", () => {
  const into = (target: string): string[] => stages.filter(([, stage]) => edges(stage.to).includes(target)).map(([name]) => name).sort()
  expect(into("land")).toEqual(["review", "sign"])
  expect(into("sign")).toEqual(["review"])
  expect(into("review")).toEqual(["check"])
  expect(into("check")).toEqual(["build", "take_over"])
  expect(into("end")).toEqual(["report"])
})

test("people are asked in three places", () => {
  const gates = stages.flatMap(([name, stage]) => Object.entries<any>(stage.gates ?? {}).map(([gate, { when }]) => [name, gate, when === undefined]))
  expect(gates).toEqual([["agree", "your_yes", true], ["land", "yours_to_decide", false], ["report", "go_live", false]])
})

// The engine's texts are the source, and for the skills that come along also extend/'s. Nobody copies them by hand: this writes them into the box, and
// only what is told, never who does it or with what.
const RENEW = "cd factory && RENEW=1 bun test test/box.test.ts"
test("workers and skills say what the engine says", () => {
  const skills = ["engine/skills", "extend/box/skills"].flatMap(folder => readdirSync(join(root, folder)).map(name => ({ name, from: `${folder}/${name}/SKILL.md` }))), told = [
    ...names("workers").map(name => {
      const path = `packs/daychain/workers/${name}/worker.md`, prompt = read(`engine/src/context/prompts/${name === "foreman" ? "orchestrator" : name}.md`)
      return { path, says: `${/^---\n[\s\S]*?\n---\n/.exec(read(path))![0]}${prompt.trim()}\n\n{{additional_instructions}}\n` }
    }),
    ...skills.map(({ name, from }) => ({ path: `packs/daychain/skills/${name}/SKILL.md`, says: read(from) })),
  ]
  if (process.env["RENEW"]) for (const { path, says } of told) { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), says) }
  const now = (path: string): string | null => { try { return read(path) } catch { return null } }
  expect({ [`say something else than their source. To bring them together: ${RENEW}`]: told.filter(({ path, says }) => now(path) !== says).map(({ path }) => path) }).toEqual({ [`say something else than their source. To bring them together: ${RENEW}`]: [] })
  expect(names("skills")).toEqual(skills.map(({ name }) => name).sort())
})

test("no colleague has the name of another", () => {
  const all = names("workers").flatMap(name => markdown(`workers/${name}/worker.md`).meta["x-daychain"].names)
  expect(new Set(all).size).toBe(all.length)
})

test("the examples in the documentation are valid", () => {
  const kinds: [RegExp, string][] = [[/factory\.yaml$/, "factory"], [/^(\.daychain\/)?imports\//, "import"], [/runners\//, "runner"], [/worker\.md$/, "worker"]]
  const seen = new Set<string>()
  for (const [, path, text] of read("docs/framework.md").matchAll(/```(?:yaml|markdown)\n# (\S+)\n([\s\S]*?)```/g)) {
    const [, kind] = kinds.find(([form]) => form.test(path!))!, header = /^---\n([\s\S]*?)\n---\n/.exec(text!)
    expect(check(`${kind}.schema.json`, Bun.YAML.parse(header ? header[1]! : text!))).toEqual([])
    seen.add(path!)
  }
  expect(seen.size).toBe(5)
})
