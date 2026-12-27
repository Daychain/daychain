#!/usr/bin/env bun
// Try it in a terminal, on a factory that is thrown away at the end:
//
//   bun extend/bin/try.ts              type commands, "help" shows them
//   bun extend/bin/try.ts --tour       everything once, one after the other, with a yes to each question
//   bun extend/bin/try.ts --tour public,remote,key,plugin,grow,settings,away    only these parts of it
//
// It makes its own folder with a made-up project, its own vault and its own key for it,
// and touches nothing else: no Keychain, no real factory, no settings of this machine.
// Real are the vault, the way out, the connectors, the engine's tool server and the files
// of the factory. Played are the package registry of the house, the agents (you are one)
// and the models of the workshop, which are a script.
//
//   --keep             leave the folder, to look at the files
//   --keeper <image>   an image with perl, so that connectors with a program of others can be tried in Docker

import { createInterface } from "node:readline"
import type { Card, Resolution, Role, ToolRule } from "../contract"
import { commands, lists } from "../src"
import { visible } from "../src/connect/pin"
import type { Setting } from "../settings"
import { pages, settingOf } from "../settings"
import { agent, openStage, owner, type Stage } from "./stage"

const me = { by: owner, via: "terminal" as const }
const flags = process.argv.slice(2), tour = flags.includes("--tour"), keep = flags.includes("--keep"), parts = tour ? /^[a-z,]+$/.exec(flags[flags.indexOf("--tour") + 1] ?? "")?.[0].split(",") ?? null : null, keeper = flags.includes("--keeper") ? flags[flags.indexOf("--keeper") + 1] ?? null : null
if (flags.includes("--help") || flags.includes("-h")) { console.log((await Bun.file(import.meta.path).text()).split("\n").slice(1, 19).map(line => line.replace(/^\/\/ ?/, "")).join("\n")); process.exit(0) }

const colour = process.stdout.isTTY === true && !process.env["NO_COLOR"]
const paint = (code: number, text: string): string => (colour ? `\x1b[${code}m${text}\x1b[0m` : text), dim = (text: string): string => paint(2, text), bold = (text: string): string => paint(1, text)
/** Words of others can hold marks that move the cursor. They are written out. */
const plain = (text: string): string => text.split("\n").map(line => visible(line.replaceAll("\t", "  "))).join("\n")
/** `say` is for our own words, with their style. `tell` is for everything else. */
const say = (text = ""): void => console.log(text), tell = (text: string): void => say(plain(text))

// ── Asking ───────────────────────────────────────────────────────────────────

const reader = tour ? null : createInterface({ input: process.stdin, output: process.stdin.isTTY ? process.stdout : undefined, terminal: process.stdin.isTTY === true })
const waiting: ((line: string | null) => void)[] = [], typed: string[] = []
let over = false, hide = false
reader?.on("line", line => { const next = waiting.shift(); if (next) next(line); else typed.push(line) })
reader?.on("close", () => { over = true; for (const next of waiting.splice(0)) next(null) })
if (reader && process.stdin.isTTY) { const own = reader as unknown as { _writeToOutput(text: string): void }, write = own._writeToOutput.bind(reader); own._writeToOutput = text => { if (!hide || /^[\r\n]+$/.test(text)) write(text) } }
async function ask(question: string, hidden = false): Promise<string | null> {
  if (typed.length) return typed.shift()!
  if (over || !reader) return null
  if (process.stdin.isTTY) process.stdout.write(question)
  hide = hidden
  const line = await new Promise<string | null>(done => waiting.push(done))
  hide = false
  return line
}

const KEY = `made-up-${crypto.randomUUID()}`
/** On the tour, the key of the house. Otherwise what you type, which is not shown. */
const value = async (question: string): Promise<string> => { if (tour) { say(dim(`${question} ${"•".repeat(12)}`)); return KEY } return await ask(`${question} `, true) ?? "" }

function show(card: Card): void {
  // Whoever answers sees every line. The tour answers by itself, and there only the beginning is shown.
  const long = (text: string): string => { if (!tour) return text; const lines = text.split("\n"); return lines.length > 14 ? `${lines.slice(0, 14).join("\n")}\n… ${lines.length - 14} more lines` : text }
  say(`\n  ${bold(plain(card.title))}`)
  for (const line of card.says) tell(`  ${line}`)
  for (const { label, text, strange } of card.shows) { say(`  ${bold(plain(label))}${strange ? dim("  (words from elsewhere)") : ""}`); tell(long(text).split("\n").map(line => `    ${strange ? "| " : ""}${line}`).join("\n")) }
  for (const line of card.mind) tell(`  Mind: ${line}`)
}
async function agree(card: Card): Promise<boolean> {
  show(card)
  const { label } = card.answers[0]!
  if (tour) { say(`  ${bold(`> ${label}`)}\n`); return true }
  return /^(y|yes)$/i.test((await ask(`  ${label}? [yes/no] `))?.trim() ?? "")
}

// ── What can be typed ────────────────────────────────────────────────────────

type Words = { rest: string[]; of(name: string): string | undefined; list(name: string): string[] | undefined; whole: string }
/** Words with spaces go in quotes. --name takes the next word. */
function wordsOf(line: string): Words {
  const all = [...line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map(([, double, single, bare]) => double?.replace(/\\(.)/g, "$1") ?? single ?? bare ?? ""), rest: string[] = [], named = new Map<string, string[]>()
  for (let at = 0; at < all.length; at++) { const word = all[at]!; if (word.startsWith("--") && word.length > 2) named.set(word.slice(2), [...(named.get(word.slice(2)) ?? []), all[++at] ?? ""]); else rest.push(word) }
  return { rest, whole: line, of: name => named.get(name)?.at(-1), list: name => named.get(name)?.flatMap(item => item.split(",")).map(item => item.trim()).filter(Boolean) }
}
const need = (text: string | undefined, what: string): string => text || (() => { throw new Error(`Say ${what}.`) })()

type Run = (words: Words, at: Stage) => Promise<{ says: string[] }> | { says: string[] }
let attempts = 0
const called = (): string => "the factory Garden"
const connect = (words: Words): commands.ConnectWords => { const { of, list, rest } = words, [name, like, key, tools, roles] = [of("name"), of("like"), of("key"), list("tools"), list("roles")]; return { what: need(rest[0], "what to connect"), ...(name ? { name } : {}), ...(like ? { like } : {}), ...(key ? { key } : {}), ...(tools ? { tools } : {}), ...(roles ? { roles: roles as Role[] } : {}) } }
const from = (words: Words) => ({ address: need(words.rest[0], "from where"), ...(words.of("path") ? { path: words.of("path")! } : {}) })
const typedFor = (key: string, text: string) => { const setting = settingOf(key); return setting ? commands.typedValue(setting, text) : text }

const all: Record<string, { says: string; run: Run }> = {
  "connectors:find": { says: "<words>  look for a service", run: ({ rest }, { folder }) => commands.connectFind(rest.join(" "), lists({ folder, on: [] }), 8) },
  "connectors:look": { says: "<name or address>  ask it what it can do", run: (words, { whole }) => commands.connectLook(whole, connect(words), me.by) },
  "connectors:add": { says: "<name or address> [--tools a,b] [--roles coder,planner] [--name n] [--key NAME] [--like npm]", run: (words, { whole }) => commands.connectAdd(whole, connect(words), agree, me) },
  "connectors:list": { says: "", run: (_, { whole }) => commands.connectList(whole) },
  "connectors:get": { says: "<name>", run: ({ rest }, { whole }) => commands.connectGet(whole, need(rest[0], "which one")) },
  "connectors:allow": { says: "<name> <tool> off|read|ask|goal|auto [--roles coder]", run: ({ rest: [name, tool, rule], list }, { whole }) => commands.connectAllow(whole, need(name, "which one"), { tool: need(tool, "which tool"), rule: need(rule, "how: off, read, ask, goal or auto") as ToolRule | "off", ...(list("roles") ? { roles: list("roles") as Role[] } : {}) }, agree, me) },
  "connectors:change": { says: "<name> on|off", run: ({ rest: [name, on] }, { whole }) => commands.connectSwitch(whole, need(name, "which one"), on !== "off", owner) },
  "connectors:test": { says: "<name>  does it still work as you approved it?", run: ({ rest }, { whole }) => commands.connectTest(whole, need(rest[0], "which one"), agree, me) },
  "connectors:calls": { says: "what agents called there", run: (_, { whole }) => commands.connectCalls(whole) },
  "connectors:remove": { says: "<name>", run: ({ rest }, { whole }) => commands.connectRemove(whole, need(rest[0], "which one"), agree, me) },
  "key:add": { says: "<NAME> --host <host> --about <text>  the value is asked for", run: ({ rest, of, list }, { vault, whole }) => commands.keySet(vault, { name: need(rest[0], "how it is called"), owner: { kind: "factory", factory: whole.factory }, ...(of("about") ? { about: of("about")! } : {}), ...(list("host") ? { hosts: list("host")! } : {}), ...(of("ends") ? { ends: of("ends")! } : {}), called }, value, owner) },
  "key:list": { says: "", run: (_, { vault, whole }) => commands.keyList(vault, { person: owner, role: "owner" }, whole.factory, called) },
  "key:check": { says: "<NAME>", run: ({ rest }, { vault }) => commands.keyCheck(vault, need(rest[0], "which one"), owner) },
  "key:remove": { says: "<NAME>", run: ({ rest }, { vault }) => commands.keyRemove(vault, need(rest[0], "which one"), stops => agree({ title: `Remove ${rest[0]}?`, says: stops, shows: [], mind: [], answers: [{ key: "yes", label: "Remove it" }], needs: "owner" }), owner) },
  "secrets:used": { says: "<NAME>  who used it, and where it went", run: ({ rest }, { vault }) => commands.keyUsed(vault, need(rest[0], "which one")) },
  "tool:find": { says: "<words>  look for skills in public collections", run: ({ rest }, { folder }) => commands.pluginFind(rest.join(" "), lists({ folder, on: [] }), 8) },
  "tool:look": { says: "<address>[@commit] [--path folder]", run: (words, { whole }) => commands.pluginLook(whole, from(words)) },
  "tool:add": { says: "<address>[@commit] [--parts skill/a,skill/b]", run: (words, { whole }) => commands.pluginAdd(whole, { source: from(words), ...(words.list("parts") ? { parts: words.list("parts")! } : {}) }, agree, me) },
  "tool:list": { says: "", run: (_, { whole }) => commands.pluginList(whole) },
  "tool:update": { says: "", run: (_, { whole }) => commands.pluginUpdate(whole, agree, me) },
  "tool:remove": { says: "skill/<name>", run: ({ rest }, { whole }) => commands.pluginRemove(whole, need(rest[0], "which part"), agree, me) },
  "settings:list": { says: "[words or page]", run: ({ rest }, { whole }) => { const text = rest.join(" "); return commands.settingsList(whole, Object.hasOwn(pages, text) ? { page: text as Setting["page"] } : text ? { words: text } : {}) } },
  "settings:get": { says: "<key>", run: ({ rest }, { whole }) => commands.settingsGet(whole, need(rest[0], "which one")) },
  "settings:set": { says: "<key> <value>", run: ({ rest: [key, ...text] }, { whole }) => commands.settingsSet(whole, need(key, "which one"), typedFor(key!, text.join(" ")), agree, me) },
  "settings:reset": { says: "<key>", run: ({ rest }, { whole }) => commands.settingsSet(whole, need(rest[0], "which one"), undefined, agree, me) },
  "settings:check": { says: "", run: (_, { whole }) => commands.settingsCheck(whole) },
  "wishes:list": { says: "what agents missed, and what became of it", run: (_, { whole }) => commands.growList(whole) },
  "wishes:add": { says: "<a sentence>", run: ({ rest }, { whole }) => commands.growAdd(whole, rest.join(" "), owner) },
  "wishes:build": { says: "[wish]  have it made and tried, by a script", run: ({ rest }, { whole }) => commands.growBuild(whole, rest[0] ?? null, owner) },
  "wishes:settle": { says: "<wish>  look at it and answer", run: ({ rest }, { whole }) => commands.growSettle(whole, need(rest[0], "which one"), agree, owner) },
  "wishes:undo": { says: "<wish>", run: ({ rest }, { whole }) => commands.growUndo(whole, need(rest[0], "which one"), owner) },
  "wishes:usage": { says: "", run: (_, { whole }) => commands.growUsage(whole) },
  agent: {
    says: "<role> [task] [tool {\"json\": \"arguments\"}]  be an agent: see its tools, or call one", async run({ rest, whole: line }, { whole }) {
      const role = need(rest[0], "as whom, for example coder") as Role, named = /^[A-Z]\d+$/.test(rest[1] ?? ""), task = named ? rest[1]! : "T1", tool = rest[named ? 2 : 1], json = line.slice(line.indexOf("{")).trim(), session = await agent(whole, ++attempts, role, task)
      try {
        if (!tool) return { says: [`As ${role.replace("_", " ")}, these are found with tool_search:`, ...session.tools.map(item => `  ${item.name}  ${item.hint.split(". ")[0]}`), `Skills it may open: ${skillsOf(whole.resolution(), role)}`] }
        const answer = tool === "tool_search" ? await session.call(tool, { query: rest.slice(named ? 3 : 2).join(" ") }) : await session.call("tool_call", { name: tool, args: line.includes("{") ? JSON.parse(json) as Record<string, unknown> : {} })
        return { says: [answer.isError ? "The tool server says no:" : "The agent gets:", ...answer.text.split("\n").map(text => `  | ${text}`)] }
      } finally { await session.end() }
    },
  },
  house: { says: "what the made-up package registry has seen", run: (_, { house }) => ({ says: [`It is at ${house.url}/npm and lets nobody in without its key.`, ...(house.got.length ? house.got.map(({ path, right, key }) => `  ${path}  ${right ? "with the right key" : key ? "with a wrong key" : "without a key"}`) : ["  Nobody was there yet."])] }) },
  files: { says: "[path]  the files of the factory", async run({ rest }, { root }) { return { says: rest[0] ? (await Bun.file(`${root}/.daychain/${rest[0].replaceAll("..", "")}`).text()).trimEnd().split("\n") : [`${root}/.daychain`, ...[...new Bun.Glob("**/*").scanSync({ cwd: `${root}/.daychain`, dot: true })].sort().map(name => `  ${name}`)] } } },
}
const skillsOf = ({ inForce }: Resolution, role: Role): string => inForce?.crew[role as "coder"]?.skills.map(skill => skill.name).join(", ") || "none"

/** Services that speak the protocol need the official client, which is there after "bun install" in extend/. */
const client = ((): boolean => { try { Bun.resolveSync("@modelcontextprotocol/client", import.meta.dir); return true } catch { return false } })()
const TOUR = (house: string): Record<string, { title: string; lines: string[] }> => ({
  public: { title: "A public service without a sign-in: two of its tools, for one role.", lines: [
    "connectors:find known weaknesses in packages", "connectors:add osv --tools check_package,get_weakness --roles explorer", "agent explorer", "agent coder",
    "agent explorer tool_search weakness of a package version", 'agent explorer osv.check_package {"ecosystem": "npm", "name": "lodash", "version": "4.17.20"}', 'agent explorer osv.check_packages {"packages": []}',
  ] },
  ...(client ? { remote: { title: "Another one, which speaks the protocol that all such services share.", lines: [
    "connectors:look microsoft-learn", "connectors:add microsoft-learn --tools microsoft_docs_search,microsoft_docs_fetch --roles planner", "agent planner", "agent coder",
    'agent planner microsoft-learn.microsoft_docs_search {"query": "azure functions timer trigger"}', 'agent planner microsoft-learn.microsoft_docs_fetch {"url": "https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-timer"}',
    'agent planner microsoft-learn.microsoft_code_sample_search {"query": "timer"}', "connectors:test microsoft-learn",
  ] } } : {}),
  key: { title: "A service that wants a key. The agent never has it.", lines: [
    `connectors:add ${house}/npm --like npm --name house --key HOUSE_NPM --tools get_package --roles coder`,
    'key:add HOUSE_NPM --host 127.0.0.1 --about "Packages of the house"', `connectors:add ${house}/npm --like npm --name house --key HOUSE_NPM --tools get_package --roles coder`,
    'agent coder house.get_package {"name": "plant-names"}', "house", "secrets:used HOUSE_NPM", "connectors:calls",
  ] },
  plugin: { title: "A public plugin, at one exact commit.", lines: [
    "tool:find debugging", "tool:add https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195 --parts skill/systematic-debugging", "tool:list", "agent coder", "agent reviewer",
  ] },
  grow: { title: "Agents miss something, three times in two tasks. The factory makes it, reads it, tries it, and takes it in.", lines: [
    'agent coder T1 missing {"kind": "knowledge", "what": "I did not know how notes on a release are written here.", "instead": "I guessed from the last ones.", "minutes": 6}',
    'agent coder T1 missing {"kind": "knowledge", "what": "How are notes on a release written here?", "instead": "I left them out.", "minutes": 4}', 'agent coder T2 missing {"kind": "knowledge", "what": "I did not know how notes on a release are written here.", "instead": "I asked the planner.", "minutes": 9}',
    "wishes:list", "wishes:build", "wishes:list", "files skills/release-notes/SKILL.md", "agent coder",
  ] },
  settings: { title: "One map of all settings.", lines: ["settings:list spend per day", "settings:get budgets.dayUsd", "settings:set limits.slots 3", "settings:get limits.slots", "settings:reset limits.slots", "settings:set limits.diffLines 2000", "settings:check"] },
  away: { title: "And away again.", lines: ["connectors:remove house", "key:remove HOUSE_NPM", 'agent coder house.get_package {"name": "plant-names"}', "wishes:undo W1", "files"] },
})

// ── The program ──────────────────────────────────────────────────────────────

const stage = await openStage({ key: KEY, say: line => say(dim(line)), keep, keeper })
let bad = 0
async function run(line: string): Promise<void> {
  const [name = ""] = line.trim().split(/\s/, 1), found = Object.hasOwn(all, name) ? all[name]! : null
  if (!found) { say(name === "help" || name === "" ? ["", ...Object.entries(all).map(([word, { says }]) => `  ${word} ${dim(says)}`), `  quit`].join("\n") : plain(`There is no "${name}". Type help.`)); return }
  try { for (const text of (await found.run(wordsOf(line.trim().slice(name.length)), stage)).says) tell(text) } catch (error) { bad++; tell(error instanceof Error ? error.message : String(error)) }
}
const stop = async (code: number): Promise<never> => { reader?.close(); await stage.end(); say(keep ? `The folder is still there: ${stage.folder}` : "The folder, the vault and the key are gone again."); process.exit(code) }
process.on("SIGINT", () => void stop(130))
process.on("SIGTERM", () => void stop(143))
try {
  if (tour) for (const [part, { title, lines }] of Object.entries(TOUR(stage.house.url))) {
    if (parts && !parts.includes(part)) continue
    say(`\n${bold(`── ${title}`)}`)
    for (const line of lines) { say(`\n${bold(`$ daychain ${line}`)}`); await run(line) }
  } else {
    say(`A factory for trying things out is at ${stage.root}\nA package registry of the house is at ${stage.house.url}/npm. Its key is ${KEY}\nType help, or quit.`)
    for (;;) { const line = await ask("\ntry> "); if (line === null || /^(quit|exit)$/.test(line.trim())) break; await run(line) }
  }
} catch (error) { console.error(error); await stop(1) }
await stop(tour && bad ? 1 : 0)
