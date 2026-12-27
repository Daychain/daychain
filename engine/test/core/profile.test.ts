import { expect, test } from "bun:test"
import { parseProfile, ProfileError } from "../../src/core"
import { recipe } from "./helpers"

const parse = (text: string) => parseProfile(text, "/repo", recipe)
const problems = (text: string): string[] => { try { parse(text) } catch (error) { if (error instanceof ProfileError) return error.problems; throw error } return [] }
const least = "name: Example\ngate: test\nroles:\n  default: [{ harness: pi, model: small }]\n"

test("a short profile gets careful defaults", () => {
  const profile = parse(least)
  expect(profile.repo).toBe("/repo")
  expect(profile.branch).toBe("agents")
  expect(profile.autonomy).toEqual({ intake: "ask", plan: "ask", change: "auto", merge: "auto", publish: "ask", lesson: "auto" })
  expect(profile.paths.locked).toEqual([".daychain/**"])
  expect(profile.roles.reviewer).toEqual([{ harness: "pi", model: "small", effort: "" }])
  expect(profile.roles.senior).toEqual([])
  expect(profile.budgets).toEqual({ dayUsd: 20, taskUsd: 2, attemptMinutes: 30, attemptTurns: 80, dayMinutes: 480 })
  expect(profile.limits.attemptsPerModel).toBe(3)
})

test("the profile stays locked whatever the project lists", () => {
  expect(parse(`${least}paths: { locked: [legal/**] }\n`).paths.locked).toEqual([".daychain/**", "legal/**"])
})

test("every problem is named at once, in plain words", () => {
  const found = problems("name: ''\nrepo: /etc\nbranch: --upload-pack=x\ngate: nothing\nbudgets: { dayUsd: -1, tasks: 3 }\nlimits: { slots: 1.5 }\nautonomy: { merge: sometimes }\npaths: { sensitive: [../x, 3], shared: src }\nroles: { coder: [], boss: [] }\n").join("\n")
  for (const text of ['unknown setting "repo"', "name must", "branch must", "gate must name the check", "budgets.dayUsd", 'unknown setting "tasks"', "limits.slots", "autonomy.merge", "leaves the repository", "must be text", "paths.shared must be a list", "roles.coder must list", 'unknown setting "boss"', "no model for planner"]) expect(found).toContain(text)
})

test("broken YAML, an empty file and odd shapes are errors, not crashes", () => {
  expect(problems("a: [")[0]).toContain("not valid YAML")
  expect(problems("").length).toBeGreaterThan(0)
  expect(problems("- a\n- b")[0]).toContain("must be a set of named values")
  expect(problems(`${least}limits: 3\n`)[0]).toContain("limits must be a set")
  expect(problems(least.replace("{ harness: pi, model: small }", "small"))[0]).toContain("roles.default[0]")
  expect(problems(least.replace("model: small", "model: '--flag'"))[0]).toContain("roles.default[0].model")
})

test("branch names that git or a shell could misread are refused", () => {
  for (const branch of ["a..b", "/a", "a/", "a.lock", "HEAD", "a b", "-x", "a//b", "a/.b"]) expect([branch, problems(`${least}branch: "${branch}"\n`).length]).toEqual([branch, 1])
  expect(parse(`${least}branch: team/agents-2\n`).branch).toBe("team/agents-2")
})

const full = `name: Example
gate: test
judges: same-model
providers:
  here: { speaks: openai, url: "http://localhost:11434/v1", local: true, slots: 2 }
  house: { speaks: anthropic, url: "https://models.example.org", key: HOUSE_KEY }
models:
  here/any-name:33b: { contextTokens: 40000, outputTokens: 2000, pictures: true, price: { fresh: 0, cached: 0, output: 0 } }
roles:
  default: [{ harness: pi, provider: here, model: "any-name:33b" }]
  reviewer: [{ harness: claude, provider: house, model: "@team/new~one", effort: high }]
budgets: { dayMinutes: null }
`

test("providers, facts about models and who may judge are read as they were written", () => {
  const profile = parseProfile(full, "/repo", recipe)
  expect(profile).toMatchObject({ judges: "same-model", budgets: { dayMinutes: null }, providers: { here: { speaks: "openai", local: true, slots: 2 }, house: { key: "HOUSE_KEY" } }, models: { "here/any-name:33b": { contextTokens: 40_000, pictures: true } } })
  expect(profile.roles.coder).toEqual([{ harness: "pi", provider: "here", model: "any-name:33b", effort: "" }])
  expect(profile.roles.reviewer).toEqual([{ harness: "claude", provider: "house", model: "@team/new~one", effort: "high" }])
  const plain = parseProfile(least, "/repo", recipe)
  expect(plain).toMatchObject({ judges: "other-model", providers: {}, models: {} })
  // Which model a program takes is its own choice when nobody names one.
  expect(parseProfile(least.replace("model: small", "effort: low"), "/repo", recipe).roles.coder).toEqual([{ harness: "pi", model: "", effort: "low" }])
})

test("what is wrong with providers and models is told in plain words, and never with a key in it", () => {
  const secret = "sk-ant-REDACTED"
  const cases: [change: (text: string) => string, says: string][] = [
    [text => text.replace("provider: house", "provider: nowhere"), "roles.reviewer[0].provider must name one of the providers: here, house."],
    [text => text.replace("speaks: openai", "speaks: french"), 'providers.here.speaks must be "openai" or "anthropic"'],
    [text => text.replace("http://localhost:11434/v1", "localhost:11434"), "providers.here.url must be an http or https address"],
    [text => text.replace("https://models", "https://me:word@models"), "providers.house.url must be an http or https address"],
    [text => text.replace("HOUSE_KEY", secret), "providers.house.key must be the name of a key, such as MY_PROVIDER_KEY, and never the key."],
    [text => text.replace("slots: 2", "slots: 0"), "providers.here.slots must be a whole number from 1 to 64."],
    [text => text.replace("local: true", "local: yes please"), "providers.here.local must be true or false."],
    [text => text.replace("fresh: 0", "fresh: -1"), "models.here/any-name:33b.price.fresh must be dollars per million tokens, zero or more."],
    [text => text.replace("contextTokens: 40000", "contextTokens: many"), "models.here/any-name:33b.contextTokens must be a whole number"],
    [text => text.replace("judges: same-model", "judges: nobody"), 'judges must be "other-model" or "same-model".'],
    [text => text.replace("dayMinutes: null", "dayMinutes: -5"), "budgets.dayMinutes must be a number from 0 to 100000, or null for no limit."],
    [text => text.replace(', model: "any-name:33b"', ""), "roles.default[0].model must say which model of here it is."],
    [text => text.replace("effort: high", "effort: '--yes'"), "roles.reviewer[0].effort must be a plain name."],
  ]
  for (const [change, says] of cases) {
    const said = problems(change(full)).join("\n")
    expect(said).toContain(says)
    expect(said).not.toContain(secret)
  }
})
