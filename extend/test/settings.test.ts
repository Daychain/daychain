// The map of settings against what the resolver really does. A setting that is
// added there, renamed there or no longer true here fails one of these.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Resolution, Setting as Resolved, Value } from "../../factory/src/contract"
import { extras } from "../../factory/src/extras"
import { box, protections, resolve } from "../../factory/src/index"
import { parseConfig } from "../../server/src/config"
import { later } from "../../factory/src/about"
import { guardsOf, pages, type Setting, settingOf, settings } from "../settings"
import { why } from "../src/settings/explain"

/** Uses as many settings as one factory can. Everything in it is made up. */
const FACTORY = `schemaVersion: "0.2.0"
name: Todo
description: A small shop.
repositories:
  - owner: acme
    name: todo
    x-daychain: { branch: work, paths: { locked: ["infra/**"] } }
extends: daychain/standard
blueprint: { extends: daychain/way }
secrets: [SHOP_TEST_KEY]
workerDefaults:
  model: here/qwen3-coder
  runner: daychain/node
  mcpServers: { linear: { url: "https://mcp.linear.app/mcp" } }
cloudProviders: { aws: { roleArn: "arn:aws:iam::123456789012:role/shop" } }
scorerDefaults: { model: here/qwen3-coder }
networkPolicy: { allowedHosts: [registry.npmjs.org] }
integrations: [{ type: github }]
mcpServers:
  linear: { url: "https://mcp.linear.app/mcp" }
x-daychain:
  judges: same-model
  manner: Short.
  brand: { accent: "#1f6feb" }
  panels: [{ name: open, title: Open, ask: tasks, show: list }]
  providers:
    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }
  models:
    here/qwen3-coder: { contextTokens: 64000 }
`
const CODER = `---
extends: daychain/coder
mcpServers: { linear: { url: "https://mcp.linear.app/mcp" } }
requiredRepos: [{ owner: acme, name: todo }]
x-daychain: { names: [Kim], ladder: [here/qwen3-max] }
---
Prices are always shown with tax.
`

const REVIEWER = `---
extends: daychain/reviewer
runner: daychain/python
---
`

let root = "", bare: Resolution, rich: Resolution
async function made(name: string, files: Record<string, string>): Promise<Resolution> {
  const tree = join(root, name, "todo/.daychain"), home = join(root, name, "home")
  mkdirSync(join(root, name, "todo/.git"), { recursive: true })
  mkdirSync(home, { recursive: true })
  const all = { "imports/daychain.yaml": `source: daychain/daychain@${box.ref}\npath: ${box.path}\nbundles: [standard]\n`, "daychain.lock.json": JSON.stringify({ version: 1, daychain: "0.1.0", sources: [{ ...box, alias: "daychain" }], ejected: [] }), ...files }
  for (const [path, text] of Object.entries(all)) { mkdirSync(join(tree, path, ".."), { recursive: true }); writeFileSync(join(tree, path), text) }
  return resolve({ tree, home })
}
const errors = (from: Resolution): string[] => from.problems.filter(item => item.level === "error").map(item => `${item.file}:${item.line} ${item.what}. ${item.fix}`)

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "daychain-extend-"))
  rich = await made("rich", { "factory.yaml": FACTORY, "workers/@daychain/coder/worker.md": CODER, "workers/@daychain/reviewer/worker.md": REVIEWER })
  // Says as little as possible, so what counts is what Daychain itself says.
  bare = await made("bare", { "factory.yaml": FACTORY.replace(/^x-daychain:[\s\S]*/m, "").replace(/ {4}x-daychain:.*\n/, "").replace("model: here/qwen3-coder", "harness: { type: claude-code, model: sonnet }") })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const byKey = new Map(settings.map(item => [item.key, item]))
const all = (): Resolved[] => [...rich.settings, ...bare.settings]

describe("every setting", () => {
  test("is there once, on a page that exists", () => {
    expect(byKey.size).toBe(settings.length)
    for (const item of settings) expect(Object.keys(pages)).toContain(item.page)
    for (const page of Object.keys(pages)) expect(settings.some(item => item.page === page)).toBe(true)
  })

  test("has short plain words", () => {
    const wrong = settings.flatMap(({ key, title, says, does, but, words }) => [
      ...(title.length > 48 || /[.!]$/.test(title) ? [`${key}: title`] : []),
      ...[says, does, ...(but ? [but] : [])].flatMap(text => (text.length > 230 || !/[.?]$/.test(text) || !/^[A-Z0-9]/.test(text) ? [`${key}: ${text}`] : [])),
      ...(/\b(diff|merge|commit|repository|harness|token|MCP|OAuth|schema|blueprint|PR)\b/.test(`${title} ${says} ${does}`) && !/"/.test(says) ? [`${key}: a word that only programmers know`] : []),
      ...(words.trim() ? [] : [`${key}: words`]),
    ])
    expect(wrong).toEqual([])
  })

  test("says what is wrong when it works only in part", () => {
    expect(settings.filter(item => item.state === "partly" && !item.but).map(item => item.key)).toEqual([])
  })

  test("has a standard value that it can hold", () => {
    const fits = ({ holds, standard }: Setting): boolean => {
      if (standard === null) return true
      if ("least" in holds) return typeof standard === "number" && standard >= holds.least && standard <= (holds.most ?? Infinity)
      if (holds.is === "choice") return typeof standard === "string" && standard in holds.options
      if (holds.is === "switch") return typeof standard === "boolean"
      if (holds.is === "text" || holds.is === "folder") return typeof standard === "string"
      return typeof standard === "object"
    }
    expect(settings.filter(item => !fits(item)).map(item => item.key)).toEqual([])
  })
})

describe("the resolver", () => {
  test("reads both made-up factories", () => {
    expect(errors(rich)).toEqual([])
    expect(errors(bare)).toEqual([])
    expect(rich.settings.length).toBeGreaterThan(50)
  })

  test("writes no key that the map does not know", () => {
    expect([...new Set(all().filter(item => !settingOf(item.key)).map(item => item.key))]).toEqual([])
  })

  test("follows what the map says it follows", () => {
    // What the resolver calls followed is at least partly so here, and the other way round. "partly" is where some of them count and some do not.
    const wrong = all().filter(item => { const said = settingOf(item.key)!.state; return said !== "partly" && (said === "followed") !== item.followed })
    expect([...new Set(wrong.map(item => `${item.key}: ${item.followed}`))]).toEqual([])
  })

  test("starts with the values that the map calls standard", () => {
    const same = (a: Value, b: Value): boolean => JSON.stringify(a) === JSON.stringify(b)
    const wrong = bare.settings.flatMap(item => {
      const known = byKey.get(item.key), first = item.under.at(-1) ?? item
      return known && known.standard !== null && (first.origin.layer === "daychain" || first.origin.alias === "daychain") && !same(first.value, known.standard) ? [`${item.key}: ${JSON.stringify(first.value)}`] : []
    })
    expect(wrong).toEqual([])
    expect(bare.settings.filter(item => byKey.get(item.key)?.standard != null).length).toBeGreaterThan(25)
    const standard = Bun.YAML.parse(readFileSync(join(import.meta.dir, "../../packs/daychain/settings/standard.yaml"), "utf8")) as { "x-daychain": Record<string, Value | Record<string, Value>> }
    for (const group of ["budgets", "limits", "routing", "autonomy", "paths"]) for (const [key, value] of Object.entries(standard["x-daychain"][group] as Record<string, Value>)) expect([`${group}.${key}`, byKey.get(`${group}.${key}`)?.standard as Value]).toEqual([`${group}.${key}`, value])
  })

  test("takes nothing under x-daychain that the map does not have", () => {
    const { factory, repository, runner, worker } = extras.$defs as unknown as Record<string, { properties: Record<string, { properties?: Record<string, unknown> }> }>
    const missing: string[] = []
    const want = (key: string): void => { if (!settingOf(key)) missing.push(key) }
    for (const [key, { properties }] of Object.entries(factory!.properties)) {
      if (["budgets", "limits", "routing", "autonomy", "paths", "enforced", "talk"].includes(key)) for (const name of Object.keys(properties!)) { if (name !== "off") want(`${key}.${name}`) }
      else if (key === "skills") for (const name of Object.keys(properties!)) want(name === "off" ? "skills/style/on" : `skills/style/${name}`)
      else want(key === "providers" ? "providers.here" : key === "models" ? "models.here/one" : key)
    }
    for (const key of Object.keys(repository!.properties)) want(key === "paths" ? "acme/shop/paths.locked" : `acme/shop/${key}`)
    for (const key of Object.keys(runner!.properties)) want(key === "checks" ? "acme/shop/checks/test" : key === "limits" ? "acme/shop/limits.minutes" : `acme/shop/${key}`)
    for (const key of Object.keys(worker!.properties)) want(`workers/coder/${key}`)
    expect(missing).toEqual([])
  })

  test("says why, for everything in the files that is not followed, and the same as the resolver", () => {
    const files = ["factory", "repository", "runner", "worker", "blueprint", "skill"], there = settings.filter(item => files.includes(item.lives.in))
    expect(there.filter(item => item.state !== "followed" && !why(item)).map(item => item.key)).toEqual([])
    expect(there.filter(item => item.state === "followed" && later(item.key)).map(item => item.key)).toEqual([])
  })

  test("has a place in the map for every protection", () => {
    const guarded = new Set<string>(settings.flatMap(guardsOf))
    expect(Object.keys(protections).filter(key => !guarded.has(key))).toEqual([])
  })
})

describe("the service", () => {
  test("knows exactly the settings that the map says it knows", () => {
    const now = settings.filter(item => item.lives.in === "service" && item.state !== "new" && item.state !== "read").map(item => item.lives.at).sort()
    let said = ""
    try { parseConfig({ nothing: 1 }) } catch (error) { said = (error as Error).message }
    expect(said.split("Allowed: ")[1]?.replace(/\.$/, "").split(", ").sort()).toEqual(now)
  })
})

test("finds the entry of a real key", () => {
  const found = (key: string): string | undefined => settingOf(key)?.key
  expect(found("workers/@daychain/coder/runner")).toBe("workers/<worker>/runner")
  expect(found("gitlab.com:acme/shop/checks/unit/fast")).toBe("<project>/checks/<check>")
  expect(found("models.gateway/house-coder")).toBe("models.<model>")
  expect(found("connectors/linear/limits.dayUsd")).toBe("connectors/<connector>/limits.dayUsd")
  expect(found("budgets.weekUsd")).toBeUndefined()
})
