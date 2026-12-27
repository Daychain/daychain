import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "bun:test"
import { EVENT_TYPES } from "../contract"
import { changesElsewhere, made } from "../operations/lists"
import { alsoNeeded } from "../operations/needs"
import { tools } from "../operations/tools"
import { isName, needs } from "../operations"

const root = join(import.meta.dir, "../..")
for (const [name, { file, text }] of Object.entries(made)) test(`${file} has the present list "${name}"`, () => {
  const path = join(root, file), page = readFileSync(path, "utf8"), begin = `<!-- made: ${name} -->`, end = `<!-- end: ${name} -->`
  const from = page.indexOf(begin), to = page.indexOf(end)
  expect(from).toBeGreaterThan(-1)
  expect(to).toBeGreaterThan(from)
  const next = `${page.slice(0, from + begin.length)}\n${text()}\n${page.slice(to)}`
  if (process.env.RENEW) writeFileSync(path, next)
  else expect(page).toBe(next)
})

test("the documents name only operations and tools that exist", () => {
  const areas = new Set(["goals", "tasks", "work", "calls", "events", "programs", "asks", "webhooks", "files", "factory", "questions", "projects", "changes", "merges", "jobs", "operations", "secrets", "proofs", "releases", "limits", "messages", "agents"])
  const page = readFileSync(join(root, "docs/api.md"), "utf8")
  for (const text of [page, changesElsewhere()]) {
    const found = [...text.matchAll(/`([a-z]+\.[a-z_]+)`/g)].map(match => match[1]!).filter(name => areas.has(name.split(".")[0]!))
    expect(found.filter(name => !isName(name) && !Object.hasOwn(needs, name) && !/\.(ts|md|db|json|test|dayUsd)$/.test(name))).toEqual([])
  }
  expect(tools.filter(tool => !page.includes(`\`${tool.name}\``)).map(tool => tool.name)).toEqual([])
})

test("what other folders still have to change is listed whole", () => {
  const list = changesElsewhere()
  expect(Object.entries(needs).filter(([id, need]) => !need.done && !list.includes(`| \`${id}\` |`)).map(([id]) => id)).toEqual([])
  expect(alsoNeeded.filter(({ what }) => !list.includes(what.replaceAll("|", "\\|"))).map(({ what }) => what)).toEqual([])
})

/** The names that a page gives to calls: `area.verb`, and `.verb` behind one of them for the same area. */
const namesIn = (text: string): string[] => { let area = ""; return [...text.matchAll(/`([a-z]*)\.([a-z_]+)`(?=[^`]*)/g)].flatMap(([, own, verb]) => { if (own) area = own; return area ? [`${area}.${verb}`] : [] }) }
test("what the pages about going live and about improvements call by name is in the catalogue under that name", () => {
  const read = (file: string): string => readFileSync(join(root, file), "utf8"), live = read("docs/live.md"), product = read("docs/product.md")
  const section = live.slice(live.indexOf("**api/**"), live.indexOf("**server/**")), rows = section.split("\n").filter(line => /operations\/(changed|places)\.ts/.test(line)), wanted = rows.flatMap(line => {
    // In the row of a new file a word alone belongs to the area before it.
    let area = ""
    return [...line.matchAll(/`([a-z]+)\.([a-z_]+)`|`([a-z_]+)`/g)].flatMap(([, own, verb, alone]) => { if (own) { area = own; return [`${own}.${verb}`] } return alone && area && line.includes("places.ts") ? [`${area}.${alone}`] : [] })
  }).filter(name => /^(releases|places|domains|copies)\./.test(name))
  expect(wanted.length).toBeGreaterThan(18)
  expect(wanted.filter(name => !isName(name))).toEqual([])
  const events = [...section.split("\n").find(line => line.startsWith("| `contract.ts`"))!.matchAll(/`([a-z]+\.[a-z_]+)`/g)].map(([, type]) => type!).filter(type => type !== "contract.ts")
  expect(events.length).toBeGreaterThan(3)
  expect(events.filter(type => !(EVENT_TYPES as readonly string[]).includes(type))).toEqual([])
  const table = product.split("\n").filter(line => /^\| .*`lessons\.\*`|^\| \| `improvements\.list`|`issues\.preview`/.test(line)), better = table.flatMap(line => namesIn(line.split("|").slice(line.includes("lessons.*") ? 1 : 2, line.includes("lessons.*") ? 2 : 4).join("|"))).map(name => (table[0]!.includes(name.split(".")[1]!) && /\.(propose|adopt|measure|retire)$/.test(name) ? name.replace("improvements.", "lessons.") : name))
  expect(better.length).toBeGreaterThan(12)
  expect(better.filter(name => !isName(name))).toEqual([])
})
