// Looks at real public plugins at fixed commits and compares with proof.json, which
// a person has checked against the files. It needs the internet and runs nothing of
// what it fetches:  bun extend/plugins/tools/prove.ts [--write]
// With --write it writes what it sees. Look at the difference before you keep it.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { apply, box, resolve } from "../../../factory/src/index"
import type { Offer, Role, Where } from "../../contract"
import { readEntry } from "../../src/connect/entry"
import { add } from "../add"
import { look } from "../look"
import { JUDGES, MAKERS } from "../skill"

const FILE = join(import.meta.dir, "proof.json")
/** Of six harnesses, and one for each thing that can go wrong. */
const SOURCES: [harness: string, address: string, ref: string, path?: string][] = [
  ["Claude Code", "obra/superpowers", "522986dabe61efd8bee711a6ffe30df679cf6195"],
  ["Claude Code", "anthropics/claude-plugins-official", "c9308d8f85c0dd11919e9c9620743e5246980241"],
  ["Claude Code", "anthropics/claude-plugins-official", "c9308d8f85c0dd11919e9c9620743e5246980241", "plugins/commit-commands"],
  ["Claude Code", "anthropics/claude-plugins-official", "c9308d8f85c0dd11919e9c9620743e5246980241", "plugins/pr-review-toolkit"],
  ["Claude Code", "anthropics/claude-plugins-official", "c9308d8f85c0dd11919e9c9620743e5246980241", "plugins/claude-security"],
  ["Claude Code", "anthropics/claude-plugins-official", "c9308d8f85c0dd11919e9c9620743e5246980241", "external_plugins/github"],
  ["Codex", "openai/plugins", "e9ae26d8afef9899c8e7cf6b3d50b1755d337cf3", "plugins/vercel"],
  ["Codex", "openai/plugins", "e9ae26d8afef9899c8e7cf6b3d50b1755d337cf3", "plugins/codex-security"],
  ["Agent Plugins", "cloudflare/skills", "632f781b4a1f889050af7dbf70e83375135ba1ad"],
  ["Droid", "Factory-AI/factory-plugins", "6be7ba1c254be102777bbb770143cd7ccce77018", "plugins/droid-control"],
  ["DeepSeek Harness", "jojo-adam/dsh-git-workflow", "2eae6dff7d58caf6b76bce5c418bde973dc611c2"],
  ["DeepSeek Harness", "renorai/dsh-renor", "1c72608b3314e05cec82c85c7130f2f6dcd11f1b"],
  ["DeepSeek Harness", "yzm889/tianzheng-ai-plugin", "16b8fbf4e37185eda51f0032f7edf3f6f166cc06"],
  ["DeepSeek Harness", "a895047059/dsh-stack-diagram", "677d29257c3249630185e9f5111794a1b2c31e11"],
  ["Pi", "badlogic/pi-skills", "90bb51cae36515a648515b633a81c0c6efc8c74d"],
  ["Skills", "anthropics/skills", "719bc4d770751e89b8937629f83a2f87bcdef070"],
  ["Skills", "trailofbits/skills", "c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5", "plugins/modern-python"],
]

type Seen = { harness: string; at: string; format: string; fits: string; licence: string | null; skills: string[]; fromCommands: string[]; workers: string[]; connectors: string[]; keys: string[]; left: string[]; holds: number; /** Those who got a skill after everything was added, and whether the factory was still ready. */ added: string }

function factory(): { where: Where; end(): void } {
  const base = mkdtempSync(join(tmpdir(), "daychain-prove-")), where = { tree: join(base, "todo/.daychain"), home: join(base, "home") }
  mkdirSync(join(base, "todo/.git"), { recursive: true }); mkdirSync(where.home)
  const files = {
    "factory.yaml": 'schemaVersion: "0.2.0"\nname: Todo\nrepositories:\n  - { owner: acme, name: todo }\nextends: daychain/standard\nblueprint: { extends: daychain/way }\nworkerDefaults:\n  model: here/qwen3-coder\n  runner: daychain/node\nx-daychain:\n  judges: same-model\n  providers:\n    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }\n',
    "imports/daychain.yaml": `source: daychain/daychain@${box.ref}\npath: ${box.path}\nbundles: [standard]\n`, "daychain.lock.json": JSON.stringify({ version: 1, daychain: "0.1.0", sources: [{ ...box, alias: "daychain" }], ejected: [] }),
  }
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(where.tree, path)), { recursive: true }); writeFileSync(join(where.tree, path), text) }
  return { where, end: () => rmSync(base, { recursive: true, force: true }) }
}

/** Everything of it goes into a new factory at once. Makers have to get the skills, judges none, and nothing may break or ask for more. */
async function intoFactory(offer: Offer): Promise<string> {
  const parts = offer.parts.filter(part => part.kind === "skill" || part.kind === "worker").map(part => `${part.kind}/${part.name}`)
  if (!parts.length) return "nothing to add"
  const { where, end } = factory()
  try {
    const before = await resolve(where), change = await add(where, offer, { parts })
    if (!change.ok) return `refused: ${change.problems[0]!.what}`
    const now = await apply(where, change.value)
    if (!now.ok) return `not written: ${now.problems[0]!.what}`
    const names = new Set(offer.parts.flatMap(part => (part.kind === "skill" ? [part.name] : []))), has = (role: Role): number => now.value.asked!.crew[role].skills.filter(skill => names.has(skill.name)).length
    const same = JSON.stringify(now.value.asks.map(ask => ask.key)) === JSON.stringify(before.asks.map(ask => ask.key)), errors = now.value.problems.filter(item => item.level === "error").length
    return `${MAKERS.every(role => has(role) === names.size) ? "all makers" : "not all makers"}, ${JUDGES.every(role => has(role) === 0) ? "no judge" : "a judge"}, ${same ? "no new question" : "a new question"}, ${errors ? `${errors} errors` : "no error"}`
  } finally { end() }
}

const seen: Seen[] = []
for (const [harness, address, ref, path = ""] of SOURCES) {
  const got = await look({ address, ref, path }, { tree: "/nowhere", home: "/nowhere" })
  if (!got.ok) throw new Error(`${address}: ${got.problems[0]!.what}`)
  const offer = got.value, skills = offer.parts.filter(part => part.kind === "skill"), command = (part: (typeof skills)[number]): boolean => part.changed.some(line => line.startsWith("It was a command"))
  const connectors = offer.parts.filter(part => part.kind === "connector")
  for (const { name, entry } of connectors) { const { faults } = readEntry(name, entry); if (faults.length) throw new Error(`${address}: the connector ${name} is not one that Daychain reads: ${faults[0]!.what}`) }
  seen.push({
    harness, at: `${address}${path ? `/${path}` : ""}@${offer.source.commit}`, format: offer.format, fits: offer.fits, licence: offer.licence.name, skills: skills.filter(part => !command(part)).map(part => part.name), fromCommands: skills.filter(command).map(part => part.name),
    workers: offer.parts.filter(part => part.kind === "worker").map(part => part.name), connectors: connectors.map(part => `${part.name} ${part.entry.url}`), keys: offer.secrets.map(item => item.name), left: offer.left.map(item => `${item.what}: ${item.why}`), holds: offer.holds.length, added: await intoFactory(offer),
  })
}
const now = `${JSON.stringify(seen, null, 1)}\n`, before = await Bun.file(FILE).text().catch(() => "")
for (const item of seen) console.log(`${item.harness}: ${item.at.replace(/@(.{12}).*/, " $1")}\n  ${item.fits}: ${item.skills.length} skills, ${item.fromCommands.length} from commands, ${item.workers.length} workers, ${item.connectors.length} connectors, ${item.holds} others listed, ${item.left.length} lines left out. ${item.added}`)
if (process.argv.includes("--write")) await Bun.write(FILE, now)
else if (now !== before) { console.log("This is not what proof.json says."); process.exit(1) } else console.log("As in proof.json.")
