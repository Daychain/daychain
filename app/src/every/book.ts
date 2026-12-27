// The catalogue as the box shows it: each operation once, under its subject, with the words it is found by. The catalogue is
// large, so only what is loaded when the box opens may import this file.

import { all, commandName, isBuilt, operation, type Name, type Operation } from "../../../api/operations"
import { sayOf } from "./sentences"

export type { JsonSchema, Name, Operation } from "../../../api/operations"
export { operation }

/** What belongs together, in the order of a day: first the work, then who does it, then how it is all set up. */
const SUBJECTS: readonly (readonly [title: string, areas: readonly string[]])[] = [
  ["Goals and tasks", ["goals", "contracts", "plans", "tasks", "validations", "proof", "findings", "checks", "work"]],
  ["Questions and decisions", ["questions", "decisions", "proposals", "asks", "approvals"]],
  ["Trying it and going live", ["products", "releases", "places", "domains", "copies"]],
  ["Colleagues", ["agents", "attempts", "computers"]],
  ["Changes", ["changes", "comments", "merges", "publishing"]],
  ["Talk", ["messages", "exchanges", "channels", "chats", "notices"]],
  ["Improvements", ["improvements", "signals", "issues", "inlets", "outcomes", "lessons"]],
  ["How the factory works", ["parts", "skills", "rules", "memory", "scorers", "benchmarks", "library", "wishes", "settings", "autonomy", "imports", "plugins"]],
  ["Connections", ["connectors", "automations", "webhooks", "secrets"]],
  ["People and other agents", ["people", "invites", "devices", "tokens", "programs", "proofs", "me", "shares"]],
  ["Models and money", ["models", "providers", "accounts", "routing", "breakers", "limits", "spending"]],
  ["Projects", ["projects", "files"]],
  ["This factory", ["factory", "factories", "trouble", "logs", "server", "updates", "backups"]],
  ["Record", ["records", "calls", "search", "operations", "events", "jobs"]],
]
const subjectOf = new Map(SUBJECTS.flatMap(([title, areas]) => areas.map((area) => [area, title] as const)))

export type Entry = {
  name: Name
  /** Its sentence, without the full stop. */
  says: string
  subject: string
  command: string
  built: boolean
  changes: boolean
  /** Everything it is found by, in small letters. */
  words: string
}

export const areaOf = (name: Name): string => name.slice(0, name.indexOf("."))

const entry = ([name, it]: [Name, Operation]): Entry => {
  const says = sayOf(name)
  const command = commandName(name)
  return {
    name,
    says,
    // An area that is new in the catalogue has no subject yet, and it is still found.
    subject: subjectOf.get(areaOf(name)) ?? "More",
    command,
    built: isBuilt(it),
    changes: it.effect === "changes",
    words: `${says} ${command} ${it.command.short ?? ""} ${name.replace(/[._]/g, " ")} ${it.more ?? ""} ${subjectOf.get(areaOf(name)) ?? ""}`.toLowerCase(),
  }
}

/** All of them, in the order of the catalogue. */
export const entries: readonly Entry[] = all.map(entry)
const byName = new Map(entries.map((each) => [each.name, each]))
export const entryOf = (name: Name): Entry => byName.get(name)!
export const isKnown = (name: string): name is Name => byName.has(name as Name)

export type Group = { title: string; entries: Entry[] }

/** By subject, each area as it stands above, and what works first. */
export function bySubject(of: readonly Entry[] = entries): Group[] {
  return [...SUBJECTS, ["More", []] as const].flatMap(([title, areas]) => {
    const place = (each: Entry) => areas.indexOf(areaOf(each.name)) + (each.built ? 0 : areas.length)
    const inside = of.filter((each) => each.subject === title).sort((a, b) => place(a) - place(b))
    return inside.length ? [{ title, entries: inside }] : []
  })
}

/** Words that people say, and what the catalogue calls it. */
const SAID: Record<string, string> = {
  add: "create", new: "create", make: "create", delete: "remove", undo: "back", stop: "stop pause cancel", money: "limits spending dollars", cost: "spending", budget: "limits budget", bill: "spending",
  login: "sign", password: "secret sign", key: "secret key", token: "secret sign", github: "forge publishing repository", deploy: "live", ship: "live", publish: "live publishing", server: "place server", domain: "address",
  slack: "connector", mcp: "connector", plugin: "package", schedule: "automation", cron: "automation", alarm: "notices", notification: "notices", user: "person", colleague: "agent", worker: "agent", agent: "agent program",
  history: "record", log: "log record", error: "trouble fault", bug: "fault", test: "check", invite: "invite", screenshot: "proof", rollback: "back", restart: "again", download: "file", export: "file",
}
const wordsIn = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** How well one word fits, from 0. The sentence and the command count most, then the rest. */
function fit(entry: Entry, word: string): number {
  const says = entry.says.toLowerCase()
  if (says.startsWith(word) || entry.command.startsWith(word)) return 6
  if (new RegExp(`(?:^|[^\\p{L}])${word}`, "u").test(`${says} ${entry.command}`)) return 4
  if (new RegExp(`(?:^|[^\\p{L}])${word}`, "u").test(entry.words)) return 2
  return 0
}

/** Those that hold every word, the best first. When none does, those that hold the most. */
export function findEntries(text: string, first: ReadonlySet<string> = new Set()): Entry[] {
  const exact = text.trim().toLowerCase().replace(/^daychain\s+/, "")
  const words = wordsIn(text)
  if (!words.length) return [...entries]
  const scored = entries.map((each, order) => {
    if (each.name === exact || each.command === exact) return { each, order, met: words.length, score: 1000 }
    let met = 0
    let score = 0
    for (const word of words) {
      const best = Math.max(fit(each, word), ...(SAID[word]?.split(" ") ?? []).map((other) => fit(each, other) * 0.7))
      if (best > 0) met += 1
      score += best
    }
    // What works now is worth more than what does not yet, and what the person used or marked more than the rest.
    return { each, order, met, score: score * (each.built ? 1.3 : 1) + (first.has(each.name) ? 3 : 0) }
  })
  const most = Math.max(...scored.map(({ met }) => met))
  if (most === 0) return []
  return scored.filter(({ met }) => met === most).sort((a, b) => b.score - a.score || a.order - b.order).map(({ each }) => each)
}
