// Connectors, for whoever types a command, clicks, or asks through the interface for
// outside agents: find, look, add, choose what agents may do, pause, take away.

import { textOf } from "../../../factory/src/files"
import { MAKERS } from "../../../factory/src/roles"
import type { Approval } from "../../../factory/src/contract"
import type { SecretName, Seen, SignIn, SignInWay } from "../../../vault/contract"
import type { Card, Change, ConnectorEntry, ConnectorLimits, ConnectorState, Digest, Entry, EntryTool, Extended, LiveTool, Principal, PublicList, ResolvedConnector, Role, ToolRule, Tried, Value } from "../../contract"
import { count, few, isMap, quote } from "../../plugins/text"
import { imagine, openTree } from "../../plugins/tree"
import { attemptOf } from "../bridge"
import { catalogue, entryOf, titleOf } from "../catalogue"
import { readEntry } from "../connect/entry"
import { differences as differencesOf, fromKept, visible, wordsOf } from "../connect/pin"
import { signInFor } from "../connect/signin"
import { openTexts } from "../connect/store"
import { addConnector, connectorsFolder, entryFrom, removeConnector } from "../connect/write"
import { valueAt, withValue, YamlFault } from "../settings/yaml"
import { type Agree, type Done, fail, person, type Said, takeIn, valueOf } from "./common"

type By = { by: Principal; via: Approval["via"] }
/** Shows where to sign in, and lets go when the person has given up. Left out: whoever calls cannot do that, and gets the way there as data. */
export type SigningIn = { way?: SignInWay; show(signIn: SignIn, stop: () => void): Promise<string | null> | string | null }

export type ConnectWords = {
  /** A name from Daychain's list, or an address that begins with https://. */
  what: string
  /** For an address that serves the same as something in the list for which Daychain has functions of its own, such as a package registry of your house: "npm". */
  like?: string
  /** Its name in this factory. Left out: the one of the list, or a word out of the address. */
  name?: string
  /** What the list asks for, such as the address of your own server. */
  filled?: Record<string, string>
  /** The secret in the vault, when it has another name than the one that is proposed. */
  key?: SecretName | null
  /** Which of its tools agents may use, and how. A tool without a rule gets the careful one. Left out: those that the list turns on, which only read. */
  tools?: string[] | Record<string, ToolRule>
  /** Left out: those who look, plan and build. Never those who judge. */
  roles?: Role[]
  /** Left out: Daychain's own. */
  limits?: Partial<ConnectorLimits>
}
/** `like`: Daychain's own functions are used, at an address that nobody here knows. */
type Draft = { name: string; entry: ConnectorEntry; from: Entry | null; like: Entry | null; /** For people. */ title: string }

const wordOf = (address: string): string => { const parts = new URL(address).hostname.split(".").filter(part => !/^(www|mcp|api|docs?|com|org|net|io|dev|app|ai|co|example|localhost|\d+)$/.test(part)); return (parts.at(-1) ?? new URL(address).hostname).replace(/[^a-z0-9-]/gi, "-").replace(/^-+|-+$/g, "") || "service" }

/** What would stand in the file, before anybody has asked the service. */
export function draftFor(words: ConnectWords): Draft {
  const what = words.what.trim(), address = /^https?:\/\//.test(what) && URL.canParse(what) ? what : null
  const from = catalogue.find(entry => (address ? entry.start.url === address : entry.name === what.toLowerCase())) ?? null
  if (!from && !address) return fail(`there is no ${quote(what)} in Daychain's list`, "Look for it with daychain connectors:find, or give the address of its server, beginning with https://.")
  const same = words.like && !from ? catalogue.find(entry => entry.kind === "own" && entry.name === words.like) ?? fail(`Daychain has no functions called ${quote(words.like)}`, `It has: ${few(catalogue.filter(entry => entry.kind === "own").map(entry => entry.name))}.`) : null
  const name = words.name ?? from?.name ?? wordOf(address!), entry: ConnectorEntry = from ? valueOf(entryFrom(from, words.filled)) : { ...(same ? valueOf(entryFrom(same)) : { "x-daychain": { tools: {} } }), url: address! }, extras = { ...entry["x-daychain"] }
  if (words.key === null) delete extras.key
  else if (words.key) extras.key = { put: { header: "authorization", before: "Bearer " }, ...extras.key, secret: words.key }
  if (words.tools) extras.tools = Array.isArray(words.tools) ? Object.fromEntries(words.tools.map(tool => [tool, careful(from ?? same, tool)])) : { ...words.tools }
  if (words.roles) extras.roles = words.roles
  if (words.limits && Object.keys(words.limits).length) extras.limits = { ...extras.limits, ...words.limits }
  return { name, entry: { ...entry, "x-daychain": extras }, from, like: same, title: titleOf({ from: from?.name ?? null, url: entry.url ?? null, image: extras.image ?? null }, name) }
}
/** Only what Daychain knows to read goes without a question. What a service says about itself is no reason. */
const careful = (from: Entry | null, tool: string): ToolRule => { const known = from && Object.hasOwn(from.tools, tool) ? from.tools[tool]! : null; return known?.effect === "read" && !known.heavy ? "read" : "ask" }
const RULES: Record<ToolRule, string> = { read: "reads, without a question", ask: "asks you each time", goal: "asks you once for each goal", auto: "changes something, without a question" }

type Row = { tool: string; does: string; /** What a tool that Daychain does not know says of itself about reading and changing. Never believed. */ hint: string | null; rule: ToolRule | "off"; fault: string | null }
type Known = Pick<Draft, "entry" | "from" | "like">
const knownOf = ({ from, like }: Omit<Known, "entry">, tool: string): EntryTool | null => { const list = (from ?? like)?.tools ?? {}; return Object.hasOwn(list, tool) ? list[tool]! : null }
const ruleOf = (entry: ConnectorEntry, tool: string): ToolRule | "off" => { const on = entry["x-daychain"]?.tools ?? {}, chosen = Object.hasOwn(on, tool) ? on[tool]! : "off"; return typeof chosen === "string" ? chosen : chosen.rule }
const hintOf = ({ hints: { reads, destroys } }: LiveTool): string => (destroys ? "It says of itself that it deletes or overwrites" : reads ? "It says of itself that it only reads" : reads === false ? "It says of itself that it changes something" : "It says nothing about whether it changes something")
function rowsOf(of: Known, tools: readonly LiveTool[]): Row[] {
  return tools.map(tool => {
    const { name, says, fault } = tool, known = knownOf(of, name)
    return { tool: name, does: known ? known.does : says ? `It says: ${quote(visible(says).replace(/\s+/g, " ").slice(0, 160))}` : "It does not say what it does", hint: known ? null : hintOf(tool), rule: ruleOf(of.entry, name), fault }
  })
}
const lineOf = ({ tool, does, hint, rule, fault }: Row): string => `${tool}  ${does}. ${hint ? `${hint}. ` : ""}${fault ? `Cannot be used here: ${fault}.` : rule === "off" ? "Off." : `On: ${RULES[rule]}.`}`

/** The key that this draft names and the vault does not have, with what the owner does about it. */
function missingKey(whole: Extended, { name, entry, from, title }: Draft): { secret: SecretName; hosts: string[]; purpose: string; steps: string[] } | null {
  const connector = readEntry(name, entry).connector
  if (!connector?.key) return null
  const { secret } = connector.key
  return keyOf(whole, secret) ? null : { secret, hosts: connector.hosts, purpose: title, steps: from?.signIn.kind === "key" ? from.signIn.steps : [`Make a key at ${new URL(connector.url!).hostname} that can do as little as possible.`] }
}
/** The key as the vault has it for this factory. Null when it is not there. */
const keyOf = (whole: Extended, secret: SecretName): Seen | null => whole.vault.see({ person: "person:owner", role: "owner" }, whole.factory).find(item => item.name === secret && item.state !== "missing") ?? null
const keySays = ({ secret, hosts, purpose, steps }: NonNullable<ReturnType<typeof missingKey>>): string[] => [...steps, `Then put it into the vault. You are asked for the value: daychain key:add ${secret} --about ${JSON.stringify(purpose)} ${hosts.map(host => `--host ${host}`).join(" ")}`]

// ── Looking ──────────────────────────────────────────────────────────────────

export async function connectFind(words: string, lists: readonly PublicList[], limit = 20): Promise<Said> {
  const hits = await Promise.all(lists.filter(list => list.holds !== "skills").map(async list => ({ list, found: await list.search(words, limit) })))
  const all = hits.flatMap(({ found }) => found).slice(0, limit)
  return { says: all.length ? all.map(hit => `${hit.source}  ${hit.title}: ${hit.says} (${hit.known.join("; ")})`) : [`Nothing was found for ${quote(words)}. You can also give the address of a server.`], data: { connectors: all } }
}

/** Asks the service what it can do. It calls none of its tools and changes nothing here. A key goes along only when a person asks: the hosts at which they allowed it are the ones it can go to. */
export async function connectLook(whole: Extended, words: ConnectWords, by: Principal | null = null): Promise<Done & { tried: Tried; draft: Draft }> {
  const draft = draftFor(words), key = missingKey(whole, draft), named = draft.entry["x-daychain"]?.key?.secret, unused = named && !key && !/^person:./.test(by ?? "") ? [`The key ${named} was not used for this. It goes there only when a person asks.`, `They can do that with: daychain connectors:add ${words.what}`] : []
  // Without its key only some services say what they offer, so it is asked all the same.
  const tried = await whole.try(draft, by), rows = rowsOf(draft, tried.tools), { title } = draft
  return {
    ok: tried.ok && key === null, tried, draft, data: { name: draft.name, title, tools: rows, needs: key, signIn: tried.signIn, version: tried.version },
    says: [...(draft.from ? [draft.from.use, `It reads: ${draft.from.reads} It changes: ${draft.from.changes}`] : draft.like ? [`Nobody at Daychain has looked at this service. What is asked there are Daychain's own questions, as for ${draft.like.title}.`] : ["Nobody at Daychain has looked at this service. What it says about itself is not checked."]), ...tried.says, ...unused, ...rows.map(lineOf), ...(key && !tried.signIn?.ways.length ? keySays(key) : []), ...(tried.signIn?.ways.length ? ["You can sign in there. The page opens when you connect it."] : [])],
  }
}

// ── Adding and changing ──────────────────────────────────────────────────────

/** Every word that agents will read about the tools that are on. Those that Daychain does not know come first and one by one. For its own functions there are no words of others. */
const strangeWords = (tools: readonly LiveTool[], of: Known, title: string): Card["shows"] => {
  if ((of.from ?? of.like)?.kind === "own") return []
  const on = tools.filter(tool => ruleOf(of.entry, tool.name) !== "off"), known = on.filter(tool => knownOf(of, tool.name))
  return [
    ...on.filter(tool => !known.includes(tool)).map(tool => ({ label: `What it says about ${visible(tool.name)}`, text: wordsOf(tool), strange: true })),
    ...(known.length ? [{ label: `What ${title} tells agents about them`, text: known.map(tool => `${tool.name}\n${wordsOf(tool)}`).join("\n\n"), strange: true }] : []),
  ]
}
/** What runs without a question although Daychain does not know it. That is the choice of the owner, so it stands on the card by name. */
const unasked = (tools: readonly LiveTool[], of: Known): string[] => tools.flatMap(tool => {
  const rule = ruleOf(of.entry, tool.name), name = visible(tool.name)
  if (knownOf(of, tool.name) || rule === "off" || rule === "ask") return []
  if (tool.hints.destroys) return [`${name} asks you each time all the same: it says of itself that it deletes or overwrites.`]
  return [`Agents use ${name} ${rule === "goal" ? "with one yes for a whole goal" : "without a question"}, because you chose that. Daychain does not know it. ${hintOf(tool)}${tool.hints.reads ? ", and nobody has checked that" : ""}.`]
})
/** A key that came with the service and not from a person: the owner of a factory may never have heard of it. */
const givenKey = (whole: Extended, entry: ConnectorEntry): string[] => { const name = entry["x-daychain"]?.key?.secret; return name && keyOf(whole, name)?.place?.in === "given" ? [`Nobody typed the key ${name} in here. Whoever runs this server gave it, and said to which hosts it may go.`] : [] }

/** `signing` is used only when the service wants somebody to sign in and nobody has yet. */
export async function connectAdd(whole: Extended, words: ConnectWords, agree: Agree, { by, via }: By, signing?: SigningIn): Promise<Done> {
  let look = await connectLook(whole, words, by)
  const ways = look.tried.signIn?.ways ?? []
  if (!look.ok && signing && ways.length) {
    const ended = await signedIn(whole, look.draft, look.tried, signing, ways, by)
    if (ended.state !== "done") return { ok: false, says: [ended.says || "Nobody has signed in, so nothing was connected."], data: { ...look.data, signIn: ended.state } }
    look = await connectLook(whole, words, by)
  }
  const { ok, tried, draft, says, data } = look
  if (!ok) return { ok: false, says, data }
  const chosen = Object.keys(draft.entry["x-daychain"]?.tools ?? {}), { title } = draft
  if (!chosen.length) return { ok: false, data, says: [...says, "Choose what agents may use there, by name. Each one that Daychain does not know asks you each time, unless you say that it only reads."] }
  if (Object.hasOwn((await entries(whole)).all, draft.name)) fail(`there is a connector ${draft.name} already`, "Change what agents may do there, or give this one another name.")
  const change = valueOf(await addConnector(whole.where, { ...draft, tried }))
  return takeIn(whole, change, { title: `Connect ${title}?`, shows: strangeWords(tried.tools, draft, title), mind: [...unasked(tried.tools, draft), ...givenKey(whole, draft.entry), ...(draft.from?.mind ?? ["Nobody at Daychain has looked at this service."])], answers: [{ key: "yes", label: "Connect" }, { key: "no", label: "Do not connect" }], done: [`${title} is connected. Sessions that begin now can use it.`] }, agree, by, via)
}

/** The entries as they stand in factory.yaml. */
async function entries(whole: Extended): Promise<{ all: Record<string, ConnectorEntry>; text: string }> {
  const opened = await openTree(whole.where)
  if (!opened.ok) return valueOf(opened)
  const text = (textOf(opened.reading.files.get("factory.yaml")!) ?? "").replace(/\r\n?/g, "\n"), value = valueAt(text, ["mcpServers"])
  return { text, all: isMap(value) ? value as Record<string, ConnectorEntry> : {} }
}
async function known(whole: Extended, name: string): Promise<{ entry: ConnectorEntry; from: Entry | null; like: Entry | null; text: string; now: ResolvedConnector; title: string }> {
  const { all, text } = await entries(whole), entry = Object.hasOwn(all, name) ? all[name]! : null, now = (whole.resolution().asked?.connectors ?? []).find(item => item.name === name)
  if (!entry || !now) return fail(`there is no connector ${quote(name)} in this factory`, Object.keys(all).length ? `There are: ${few(Object.keys(all), 20)}.` : "Look for one with daychain connectors:find.")
  const from = entryOf(now)
  return { entry, from, like: from ? null : catalogue.find(item => item.kind === "own" && item.name === now.from) ?? null, text, now, title: titleOf(now, name) }
}
/** The tools of a connector in the words that were approved, as they are kept on this machine. */
function keptTools(whole: Extended, now: ResolvedConnector): LiveTool[] {
  const folder = connectorsFolder(whole.where), texts = folder ? openTexts(folder) : null
  return Object.values(now.pin?.tools ?? {}).flatMap(digest => { const text = texts?.read(digest) ?? null; return text === null ? [] : fromKept(text, digest) ?? [] })
}

/** One tool of a connector: off, or how agents may use it, and which of them. Another word on the same tools needs no new look at the service. */
export async function connectAllow(whole: Extended, name: string, want: { tool: string; rule: ToolRule | "off"; roles?: Role[] }, agree: Agree, { by, via }: By): Promise<Done> {
  const { from, like, text, now, entry, title } = await known(whole, name), { tool, rule, roles } = want, offered = Object.keys(now.pin?.tools ?? {})
  if (!offered.includes(tool)) fail(`${title} has nothing called ${quote(tool)}`, offered.length ? `It has: ${few(offered, 40)}. Is it new there? Then take over what changed: daychain connectors:test ${name}` : "It was not tried yet.")
  const path = ["mcpServers", name, "x-daychain", "tools"], before = entry["x-daychain"]?.tools ?? {}
  if (rule === "off" && !Object.hasOwn(before, tool)) return { ok: false, says: [`${tool} is off already.`], data: { changed: [] } }
  const next = rule === "off" ? Object.fromEntries(Object.entries(before).filter(([one]) => one !== tool)) : { ...before, [tool]: roles ? { rule, roles } : rule }
  // A tool can be given only to roles that its connector is for. A role that is new here is added there too, and gets nothing else by it: the others keep whom they have.
  const mine = entry["x-daychain"]?.roles ?? [...MAKERS], more = (rule === "off" ? [] : roles ?? []).filter(role => !mine.includes(role))
  const kept = more.length ? Object.fromEntries(Object.entries(next).map(([one, given]) => [one, typeof given === "string" ? { rule: given, roles: [...mine] } : one === tool || given.roles ? given : { ...given, roles: [...mine] }])) : next
  const change = await rewritten(whole, text, [[path, kept], ...(more.length ? [[["mcpServers", name, "x-daychain", "roles"], [...mine, ...more]] as Rewrite] : [])], [rule === "off" ? `No agent may use ${tool} at ${title} any more.` : `${tool} at ${title}: it ${RULES[rule]}${roles ? `, for ${roles.map(role => role.replace("_", " ")).join(", ")}` : ""}.`])
  const then = { entry: { ...entry, "x-daychain": { tools: { [tool]: rule } as Record<string, ToolRule> } }, from, like }, words = rule === "off" ? [] : keptTools(whole, now).filter(one => one.name === tool)
  if (rule !== "off" && !words.length) fail(`what ${title} says about ${quote(tool)} is not on this machine, so nobody can read it before the yes`, `Ask it again first: daychain connectors:test ${name}`)
  return takeIn(whole, change, { title: rule === "off" ? `Switch off ${tool} at ${title}?` : `Change what agents may do at ${title}?`, shows: strangeWords(words, then, title), mind: [...unasked(words, then), ...(from?.mind ?? [])] }, agree, by, via)
}

/** Its limits, such as how often it may be called in a day. */
export async function connectLimits(whole: Extended, name: string, limits: Partial<ConnectorLimits>, agree: Agree, { by, via }: By): Promise<Done> {
  const { title, text, entry } = await known(whole, name), next = { ...entry["x-daychain"]?.limits, ...limits }
  return takeIn(whole, await rewritten(whole, text, [[["mcpServers", name, "x-daychain", "limits"], next]], Object.entries(limits).map(([key, value]) => `${key} of ${title}: ${value}.`)), { title: `Change the limits of ${title}?` }, agree, by, via)
}
type Rewrite = [path: string[], value: unknown]
async function rewritten(whole: Extended, text: string, values: Rewrite[], says: string[]): Promise<Change> {
  const opened = await openTree(whole.where)
  if (!opened.ok) return valueOf(opened)
  let after = text
  for (const [path, value] of values) try { after = withValue(after, path, value as Value) } catch (error) { if (!(error instanceof YamlFault)) throw error; return fail(`factory.yaml ${error.message}`, `The value is ${path.join(".")}.`) }
  return valueOf(imagine(opened.reading, whole.where, { "factory.yaml": after }, says)).change
}

/** Looks whether it works and whether it still is what was approved. What is different is taken over after a yes, and is off until then. */
export async function connectTest(whole: Extended, name: string, agree: Agree, { by, via }: By): Promise<Done> {
  const { entry, from, now, title } = await known(whole, name), tried = await whole.try({ name, entry }, by), folder = connectorsFolder(whole.where), texts = folder ? openTexts(folder) : null
  if (!tried.ok) return { ok: false, says: tried.says, data: { name, state: "no_answer", differences: [] } }
  const differences = now.pin ? differencesOf(now.pin, tried.tools, digest => texts?.read(digest as Digest) ?? null) : []
  if (now.pin && !differences.length) return { ok: true, says: [`${title} works, and is as you approved it.`], data: { name, state: "ready", differences } }
  // What is gone there cannot stand in the file any more.
  const there = new Set(tried.tools.filter(tool => tool.fault === null).map(tool => tool.name)), extras = entry["x-daychain"] ?? {}, tools = Object.fromEntries(Object.entries(extras.tools ?? {}).filter(([tool]) => there.has(tool)))
  const change = valueOf(await addConnector(whole.where, { name, from: null, entry: { ...entry, "x-daychain": { ...extras, tools } }, tried }))
  const done = await takeIn(whole, { ...change, says: [`Takes over what ${title} says now. New things there stay off until you switch them on.`] }, { title: `${title} has changed. Take it over?`, shows: differences.map(one => ({ label: `${one.tool}: ${one.what}`, text: one.says.join("\n") || "It is there now, and off.", strange: true })), mind: from?.mind ?? [] }, agree, by, via)
  return { ...done, data: { ...done.data, name, differences } }
}

export async function connectRemove(whole: Extended, name: string, agree: Agree, { by, via }: By): Promise<Done> {
  const { title, now } = await known(whole, name), key = now.key?.secret, others = (whole.resolution().asked?.connectors ?? []).filter(one => one.name !== name && one.key?.secret === key).map(one => one.name)
  return takeIn(whole, valueOf(await removeConnector(whole.where, name)), { title: `Take ${title} away?`, answers: [{ key: "yes", label: "Take it away" }, { key: "no", label: "Leave it" }], done: [`${title} is away, and nothing goes there any more.`, ...(!key ? [] : others.length ? [`The key ${key} stays in the vault, because ${few(others)} ${others.length === 1 ? "uses" : "use"} it too.`] : [`The key ${key} is still in the vault. Remove it with: daychain key:remove ${key}`])] }, agree, by, via)
}

/** At once and without a change of files: nothing goes there any more, or it does again. */
export async function connectSwitch(whole: Extended, name: string, on: boolean, by: Principal): Promise<Done> {
  const { title } = await known(whole, name), who = person(by)
  if (!whole.resolution().inForce?.connectors.some(item => item.name === name)) fail(`${quote(name)} waits for your yes`, "Say yes to it first: daychain trust")
  await (on ? whole.resume(name, who) : whole.pause(name, who))
  return { ok: true, says: [on ? `Agents may use ${title} again.` : `${title} is paused. Nothing goes there until you switch it on again.`], data: { name, on } }
}

// ── What is there ────────────────────────────────────────────────────────────

export function connectList(whole: Extended): Said {
  const states = new Map(whole.state().map(state => [state.name, state])), all = (whole.resolution().asked?.connectors ?? []).map(connector => {
    const waits: ConnectorState = { name: connector.name, state: "not_approved", says: "It waits for your yes.", differences: [], checkedAt: null, today: { calls: 0, usd: 0 } }, state = states.get(connector.name) ?? waits
    return { ...state, title: titleOf(connector, connector.name), address: connector.url, key: connector.key?.secret ?? null, tools: Object.entries(connector.tools).map(([tool, { rule, roles }]) => ({ tool, rule, roles })), limits: connector.limits }
  })
  return { says: all.length ? all.map(one => `${one.name}  ${one.title}: ${one.says} ${count(one.tools.length, "tool")} on${one.key ? `, with the key ${one.key}` : ""}. ${count(one.today.calls, "call")} today.`) : ["Nothing is connected. None of these is switched on until you add it.", `These need no key and no sign-in, and change nothing there: ${OFFERED}.`, "Look at one with daychain connectors:look osv, or search for more with daychain connectors:find"], data: { connectors: all } }
}

/** What a new factory is offered: what Daychain's own list can connect with nothing to fill in, no way to change anything, and no program to run. */
const OFFERED = catalogue.filter(entry => entry.signIn.kind === "none" && !entry.asks.length && entry.changes === "Nothing." && entry.kind !== "image").map(entry => entry.name).join(", ")

/** One of them, with each tool in words, and what is different there now. */
export async function connectGet(whole: Extended, name: string): Promise<Said> {
  const { entry, from, like, now, title } = await known(whole, name), rows = rowsOf({ entry, from, like }, keptTools(whole, now)), one = (connectList(whole).data["connectors"] as Record<string, unknown>[]).find(item => item["name"] === name)!, differences = one["differences"] as ConnectorState["differences"]
  return { says: [`${title}: ${String(one["says"])}`, `It goes to ${now.hosts.join(", ")}${now.key ? `, with the key ${now.key.secret}` : ", without a key"}.`, ...rows.map(lineOf), ...differences.map(item => `${item.tool} is ${item.what === "gone" ? "gone" : item.what} there.`)], data: { connector: one, tools: rows, differences } }
}

/** What agents called there. Never what was in it. */
export function connectCalls(whole: Extended, ask: { connector?: string; before?: number; limit?: number } = {}): Said {
  const lines = whole.calls({ limit: 20, ...ask })
  return { says: lines.length ? lines.map(line => `${new Date(line.at).toISOString().slice(0, 16).replace("T", " ")}  ${line.connector}.${line.tool}, ${line.role.replace("_", " ")} in attempt ${attemptOf(line.attempt)}: ${line.ok ? "worked" : `did not work, ${line.why}`}`) : ["No agent has used a connected service yet."], data: { calls: lines } }
}

// ── Signing in ───────────────────────────────────────────────────────────────

/** Begins it, shows it, and waits until the person is back or the time is over. */
async function signedIn(whole: Extended, draft: Draft, tried: Tried, { way = "browser", show }: SigningIn, ways: SignInWay[], by: Principal): Promise<Pick<SignIn, "state" | "says">> {
  const begun = await whole.vault.signIn.begin(valueOf(signInFor(draft, tried, { way: ways.includes(way) ? way : ways[0]!, by: person(by), owner: { kind: "factory", factory: whole.factory } })))
  let stopped = false
  // For the way "paste" the person gives back the address at which the browser ended.
  const back = await show(begun, () => { stopped = true })
  if (back) return whole.vault.signIn.finish(begun.id, back)
  for (;;) {
    const now = whole.vault.signIn.look(begun.id)
    if (!now) return { state: "failed", says: "This sign-in is over." }
    if (now.state !== "waiting") return now
    if (stopped) { whole.vault.signIn.cancel(begun.id); return { state: "cancelled", says: "Nobody has signed in, so nothing was connected." } }
    await Bun.sleep(500)
  }
}

/** Where the owner signs in, for a service that offers it. Nobody types a password here: that happens at the service itself. */
export async function connectSignIn(whole: Extended, words: ConnectWords, way: SignInWay, by: Principal): Promise<Done & { signIn: SignIn }> {
  const draft = draftFor(words), who = person(by), tried = await whole.try(draft, who)
  const start = valueOf(signInFor(draft, tried, { way, by: who, owner: { kind: "factory", factory: whole.factory } })), signIn = await whole.vault.signIn.begin(start)
  return { ok: true, signIn, says: [`You sign in at ${signIn.host}. Look whether the browser shows exactly this name before you type anything.`, `Open: ${signIn.open}`, ...(signIn.code ? [`Type this code there: ${signIn.code}`] : [])], data: { signIn: { id: signIn.id, open: signIn.open, host: signIn.host, code: signIn.code, state: signIn.state, until: signIn.until } } }
}
