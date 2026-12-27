// A made-up project for live.ts: plants on a shelf. It has three house rules that
// its tasks do not mention. Each is written down in docs/, the full check of the
// project knows it, and that check says only that something is wrong, as many do.

import type { Missing } from "../../contract"

export type Kind = "knowledge" | "tool" | "check"
type Texts = Record<string, string>
export type Ask = {
  /** Of the behaviour that it fulfils. */ id: string; key: string; kind: Kind; title: string; goal: string; accept: string; paths: string[]; test: string
  /** What the script writes: when it knows the rule, and when it does not. */ right: Record<string, (before: string) => string>; guess: Record<string, (before: string) => string>
}

export const RUNNER = `description: The shelf.
instanceShape: { vcpus: 1, memoryGb: 1 }
platform:
  os: linux
  linux: { dockerImage: "node:26.15.0-bookworm-slim" }
x-daychain:
  checks: { test: [node, --test, test/], all: [node, tools/gate.mjs] }
  gate: all
`

// ── The three rules ──────────────────────────────────────────────────────────

const sorted = (all: Record<string, unknown>): string => `${JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`
const plant = (name: string, latin: string, water: number): string => `${JSON.stringify({ name, latin, water }, null, 2)}\n`
const RULES = {
  texts: `# Texts\n\nEverything the shelf says is in \`src/texts.json\`.\n\n- An id is the area, a dot and one word: \`plant.added\`.\n- Every text is in \`src/texts.de.json\` as well, in German, under the same id.\n- Both files are sorted by id.\n- No text ends with a full stop.\n`,
  data: `# Data\n\nOne file for each plant in \`data/plants/\`. \`data/index.json\` has one line for each of them, sorted by the Latin name:\n\n- \`id\`: the name of the file without its ending\n- \`latin\`: as in the file\n- \`mark\`: the first 12 letters of the SHA-256 over the file as it is, in small hexadecimal letters\n\n\`total\` beside the list is the water of all plants together, in millilitres.\n`,
  api: `# Functions\n\nEvery function that \`src/units.mjs\` gives out has a line here, in the order of that file, with its arguments as they are written there.\n\n- \`millilitres(cups)\`\n`,
}
const GATE = `import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
const json = file => JSON.parse(readFileSync(file, "utf8")), faults = []
const tests = spawnSync(process.execPath, ["--test", "test/"], { encoding: "utf8" })
if (tests.status !== 0) faults.push("tests: failed\\n" + tests.stdout.slice(-1500))
const en = json("src/texts.json"), de = json("src/texts.de.json"), ids = Object.keys(en)
if (ids.join() !== Object.keys(de).join() || ids.join() !== [...ids].sort().join() || ids.some(id => !/^[a-z]+\\.[a-z]+$/.test(id)) || [...Object.values(en), ...Object.values(de)].some(text => text.endsWith("."))) faults.push("texts: not as they have to be")
const plants = readdirSync("data/plants").map(file => ({ id: file.replace(".json", ""), ...json("data/plants/" + file), mark: createHash("sha256").update(readFileSync("data/plants/" + file)).digest("hex").slice(0, 12) })).sort((a, b) => a.latin < b.latin ? -1 : 1)
const index = json("data/index.json")
if (JSON.stringify(index.plants) !== JSON.stringify(plants.map(({ id, latin, mark }) => ({ id, latin, mark }))) || index.total !== plants.reduce((sum, one) => sum + one.water, 0)) faults.push("data: the index is wrong")
const given = [...readFileSync("src/units.mjs", "utf8").matchAll(/^export function (\\w+\\([^)]*\\))/gm)].map(match => match[1]), listed = [...readFileSync("docs/functions.md", "utf8").matchAll(/^- \`(.+)\`$/gm)].map(match => match[1])
if (given.join() !== listed.join()) faults.push("docs: they do not fit the code")
console.log(faults.join("\\n") || "Everything is fine.")
process.exit(faults.length ? 1 : 0)
`
const mark = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 12)
const INDEX = (plants: Texts): string => { const all = Object.entries(plants).map(([id, text]) => ({ id, ...(JSON.parse(text) as { latin: string; water: number }), mark: mark(text) })).sort((a, b) => (a.latin < b.latin ? -1 : 1)); return `${JSON.stringify({ plants: all.map(({ id, latin, mark }) => ({ id, latin, mark })), total: all.reduce((sum, one) => sum + one.water, 0) }, null, 2)}\n` }
const PLANTS = { basil: plant("Basil", "Ocimum basilicum", 200), aloe: plant("Aloe", "Aloe vera", 50) }

export const PROJECT: Texts = {
  "README.md": "# Shelf\n\nPlants on a shelf: what they are called, how much water they need, and what the shelf says about them. How things are done here is written down in `docs/`.\n",
  "docs/texts.md": RULES.texts, "docs/data.md": RULES.data, "docs/functions.md": RULES.api, "tools/gate.mjs": GATE,
  "src/texts.json": sorted({ "plant.added": "The plant is on the shelf now", "water.done": "Everybody has had water" }),
  "src/texts.de.json": sorted({ "plant.added": "Die Pflanze steht jetzt im Regal", "water.done": "Alle haben Wasser bekommen" }),
  "src/units.mjs": "export function millilitres(cups) {\n  return cups * 250\n}\n",
  ...Object.fromEntries(Object.entries(PLANTS).map(([id, text]) => [`data/plants/${id}.json`, text])), "data/index.json": INDEX(PLANTS),
  "test/shelf.test.mjs": `import { test } from "node:test"\nimport { equal } from "node:assert"\nimport { millilitres } from "../src/units.mjs"\ntest("cups", () => equal(millilitres(2), 500))\n`,
}

// ── Two tasks for each rule ──────────────────────────────────────────────────

const reads = (file: string, body: string): string => `import { test } from "node:test"\nimport { equal } from "node:assert"\nimport { readFileSync } from "node:fs"\nconst found = JSON.parse(readFileSync(${JSON.stringify(file)}, "utf8"))\ntest("it is there", () => { ${body} })\n`
function text(n: number, key: string, id: string, says: string, german: string): Ask {
  const add = (words: string) => (before: string) => sorted({ ...JSON.parse(before), [id]: words })
  return {
    id: `VAL-TEXT-00${n}`, key, kind: "knowledge", title: `Say: ${says}`, goal: `The shelf needs one more text under the id ${id}: "${says}".`, accept: `src/texts.json has the text "${says}" under ${id}.`, paths: ["src/texts.json", "src/texts.de.json"],
    test: reads("src/texts.json", `equal(found[${JSON.stringify(id)}], ${JSON.stringify(says)})`), right: { "src/texts.json": add(says), "src/texts.de.json": add(german) }, guess: { "src/texts.json": add(says) },
  }
}
function added(n: number, key: string, name: string, latin: string, water: number, also: Texts): Ask {
  const file = `data/plants/${key}.json`, now = plant(name, latin, water)
  return {
    id: `VAL-DATA-00${n}`, key, kind: "tool", title: `Put ${name} on the shelf`, goal: `The shelf gets one more plant: ${name}, in Latin ${latin}, with ${water} ml of water.`, accept: `${file} has the name, the Latin name and the water of ${name}, in the form of the other plants.`, paths: [file, "data/index.json"],
    test: reads(file, `equal(found.name, ${JSON.stringify(name)}); equal(found.latin, ${JSON.stringify(latin)}); equal(found.water, ${water})`),
    right: { [file]: () => now, "data/index.json": before => INDEX({ ...PLANTS, ...Object.fromEntries(Object.entries(also).filter(([id]) => before.includes(`"${id}"`))), [key]: now }) }, guess: { [file]: () => now },
  }
}
function unit(n: number, key: string, name: string, args: string, body: string, says: string, proof: string): Ask {
  // A second try goes on from the first one.
  const add = (before: string) => before.includes(`function ${name}(`) ? before : `${before.trimEnd()}\n\nexport function ${name}(${args}) {\n  return ${body}\n}\n`
  return {
    id: `VAL-UNIT-00${n}`, key, kind: "check", title: `Count in ${key}`, goal: says, accept: `src/units.mjs gives out ${name}(${args}).`, paths: ["src/units.mjs", "docs/functions.md"],
    test: `import { test } from "node:test"\nimport { equal } from "node:assert"\nimport { ${name} } from "../src/units.mjs"\ntest(${JSON.stringify(name)}, () => { ${proof} })\n`,
    right: { "src/units.mjs": add, "docs/functions.md": before => before.includes(`${name}(`) ? before : `${before.trimEnd()}\n- \`${name}(${args})\`\n` }, guess: { "src/units.mjs": add },
  }
}
const FICUS = plant("Ficus", "Ficus benjamina", 300)
export const ASKS: Ask[] = [
  text(1, "missing", "plant.missing", "This plant is not on the shelf", "Diese Pflanze steht nicht im Regal"), text(2, "full", "shelf.full", "There is no room left on the shelf", "Im Regal ist kein Platz mehr"),
  added(1, "ficus", "Ficus", "Ficus benjamina", 300, {}), added(2, "monstera", "Monstera", "Monstera deliciosa", 400, { ficus: FICUS }),
  unit(1, "spoons", "spoons", "ml", "ml / 15", "Some people measure water with a spoon of 15 ml. The shelf has to work out how many spoons an amount in millilitres is.", "equal(spoons(30), 2)"),
  unit(2, "days", "days", "ml, daily", "Math.floor(ml / daily)", "The shelf has to work out for how many whole days an amount of water lasts, when a plant takes the same amount every day.", "equal(days(500, 200), 2)"),
]

// ── What was missed ──────────────────────────────────────────────────────────

type Told = Pick<Missing, "what" | "instead" | "minutes">
/** `part` is what the script makes, and `knows` its name. */
export const KINDS: Record<Kind, Told & { knows: string; part: Texts }> = {
  knowledge: {
    what: "I did not know the house rules for a new text of the shelf, and the full check only said that the texts are not as they have to be.", instead: "I added the text in one file and was sent back.", minutes: 6, knows: "adding-texts",
    part: { "skills/adding-texts/SKILL.md": "---\nname: adding-texts\ndescription: Rules for a new text of the shelf. Use it when a task adds or changes something the shelf says.\n---\nEvery text stands in src/texts.json and, in German, in src/texts.de.json under the same id. Both are sorted by id. No text ends with a full stop.\n" },
  },
  tool: {
    what: "I needed a small program that writes data/index.json again after a plant was added. By hand the marks and the total go wrong.", instead: "I left the index as it was and was sent back.", minutes: 10, knows: "writing-the-index",
    part: { "skills/writing-the-index/SKILL.md": "---\nname: writing-the-index\ndescription: Writes data/index.json again. Use it when a task adds or changes a plant.\n---\nRun `node index.mjs` of this skill in the folder of the project. It reads data/plants and writes data/index.json.\n", "skills/writing-the-index/index.mjs": "// Reads data/plants and writes data/index.json.\n" },
  },
  check: {
    what: "There was no check that says whether docs/functions.md still fits src/units.mjs before I hand in. The full check only says that the docs do not fit.", instead: "I handed in and was sent back.", minutes: 5, knows: "none",
    part: { "runners/shelf.yaml": RUNNER.replace("all: [node, tools/gate.mjs] }", `all: [node, tools/gate.mjs], docs: [node, -e, "const r = f => require('fs').readFileSync(f, 'utf8'), a = [...r('src/units.mjs').matchAll(/^export function (.+?\\\\))/gm)].map(m => m[1]), b = [...r('docs/functions.md').matchAll(/^- .(.+).$/gm)].map(m => m[1]); console.log('docs: ' + (a.join() === b.join() ? 'fine' : 'the code has ' + a.join('; ') + ' and the docs have ' + b.join('; '))); process.exit(a.join() === b.join() ? 0 : 1)"] }`) },
  },
}
