// @vitest-environment node
// The page about the app names operations of the service. This holds it against the catalogue, so that nobody builds
// on a name that is not there, or draws something that the factory cannot do yet.

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { all, isBuilt, isName, needs, operation } from "../../api/operations"
import { TABLE } from "../src/calls/table"
import { tableText } from "./operations"

const PAGES = ["product.md"]
const AREAS = new Set([...all.map(([name]) => name), ...Object.keys(needs)].map((name) => name.split(".")[0]))
/** A name of a file looks the same. */
const FILE = /\.(?:md|css|ts|tsx|json|yaml|db)$/

/** Every operation that a page names, with what the line says of it. */
function named(page: string): { name: string; at: string; says: "today" | "waits" | null }[] {
  const lines = readFileSync(join(import.meta.dirname, "../../docs", page), "utf8").split("\n")
  // What a table proposes as new names is no promise that they are there.
  const proposed = lines.findIndex((line) => line.startsWith("| Now | Becomes |"))
  const until = lines.findIndex((line, i) => i > proposed && !line.startsWith("|"))
  return lines.flatMap((line, i) => {
    if (proposed >= 0 && i >= proposed && i < until) return []
    // "Today: … Waits: …", for as long as the line goes on. "Missing" says nothing about what is built.
    const parts = line.split(/(\*?Today\*?[:,]|\*?Waits\*?:|\*?Missing\*?:|\bUntil then\b)/)
    let says: "today" | "waits" | null = null
    return parts.flatMap((part) => {
      if (/^\*?Today|^Until then/.test(part)) says = "today"
      else if (/^\*?Waits/.test(part)) says = "waits"
      else if (/^\*?Missing/.test(part)) says = null
      return [...part.matchAll(/`([a-z]+\.[a-z_-]+)`/g)].flatMap(([, name = ""]) => (AREAS.has(name.split(".")[0]!) && !FILE.test(name) ? [{ name, at: `${page}:${i + 1}`, says }] : []))
    })
  })
}

describe("what the pages name", () => {
  const every = PAGES.flatMap(named)

  it("is in the catalogue", () => {
    expect(every.length).toBeGreaterThan(200)
    expect(every.filter(({ name }) => !isName(name) && !Object.hasOwn(needs, name)).map(({ name, at }) => `${name} at ${at}`)).toEqual([])
  })

  it("works today where they say today, and waits where they say so", () => {
    const wrong = every.flatMap(({ name, at, says }) => (!says || !isName(name) || isBuilt(operation(name)) === (says === "today") ? [] : [`${name} at ${at}: the page says ${says}`]))
    expect(wrong).toEqual([])
  })
})

describe("the table of the app", () => {
  it("is the one that the catalogue gives", () => {
    // Otherwise: bun dev/operations.ts
    expect(readFileSync(join(import.meta.dirname, "../src/calls/table.ts"), "utf8")).toBe(tableText())
    expect(Object.keys(TABLE).filter((name) => !isName(name))).toEqual([])
  })
})
