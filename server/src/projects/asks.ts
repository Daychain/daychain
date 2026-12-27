// What an owner is asked to say yes to, in words that stand for themselves: factory/ knows the name of each protection and what a weaker one risks.

import { nameOf, programs } from "../../../cli/src/models"
import { box, protections } from "../../../factory/src/index"
import type { Ask, ProtectionKey, Resolution, Value } from "../../../factory/src/contract"
import { lineOf, money, quote } from "../../../factory/src/text"

/** What a person cares about first: money, who reads the code, what it decides alone, who judges. The rest is about how checks run. */
const FIRST: ProtectionKey[] = [
  "budgets.dayUsd", "budgets.dayMinutes", "harnesses", "providers", "computer.hosts", "computer.secrets", "autonomy.intake", "autonomy.plan", "autonomy.change", "autonomy.merge", "autonomy.lesson", "judges", "judges.models", "repositories", "branch",
]
const NOTHING = "none"
const place = ({ key }: Ask): number => { const at = FIRST.indexOf(key); return at < 0 ? FIRST.length : at }
export const inOrder = (asks: readonly Ask[]): Ask[] => [...asks].sort((a, b) => place(a) - place(b))
const isNothing = ({ why, says }: Ask): boolean => why === "first" && says.length === 1 && says[0] === NOTHING

/** One protection: its name with what it says now, and what a weaker one risks when it is no first time. */
export function sayAsk(ask: Ask): string[] {
  const { label, risk } = protections[ask.key], lines = ask.says.length === 1 ? [`${label}: ${ask.says[0]}`] : [`${label}:`, ...ask.says.map(line => `  ${line}`)]
  return ask.why === "first" ? lines : [...lines, `  ${risk}`]
}
/** Everything an owner says yes to. What is not set at all fits in one line. */
export function sayAsks(asks: readonly Ask[], projects = new Set(asks.map(({ project }) => project).filter(Boolean)).size): string[] {
  const all = inOrder(asks), empty = all.filter(isNothing)
  return [
    ...all.filter(ask => !isNothing(ask)).flatMap(ask => { const lines = sayAsk(ask); return projects > 1 && ask.project ? [`In ${ask.project}: ${lines[0]}`, ...lines.slice(1)] : lines }),
    ...(empty.length ? [`Nothing is set for: ${empty.map(({ key }) => protections[key].label.replace(/^[A-Z](?![A-Z])/, letter => letter.toLowerCase())).join("; ")}.`] : []),
  ]
}

// ── The first yes, in a few sentences ────────────────────────────────────────

const listed = (parts: readonly string[]): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`)
const list = (value: Value | undefined): Value[] => (Array.isArray(value) ? value : [])
const plain = (value: Value): string => quote(Array.isArray(value) ? lineOf(value.map(String)) : String(value))
/** The question that "careful" adds: finished work waits for a yes as well, which the sentences say in their own way. Any other words are shown. */
const LOOK_FIRST = /^adds land\/a_look_first, (when: nothing|prompt: "Show what changes for the people who use this, in a picture or three sentences\. Ask whether it may go in\."|outputs: "'yes', or 'send back' with a reason\.")( \(not followed yet\))?$/
const AS_IT_COMES = /^As it comes with Daychain [\w.+-]+(\.|, except for this:)$/

/**
 * What an owner reads before the first yes to an ordinary project: what it may spend, which models, what it asks, where it works and what it can
 * reach. `folded` are the settings that Daychain itself brings along and that no sentence is about; they are one command away. Everything that a file
 * of the project sets in its own way, and that no sentence tells whole, stands there in full with what it risks. Null when that is not enough: then
 * all of it is shown. So a sentence is only left out when Daychain wrote the value, and never because of what the value is.
 */
export function inShort({ asks, asked }: Pick<Resolution, "asks" | "asked">): { says: string[]; folded: ProtectionKey[] } | null {
  const by = new Map(asks.map(ask => [ask.key, ask])), project = asked?.projects[0], value = (key: ProtectionKey): Value | undefined => by.get(key)?.after
  // With parts from somebody else "as it comes" says nothing, and with several projects no sentence is about all of them.
  if (!project || asked.projects.length !== 1 || asks.some(({ why }) => why !== "first") || by.size !== asks.length || !list(value("sources")).every(item => (item as Record<string, Value>)["digest"] === box.digest)) return null
  if ((["sources", "budgets.dayUsd", "harnesses", "judges", "judges.models", "autonomy.plan", "autonomy.merge", "repositories", "branch", "computer.hosts", "computer.secrets"] as const).some(key => !by.has(key))) return null
  // For a long value only the difference to Daychain's own is said, whoever wrote the line that names it.
  const ours = (ask: Ask | undefined): boolean => ask !== undefined && (AS_IT_COMES.test(ask.says[0] ?? "") ? ask.says.length === 1 : ask.origin.layer === "daychain" || ask.origin.layer === "import")
  const told = new Set<ProtectionKey>(["sources", "budgets.dayUsd", "harnesses", "judges", "judges.models", "autonomy.plan", "autonomy.merge", "repositories", "computer.hosts", "computer.secrets"]), says: string[] = []
  const tell = (...keys: ProtectionKey[]): boolean => { const all = keys.every(key => ours(by.get(key))); if (all) for (const key of keys) told.add(key); return all }

  const minutes = value("budgets.dayMinutes")
  says.push(`It may spend at most ${money(value("budgets.dayUsd") as number)} in a day${typeof minutes === "number" && tell("budgets.dayMinutes") ? `, and models without a price, such as those of a subscription, work at most ${minutes % 60 ? `${minutes} minutes` : `${minutes / 60} hours`}` : ""}.`)

  const at = new Map<string, string[]>(), roles = Object.entries(project.profile.roles).map(([role, picks]) => [role, picks.map(({ harness, provider, model, effort }) => ({ harness: harness === "claude" ? "claude-code" : harness, provider: provider ?? null, model, effort }))] as const)
  for (const [role, picks] of roles) for (const pick of picks) { const name = `${nameOf(pick)}${pick.effort ? ` (${pick.effort})` : ""}`; at.set(name, [...(at.get(name) ?? []), role]) }
  const models = [...at.keys()], judges = models.filter(name => at.get(name)!.some(role => role === "reviewer" || role === "signer")), makers = models.filter(name => at.get(name)!.includes("coder"))
  const makes = [...new Set(roles.flatMap(([, picks]) => picks).filter(pick => pick.provider === null).map(pick => programs.find(({ id }) => id === pick.harness)?.name ?? pick.harness))]
  says.push([
    models.length === 1 ? `${sentence(models[0]!)} does all the work${value("judges") === "same-model" ? " and judges it as well, which is a weaker check: a model overlooks its own mistakes more easily than those of another one" : ""}.` : models.length === 2 && makers.length === 1 && judges.length === 1 && makers[0] !== judges[0] ? `${sentence(makers[0]!)} does the work, and ${judges[0]} judges it.` : `These models work on it: ${models.map(name => `${name} (${listed(at.get(name)!.map(role => role.replaceAll("_", " ")))})`).join("; ")}.`,
    models.length > 1 && value("judges") === "same-model" && "Work may be judged by the model that did it, which is a weaker check: a model overlooks its own mistakes more easily than those of another one.",
    makes.length > 0 && `The ${makes.length === 1 ? "maker" : "makers"} of ${listed(makes)} ${makes.length === 1 ? "receives" : "receive"} your files.`,
  ].filter(Boolean).join(" "))

  const learns = value("autonomy.lesson") === "auto" && value("autonomy.extend") === "auto" && tell("autonomy.lesson", "autonomy.extend", "budgets.extendUsd")
  if (value("autonomy.intake") === "auto") told.add("autonomy.intake")
  says.push([
    `${value("autonomy.plan") === "ask" ? "You agree to what will be true before anything is built" : "It begins to build without asking whether it understood you"}, and ${value("autonomy.merge") === "ask" ? "you look at finished work before it goes into the project" : "what is built goes into the project by itself once it is checked"}.`,
    value("autonomy.intake") === "auto" && "Reports from outside, also from strangers, can start work without you.",
    learns && `What it learns, and small helpers that it makes for itself for at most ${money(value("budgets.extendUsd") as number)} of that money, it uses without asking you.`,
  ].filter(Boolean).join(" "))
  if (by.has("gates")) { const lines = by.get("gates")!.says.filter(line => !AS_IT_COMES.test(line)); if (lines.every(line => LOOK_FIRST.test(line) || (value("autonomy.plan") === "auto" && /^takes out agree\/your_yes( \(not followed yet\))?$/.test(line)))) told.add("gates") }

  const address = list(value("repositories")).find((item): item is string => typeof item === "string" && !/:local\//.test(item))
  if (typeof value("branch") === "string") { says.push(`It works in ${project.path ? quote(project.path) : "the folder of the project"}${address ? `, a copy of ${quote(address)},` : ""} and keeps finished work apart there, in the branch ${quote(value("branch") as string)}.`); tell("branch") }

  const hosts = list(value("computer.hosts")).map(String), secrets = list(value("computer.secrets")).map(String)
  const commands = ([["computer.setup", "prepared with"], ["computer.checks", "tested with"], ["computer.services", "started with"]] as const).flatMap(([key, words]) => {
    const ask = by.get(key), all = !ask ? [] : key === "computer.checks" ? Object.values(ask.after as Record<string, Value>) : key === "computer.services" ? list(ask.after).map(item => (item as Record<string, Value>)["command"]!) : list(ask.after)
    if (!ask || !all.length) return []
    told.add(key)
    // With one check there is no choice which of them decides.
    if (key === "computer.checks" && all.length === 1) told.add("computer.gate")
    return [`${words} ${listed(all.map(plain))}`]
  })
  says.push(`What it builds runs in a closed computer, ${hosts.length ? `which can send to and get from these addresses outside: ${hosts.map(host => quote(host)).join(", ")}` : "which reaches no address outside"}, and ${secrets.length ? `gets these secrets, which the product and the agent that tries it can read: ${secrets.map(name => quote(name)).join(", ")}` : "gets none of your secrets"}.${commands.length ? ` There it is ${listed(commands)}.` : ""}`)

  const rest = inOrder(asks).filter(ask => !told.has(ask.key)), own = rest.filter(ask => !ours(ask) && !isNothing(ask))
  if (own.length) says.push("These files also set something in their own way:", ...own.flatMap(ask => { const [first, ...more] = sayAsk(ask); return [`- ${first}`, ...more, `  ${protections[ask.key].risk}`] }))
  return { says, folded: rest.filter(ask => !own.includes(ask)).map(({ key }) => key) }
}
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
