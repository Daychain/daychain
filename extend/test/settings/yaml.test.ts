import { describe, expect, test } from "bun:test"
import { readYaml } from "../../../factory/src/yaml"
import { bodyIn, inHead, valueAt, withBody, withValue } from "../../src/settings/yaml"

const FILE = `# My factory
schemaVersion: "0.2.0"
name: Todo   # the small one
repositories:
  - owner: acme
    name: todo
    x-daychain: { branch: work }
  - { owner: acme, name: shop }
extends: daychain/standard

x-daychain:
  # What it may cost. Agreed with the team.
  budgets: { dayUsd: 5, goalUsd: 8 }
  limits:
    slots: 3 # more is too much for this machine
    diffLines: 400
  manner: >-
    Short words.
    No jokes.
`
/** Every line of the old text that is not named here is still there, in the same order. */
const kept = (made: string, gone: string[] = []): void => { let at = -1; for (const line of FILE.split("\n").filter(line => line.trim() && !gone.some(part => line.includes(part)))) { const next = made.split("\n").indexOf(line, at + 1); expect([line, next > at]).toEqual([line, true]); at = next } }

describe("one value, and no other line", () => {
  test("a number with a note behind it", () => {
    const made = withValue(FILE, ["x-daychain", "limits", "slots"], 4)
    expect(made).toContain("    slots: 4 # more is too much for this machine\n")
    kept(made, ["slots:"])
  })
  test("inside of braces", () => {
    const made = withValue(FILE, ["x-daychain", "budgets", "goalUsd"], 12)
    expect(made).toContain("  budgets: { dayUsd: 5, goalUsd: 12 }\n")
    kept(made, ["budgets:"])
  })
  test("one that was not there, beside others and in a group of its own", () => {
    const made = withValue(FILE, ["x-daychain", "limits", "fixRounds"], 1)
    expect(made).toContain("    diffLines: 400\n    fixRounds: 1\n")
    kept(made)
    const deep = withValue(FILE, ["networkPolicy", "allowedHosts"], ["registry.npmjs.org"])
    expect(valueAt(deep, ["networkPolicy"])).toEqual({ allowedHosts: ["registry.npmjs.org"] })
    kept(deep)
  })
  test("a text over several lines", () => {
    const made = withValue(FILE, ["x-daychain", "manner"], "Plain words.\nNever a joke: not one.")
    expect(valueAt(made, ["x-daychain", "manner"])).toBe("Plain words.\nNever a joke: not one.")
    kept(made, ["manner:", "Short words.", "No jokes."])
  })
  test("in one entry of a list, in both ways to write it", () => {
    const one = withValue(FILE, ["repositories", "0", "x-daychain", "branch"], "agents"), other = withValue(FILE, ["repositories", "1", "x-daychain", "branch"], "agents")
    expect(one).toContain("    x-daychain: { branch: agents }\n")
    expect(other).toContain("  - { owner: acme, name: shop, x-daychain: { branch: agents } }\n")
    kept(one, ["branch: work"]); kept(other, ["name: shop"])
  })
  test("taken out, with a group that would be empty", () => {
    const made = withValue(FILE, ["x-daychain", "limits", "diffLines"], undefined)
    expect(valueAt(made, ["x-daychain", "limits"])).toEqual({ slots: 3 })
    kept(made, ["diffLines"])
    const small = "name: Todo\nx-daychain:\n  budgets:\n    dayUsd: 5\n"
    expect(withValue(small, ["x-daychain", "budgets", "dayUsd"], undefined)).toBe("name: Todo\n")
    expect(withValue(small, ["x-daychain", "limits", "slots"], undefined)).toBe(small)
  })
  test("an empty file, and the same value again", () => {
    expect(withValue("", ["extends"], "daychain/coder")).toBe("extends: daychain/coder\n")
    expect(withValue(FILE, ["x-daychain", "limits", "slots"], 3)).toBe(FILE)
  })
})

test("a note that would be lost stops it, with the line", () => {
  const text = "x-daychain:\n  budgets: {\n    dayUsd: 5, # agreed\n    goalUsd: 8 }\n"
  expect(() => withValue(text, ["x-daychain", "budgets", "goalUsd"], 9)).toThrow("note between the parts")
  const above = "a:\n  # why it is two\n  b: 2\n  c: 3\n"
  expect(withValue(above, ["a", "b"], 5)).toBe("a:\n  # why it is two\n  b: 5\n  c: 3\n")
  expect(() => withValue(above, ["a"], 5 as never)).toThrow("note")
})

test("whatever is changed, everything else reads the same", () => {
  const values: unknown[] = [0, -1.5, "yes", "null", "a: b # c", "", "x\ny", "\"", "it's", ["a", "b c"], [], {}, { "a.b/c": { d: [1, { e: "f" }] } }, true, "ünï", " lead", "tail ", "a\n\nb\n"]
  const paths = [["name"], ["x-daychain", "budgets", "dayUsd"], ["x-daychain", "limits", "slots"], ["x-daychain", "manner"], ["x-daychain", "new", "one"], ["repositories", "0", "name"], ["repositories", "1", "x-daychain", "publishing"], ["fresh"]]
  for (const path of paths) for (const value of values) {
    const made = withValue(FILE, path, value as never), all = readYaml(made).value as Record<string, unknown>, back = withValue(made, path, valueAt(FILE, path) as never)
    expect([path, valueAt(made, path)]).toEqual([path, value])
    expect(Object.keys(all).filter(key => key !== path[0]).map(key => all[key])).toEqual(Object.entries(readYaml(FILE).value as object).filter(([key]) => key !== path[0]).map(([, item]) => item))
    expect(readYaml(back).value).toEqual(readYaml(FILE).value)
  }
})

test("a header and a text under it", () => {
  const file = "---\nextends: daychain/coder\n---\nPrices with tax.\n"
  expect(inHead(file, head => withValue(head, ["model"], "sonnet"))).toBe("---\nextends: daychain/coder\nmodel: sonnet\n---\nPrices with tax.\n")
  expect(withBody(file, "Say it short.")).toBe("---\nextends: daychain/coder\n---\nSay it short.\n")
  expect(bodyIn(file)).toBe("Prices with tax.")
  expect(withBody(file, "")).toBe("---\nextends: daychain/coder\n---\n")
})
