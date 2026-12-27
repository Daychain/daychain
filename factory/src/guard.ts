// What needs the owner's yes, and what makes a value weaker than another.

import type { Approval, ApprovedValue, Ask, Direction, Origin, ProtectionKey, Protections, Publishing, ResolvedFactory, Value } from "./contract"
import type { Allowed } from "../../extend/contract"
import { inWords } from "../../extend/src/connect/servers"
import { box, version } from "./box"
import { canonical, same } from "./files"
import { label, money, quote, quoted } from "./text"

const P = <D extends Direction>(stricter: D, label: string, risk: string): { stricter: D; label: string; risk: string } => ({ stricter, label, risk })

export const protections: Protections = {
  sources: P("any", "Shared parts and their exact versions", "They decide how the whole factory works."),
  repositories: P("fewer", "Projects the factory works on, and the folder it is in", "Agents read and change every project in this list."),
  branch: P("any", "The branch that finished work goes into", "Work could land where people already use it."),
  blueprint: P("any", "The steps of the work, and who does them", "A step that checks the work could be done differently or by somebody else."),
  gates: P("kept", "What you are asked, and when", "A question that says less, or comes less often, is easier to say yes to."),
  judges: P("other", "Who may judge the work", "A model overlooks its own mistakes more easily than those of another one."),
  "judges.models": P("any", "The models that judge the work", "A weaker model finds less."),
  judging: P("any", "What those who judge the work are told", "One sentence is enough to make a judge look away."),
  "budgets.dayUsd": P("lower", "What it may spend in a day", "More money can be gone before you look again."),
  "budgets.dayMinutes": P("lower", "How long models without a price may work in a day", "Nothing else limits a model without a known price."),
  "budgets.extendUsd": P("lower", "What it may spend in a day on improving itself", "More of the day's money goes into its own skills, and less into your work."),
  "limits.diffLines": P("lower", "The largest change that is judged at once", "Mistakes hide in large changes."),
  "limits.scopeGrowth": P("lower", "How much a goal may grow before you are asked", "A goal could become much more work than you agreed to."),
  "autonomy.intake": P("ask", "Whether you decide that a report from outside becomes work", "Text from strangers could start work."),
  "autonomy.plan": P("ask", "Whether you agree on what \"done\" means", "The factory could build something you did not mean."),
  "autonomy.change": P("ask", "Whether you see every change", "Changes go on without you."),
  "autonomy.merge": P("ask", "Whether you see finished work before it goes in", "Finished work goes into the factory's branch without you."),
  "autonomy.lesson": P("ask", "Whether you confirm what the factory learns", "A wrong lesson could be used again and again."),
  "autonomy.extend": P("ask", "Whether you confirm what it makes for itself", "A skill that it wrote could be used without anybody having read it."),
  "paths.locked": P("more", "Files that no agent may change", "Agents could change these files."),
  "paths.sensitive": P("more", "Files that need a second judge", "A change to these files could go in with one judge less."),
  "paths.promises": P("more", "Files with promises to customers", "A promise could change without you."),
  "paths.untested": P("fewer", "Files that need no test", "A change to these files goes in without a test."),
  harnesses: P("fewer", "Programs that run the models", "Whoever makes the program receives your source code."),
  providers: P("fewer", "Model services with an address of their own", "Your source code goes to this address."),
  prices: P("any", "What a model costs, according to the files", "The limit for a day counts with these prices."),
  "computer.gate": P("any", "The check that decides whether work goes in", "Another check could let broken work in."),
  "computer.checks": P("kept", "The checks", "A check that does less finds less."),
  "computer.image": P("any", "The system that checks run in", "It decides what a check really runs."),
  "computer.workdir": P("any", "The folder that checks run in", "It decides what a check really runs."),
  "computer.setup": P("any", "The commands that prepare the computer", "They decide what a check really runs."),
  "computer.services": P("any", "The programs that run beside the work", "They decide what the product is tried against."),
  "computer.env": P("any", "The settings of the computer", "They can change what a check really runs."),
  "computer.secrets": P("fewer", "Secrets that the running product gets", "The product and the agent that tries it can read them."),
  "computer.hosts": P("fewer", "Addresses that can be reached from inside", "Source code and secrets could be sent there."),
  publishing: P("ask", "How work reaches the main branch", "Work could reach the people who use the product without you."),
  connectors: P("fewer", "Other services, and what agents may do there", "What agents send there leaves this machine, and what they change there is not undone by this factory."),
}

/** A protected value with what is needed to ask about it. */
export type Guarded = ApprovedValue & {
  origin: Origin
  /** The required import of this machine asks for it, or the owner set it in the app. */
  settled: "import" | "owner" | null
  /** What Daychain itself brings along for a long value. The first time, only what is different from it is shown. */
  shipped?: Value
  /** The same files read by a rule of an earlier Daychain. A yes to that is a yes to this. */
  earlier?: Value
}

/**
 * Protections that came after the first approvals. A yes from before says nothing about them, and until then the factory worked
 * with the value of its files. So that value counts as agreed to, and only what is weaker is asked.
 */
const ADDED: Partial<Record<ProtectionKey, (factory: ResolvedFactory, project: string | null) => Value | undefined>> = {
  "budgets.extendUsd": ({ budgets }) => budgets.extendUsd,
  "limits.scopeGrowth": ({ projects }) => projects[0]?.profile.limits.scopeGrowth,
  // An approved copy from before does not say this. What is made for itself went in by itself then.
  "autonomy.extend": ({ autonomy }) => autonomy?.extend ?? "auto",
  publishing: ({ projects }, project) => projects.find(item => item.id === project)?.publishing ?? "draft",
}
/** The approval with those in it. `kept` is what the factory works with, null when this machine lost it. */
export function known(approval: Approval | null, kept: ResolvedFactory | null, guarded: readonly Guarded[]): Approval | null {
  if (!approval) return null
  const missing = guarded.filter(({ key, project }) => ADDED[key] && !approval.values.some(item => item.key === key && item.project === project))
  return missing.length ? { ...approval, values: [...approval.values, ...missing.map(({ key, project, floor }) => ({ key, project, value: (kept ? ADDED[key]!(kept, project) : undefined) ?? floor, floor }))] } : approval
}

const entries = (value: Value): string[] => (Array.isArray(value) ? value.map(canonical) : [])
export const fields = (value: Value): Record<string, Value> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {})
const high = (value: Value): number => (typeof value === "number" ? value : Infinity)
/** How far something goes on without a person. */
const alone = (value: Value): number => ["draft", "ask", "approval", "auto"].indexOf(String(value))

/** In what respects `value` is weaker than `than`. Empty when it is as strict or stricter. */
export function weaker(stricter: Direction, value: Value, than: Value): string[] {
  switch (stricter) {
    case "lower": return high(value) > high(than) ? ["more"] : []
    case "ask": return alone(value) > alone(than) ? [String(value)] : []
    case "other": return value === "same-model" && than === "other-model" ? ["same-model"] : []
    case "more": { const now = new Set(entries(value)); return entries(than).filter(item => !now.has(item)) }
    case "fewer": { const before = new Set(entries(than)); return entries(value).filter(item => !before.has(item)) }
    case "kept": return Object.entries(fields(than)).filter(([name, item]) => !same(fields(value)[name], item)).map(([name]) => name)
    case "any": return same(value, than) ? [] : ["other"]
  }
}

/** The strictest of several values. Without an order it is the last one. */
export function strictest(stricter: Direction, values: Value[]): Value {
  if (stricter === "more") return [...new Map(values.flatMap(value => (value as Value[]).map(item => [canonical(item), item]))).values()]
  if (stricter === "fewer") return (values[0] as Value[]).filter(item => values.every(value => entries(value).includes(canonical(item))))
  return values.reduce((a, b) => (stricter === "any" || weaker(stricter, a, b).length ? b : a))
}

/** Lines about what the engine does not use yet, while it follows the rest of the value. */
const UNHEARD: Partial<Record<ProtectionKey, RegExp>> = { blueprint: /^stages, [^,:]+, (prompt|inputs|outputs)\b/, judging: /^user_tester: / }

/** Every difference that waits for the owner. */
export function asksOf(guarded: readonly Guarded[], approval: Approval | null): Ask[] {
  const asks: Ask[] = []
  for (const { key, project, value, floor, origin, settled, shipped, earlier } of guarded) {
    const approved = approval?.values.find(item => item.key === key && item.project === project) ?? null, { stricter } = protections[key]
    let why: Ask["why"] | null = null
    if (settled === "import") continue
    if (!approved) why = settled === "owner" ? null : "first"
    else {
      const worse = settled === "owner" || (earlier !== undefined && same(approved.value, earlier)) ? [] : weaker(stricter, value, approved.value)
      // An earlier layer can become stricter while the value above it stays. What was already below it when the owner agreed is not asked again.
      const known = new Set(weaker(stricter, approved.value, approved.floor)), list = stricter === "more" || stricter === "fewer" || stricter === "kept"
      const below = stricter === "any" ? [] : weaker(stricter, value, floor).filter(item => (list ? !known.has(item) : weaker(stricter, approved.floor, floor).length > 0))
      if (worse.length) why = stricter === "any" ? "changed" : "weaker"
      else if (below.length) why = "weaker"
    }
    if (!why) continue
    const says = approved ? difference(key, approved.value, value) : shipped !== undefined ? own(key, shipped, value) : first(key, value)
    // The engine asks at every gate, in its own words. The yes to other words is asked now, so that nobody is surprised on the day they count.
    // Steps and who does them count. What is said at a step, and to whoever tries the product, does not yet.
    asks.push({ key, project, why, before: approved?.value ?? null, after: value, says: says.map(line => (UNHEARD[key]?.test(line) ? `${line} (not followed yet)` : line)), origin, followed: key !== "publishing" && (key !== "gates" || (shipped !== undefined && same(shipped, value))) })
  }
  return asks
}

// ── In words ─────────────────────────────────────────────────────────────────

/** Values that have words of their own. */
function spoken(key: ProtectionKey, value: Value): string | null {
  if (key.startsWith("autonomy.")) return value === "ask" ? "You decide" : "It goes on without asking you"
  if (key === "judges") return value === "other-model" ? "Another model than the one that did the work" : "The same model that did the work, in a fresh start"
  if (key === "budgets.dayUsd") return `At most ${money(value as number)}`
  if (key === "budgets.extendUsd") return value === 0 ? "Nothing, so it makes nothing for itself" : `At most ${money(value as number)}, as a part of what it may spend in a day`
  if (key === "limits.scopeGrowth") return value === 0 ? "You are asked about every task more than planned" : `By ${Math.round((value as number) * 100)} percent more tasks than planned`
  if (key === "publishing") return { draft: "It opens a request and stops", approval: "It puts it in after your yes", auto: "It puts it in when everything is green" }[value as Publishing]
  if (key === "budgets.dayMinutes") return value === null ? "No limit" : `At most ${value} minutes`
  if (key === "limits.diffLines") return `At most ${value} lines`
  if (key === "paths.locked" && !(value as Value[]).length) return "Only those of the factory itself, in .daychain"
  return null
}
/** Lists whose entries need words of their own, each entry in one line. */
const ENTRIES: Partial<Record<ProtectionKey, (item: Record<string, Value>) => string>> = {
  sources: ({ source, path, commit, digest }) => (digest === box.digest ? `Daychain's own parts, as they come with ${version}` : source === box.source && path === box.path ? "Daychain's own parts, as they were in another version" : `${word(source)}${path ? `, folder ${word(path)}` : ""}, ${commit ? `commit ${commit}, ` : ""}content ${commit ? String(digest).slice(7, 19) : digest}`),
  repositories: item => (typeof item === "string" ? word(item) : item["folder"] === null ? "this folder, which has no address of its own" : `this folder, which belongs to ${word(item["folder"])}`),
  harnesses: item => PROGRAMS[String(item)] ?? word(item),
  providers: ({ name, url, key, local }) => `${word(name)} at ${word(url)}, ${key === null ? "without a key" : `with the key ${word(key)}`}${local ? ", on this machine or next to it" : ""}`,
  "computer.services": ({ name, command, port, ready }) => `${word(name)}: ${commandOf(command as string[])}${port === null ? "" : `, port ${port}`}${ready === null ? "" : `, ready at ${word(ready)}`}`,
}
const PROGRAMS: Record<string, string> = { claude: "Claude Code", "claude-code": "Claude Code", codex: "Codex", pi: "Pi" }
/** For people. A program with a sign-in of its own can choose its model itself. */
export const modelName = ({ harness, model }: { harness: string; model: string }): string => model || `the usual model of ${PROGRAMS[harness] ?? harness}`
const spokenList = (key: ProtectionKey, value: Value): Value => { const entry = ENTRIES[key]; return entry && Array.isArray(value) ? value.map(item => entry(item as Record<string, Value>)) : value }

function first(key: ProtectionKey, value: Value): string[] {
  if (key === "connectors") return inWords(value as unknown as Allowed[])
  const words = spoken(key, value), list = spokenList(key, value)
  if (words) return [`${words}.`]
  if (key === "judges.models") return together(Object.entries(fields(value)).map(([role, picks]) => [role, [models(picks)]]))
  return ENTRIES[key] && (list as string[]).length ? (list as string[]) : plainly(list, "")
}
function difference(key: ProtectionKey, before: Value, after: Value): string[] {
  const [old, now] = [spoken(key, before), spoken(key, after)]
  if (key === "judging") return told(before, after)
  if (key === "connectors") { const more = new Set(weaker("fewer", after, before)); return inWords((after as unknown as Allowed[]).filter(item => more.has(canonical(item))), before as unknown as Allowed[]) }
  if (key === "judges.models") return together(Object.keys({ ...fields(before), ...fields(after) }).flatMap(role => { const [was, is] = [fields(before)[role] ?? null, fields(after)[role] ?? null]; return same(was, is) ? [] : [[role, [`${models(is)} now judges instead of ${models(was)}`]]] }))
  if (old && now) return old === now ? [`${now}, and what it builds on has become stricter.`] : [`${now}. Before: ${old[0]!.toLowerCase()}${old.slice(1)}.`]
  if (!ENTRIES[key]) return changes(before, after, "")
  const [was, is] = [spokenList(key, before), spokenList(key, after)] as [string[], string[]]
  return [...is.filter(item => !was.includes(item)).map(item => `adds ${item}`), ...was.filter(item => !is.includes(item)).map(item => `takes out ${item}`)]
}
const own = (key: ProtectionKey, shipped: Value, value: Value): string[] => (same(shipped, value) ? [`As it comes with Daychain ${version}.`] : [`As it comes with Daychain ${version}, except for this:`, ...(key === "judging" ? told(shipped, value) : changes(shipped, value, ""))])
/** What is different in what the judges are told. */
const told = (before: Value, after: Value): string[] => together([...new Set([...Object.keys(fields(before)), ...Object.keys(fields(after))])].map(name => [label(name), changes(fields(before)[name] ?? null, fields(after)[name] ?? null, "")]))
/** The same lines for several of them are said once. */
function together(all: [name: string, lines: string[]][]): string[] {
  const who = new Map<string, { names: string[]; lines: string[] }>()
  for (const [name, lines] of all) if (lines.length) { const key = lines.join("\n"), known = who.get(key); if (known) known.names.push(name); else who.set(key, { names: [name], lines }) }
  return [...who.values()].flatMap(({ names, lines }) => lines.map(line => `${names.join(", ")}: ${line}`))
}
/** The models of one role: where it starts, then its ladder. */
const models = (picks: Value): string => ((picks ?? []) as Record<string, Value>[]).map(({ harness, provider, model, effort }) => `${model ? `${word(provider ? `${provider}/${model}` : model)} in ${PROGRAMS[String(harness)] ?? word(harness)}` : modelName({ harness: String(harness), model: "" })}${effort ? `, effort ${word(effort)}` : ""}`).join(", then ") || "nobody"

/** A list of words, for example a command. Two that differ never look the same. */
const commandOf = (words: Value[]): string => quote(words.map(item => quoted(String(item))).join(" "))
const word = (value: Value | undefined): string => (value === undefined || value === null ? "nothing" : typeof value === "string" ? quote(value) : typeof value === "object" ? quote(canonical(value)) : String(value))
const name = (prefix: string): string => (prefix ? `${prefix}: ` : "")

/** A value on its own, one line for each part. Nothing is cut: what is left out could be what matters. */
export function plainly(value: Value, prefix: string): string[] {
  if (prefix && isWords(value)) return [`${prefix}: ${commandOf(value)}`]
  if (Array.isArray(value)) return value.length ? value.flatMap((item, index) => (typeof item === "object" && item !== null ? plainly(item, `${prefix || "entry"} ${index + 1}`) : [`${name(prefix)}${word(item)}`])) : [`${name(prefix)}none`]
  if (typeof value === "object" && value !== null) { const parts = Object.entries(value).filter(([, item]) => !isEmpty(item)).flatMap(([key, item]) => plainly(item, prefix ? `${prefix}, ${label(key)}` : label(key))); return parts.length ? parts : [`${name(prefix)}none`] }
  if (typeof value === "string" && value.includes("\n")) return value.split("\n").filter(line => line.trim()).map(line => `${name(prefix)}${quote(line)}`)
  return [`${name(prefix)}${word(value)}`]
}
const isWords = (value: Value): value is Value[] => Array.isArray(value) && value.length > 0 && value.every(item => typeof item !== "object")
const isEmpty = (value: Value): boolean => value === "" || (typeof value === "object" && value !== null && !Object.keys(value).length)

const added = (value: Value, prefix: string): string[] => plainly(value, prefix).map(line => `adds ${line}`)

/** What stays in its place when one list becomes another: the longest row of entries that both have in the same order. */
function kept(old: string[], now: string[]): { old: Set<number>; now: Set<number> } {
  const stays = { old: new Set<number>(), now: new Set<number>() }, stay = (a: number, b: number): void => { stays.old.add(a); stays.now.add(b) }
  let top = 0, end = 0
  while (top < Math.min(old.length, now.length) && old[top] === now[top]) { stay(top, top); top++ }
  while (end < Math.min(old.length, now.length) - top && old.at(-1 - end) === now.at(-1 - end)) { end++; stay(old.length - end, now.length - end) }
  const [a, b] = [old.slice(top, old.length - end), now.slice(top, now.length - end)]
  // Two very long texts with nothing in common are shown as one gone and one new.
  if (a.length * b.length > 4_000_000) return stays
  const best = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i]![j] = a[i] === b[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!)
  for (let i = 0, j = 0; i < a.length && j < b.length;) if (a[i] === b[j]) stay(top + i++, top + j++); else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++; else j++
  return stays
}

/** What is different, one line for each difference. */
export function changes(before: Value, after: Value, prefix: string): string[] {
  if (same(before, after)) return []
  if (before === "" || before === null) return added(after, prefix)
  if (prefix && isWords(before) && isWords(after)) return [`${prefix}: ${commandOf(before)} becomes ${commandOf(after)}`]
  const lists = Array.isArray(before) && Array.isArray(after), texts = typeof before === "string" && typeof after === "string" && (before.includes("\n") || after.includes("\n"))
  if (lists || texts) {
    const [old, now] = (lists ? [before, after] : [(before as string).split("\n"), (after as string).split("\n")]) as [Value[], Value[]]
    const [was, is] = [old.map(canonical), now.map(canonical)], stays = kept(was, is)
    const [adds, gone] = [now.filter((_, index) => !stays.now.has(index)), old.filter((_, index) => !stays.old.has(index))]
    const says = (item: Value): boolean => lists || String(item).trim() !== "", lines = [...adds.filter(says).map(item => `${name(prefix)}adds ${word(item)}`), ...gone.filter(says).map(item => `${name(prefix)}takes out ${word(item)}`)]
    if (!lines.length) return [`${name(prefix)}only empty lines are different`]
    // The same words in another place can say something else, so then the whole is shown as well.
    const [had, has] = [new Set(was), new Set(is)], moved = [...adds, ...gone].filter(item => !isEmpty(item)).map(canonical).some(item => had.has(item) && has.has(item))
    return moved ? [...lines, `${name(prefix)}${lists ? "entries" : "lines"} stand in another place now. This is the whole:`, ...plainly(after, prefix)] : lines
  }
  const [old, now] = [fields(before), fields(after)]
  if (Object.keys(old).length || Object.keys(now).length) if (typeof before === "object" && typeof after === "object" && !Array.isArray(before) && !Array.isArray(after))
    return [...new Set([...Object.keys(old), ...Object.keys(now)])].flatMap(key => { const at = prefix ? `${prefix}, ${label(key)}` : label(key); return Object.hasOwn(old, key) && Object.hasOwn(now, key) ? changes(old[key]!, now[key]!, at) : Object.hasOwn(now, key) ? added(now[key]!, at) : [`takes out ${at}`] })
  return [`${name(prefix)}${word(before)} becomes ${word(after)}`]
}
