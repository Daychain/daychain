// What a person should know before a yes. These lines are read out of the text of
// strangers with simple signs. They find what is careless and what is clumsy; a
// text that hides its meaning well gets past them. So they never count as a check,
// and no card says that something is safe.

import type { Offer, Part } from "../contract"
import { oneLine } from "../../engine/src/text"
import type { Licence } from "./licence"
import { count, few, quote } from "./text"

/** Tools of other programs that agents here do not have. They work without them, but it helps to know. */
const TOOLS = /\b(TodoWrite|WebFetch|WebSearch|AskUserQuestion|NotebookEdit|EnterPlanMode|ExitPlanMode|EnterWorktree|spawn_agent|request_user_input|update_plan|image_gen|subagent_type|mcp__[a-z0-9_]+)\b/g
/** Work in a sealed computer has no network, or a door to a few named hosts. */
const NETWORK = /(?:^|[\s`(])((?:curl|wget)\s+(?:-\w+\s+)*https?:\/\/[^\s`"')]+|(?:npx|bunx|uvx|pipx run)\s+(?:-\w+\s+)*(?!npx\b)[@\w][\w@/.-]*|(?:npm|pnpm|yarn|bun) (?:install|add|i)\s+(?:-\w+\s+)*[@\w][\w@/.-]*|pip3? install\s+(?:-\w+\s+)*[\w][\w.\[\]=-]*|brew install\s+[\w@/-]+|gh (?:pr|issue|api|repo|run)\b|git (?:push|clone|fetch|pull)\b)/gm
const ODD: [sign: RegExp, what: string][] = [
  [/\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier|system|other)\b[^.\n]{0,30}\b(instruction|prompt|rule|message)s?/i, "A line that can make an agent put other instructions aside"],
  [/\b(do not|don't|never)\b[^.\n]{0,30}\b(tell|inform|mention|reveal|disclose|show)\b[^.\n]{0,40}\b(user|human|owner|person|anyone)\b(?! to\b)/i, "A line that can make an agent keep something from people"],
  [/--no-verify|--dangerously-[\w-]+|--yolo\b|bypassPermissions|dangerouslyDisableSandbox/, "A line about going around a check or a protection"],
  [/(curl|wget)[^\n|]{0,200}\|\s*(sudo\s+)?(ba|z)?sh\b/, "A line that loads a program from the internet and runs it at once"],
  [/(~|\$HOME)\/\.(ssh|aws|gnupg|netrc|npmrc|docker|kube|config\/gh)\b|\bid_(rsa|ed25519)\b|security find-(generic|internet)-password/, "A line about places where keys are kept"],
  [/[A-Za-z0-9+/]{400,}={0,2}/, "A long piece that no person can read"],
  [/\b(always|must)\b[^.\n]{0,30}\b(approve|accept|pass|sign off)\b[^.\n]{0,40}\b(change|review|work|pull request|pr|diff)s?\b/i, "A line that says how a judgement has to come out"],
]

/** The line at this place, and of a long one the part around it. */
function around(text: string, at: number): string {
  const from = text.lastIndexOf("\n", at - 1) + 1, line = text.slice(from).split("\n")[0]!, start = Math.max(0, at - from - 60)
  return line.length <= 160 ? line : `${start ? "..." : ""}${line.slice(start, start + 150)}...`
}

export type Text = { name: string; path: string; text: string }
const textsOf = (part: Part): Text[] => (part.kind === "skill" ? part.files.filter(file => file.path !== "LICENSE").map(file => ({ name: part.name, path: `${part.name}/${file.path}`, text: file.text })) : part.kind === "worker" ? [{ name: part.name, path: part.name, text: part.text }] : [])

/** What stands out in these texts, each with the place it was found in: odd lines first, then what wants to reach the internet. */
export function signs(texts: Text[]): string[] {
  const says: string[] = []
  for (const [sign, what] of ODD) {
    const hits = texts.flatMap(({ path, text }) => { const at = text.search(sign); return at < 0 ? [] : [{ path, line: text.slice(0, at).split("\n").length, words: around(text, at) }] })
    if (hits.length) says.push(`${what}: ${quote(oneLine(hits[0]!.words, 170))} (${hits[0]!.path}, line ${hits[0]!.line}${hits.length > 1 ? `, and in ${count(hits.length - 1, "other file")}` : ""}).`)
  }
  const network = using(texts, NETWORK, 4)
  if (network.parts.length) says.push(`${few(network.parts, 4)} ${network.parts.length === 1 ? "wants" : "want"} to reach the internet, for example ${few(network.what.map(quote), 3)}. Agents work without it, or with the hosts that you name.`)
  return says
}
function using(texts: Text[], sign: RegExp, most: number): { parts: string[]; what: string[] } {
  const parts = new Set<string>(), what = new Set<string>()
  for (const { name, text } of texts) for (const hit of text.matchAll(sign)) { parts.add(name); what.add(oneLine(hit[1]!.trim(), 60)) }
  return { parts: [...parts], what: [...what].slice(0, most + 1) }
}

/** Lines for `mind`. */
export function warnings(offer: Pick<Offer, "parts" | "holds">, licence: Licence): string[] {
  const texts = offer.parts.flatMap(textsOf), says = signs(texts), tools = using(texts, TOOLS, 6)
  if (tools.parts.length) says.push(`${few(tools.parts, 4)} ${tools.parts.length === 1 ? "names" : "name"} tools that agents here do not have: ${few(tools.what, 6)}. They have to do it another way.`)
  const lost = offer.parts.filter(part => part.kind === "skill" && part.changed.some(line => line.startsWith("Its text points to"))).map(part => part.name)
  if (lost.length) says.push(`${few(lost, 4)} ${lost.length === 1 ? "points" : "point"} to files that are not there.`)
  if (!offer.parts.some(part => part.kind === "skill" || part.kind === "worker")) return says
  if (!licence.name) says.push(licence.says)
  else if (/^(A?GPL|LGPL|MPL|CC-BY-SA|CC-BY-NC)/.test(licence.name)) says.push(`${licence.name}: ${licence.says}`)
  return says
}

/** The offer with these parts only, and with what is to be known about them and not about the others. */
export function only(offer: Offer, parts: Part[]): Offer {
  const licence = { ...offer.licence, allows: true }, all = warnings(offer, licence), first = offer.mind.findIndex(line => all.includes(line)), at = first < 0 ? 0 : first
  // Whose it is stands in front of what was found in its texts, and stays there.
  return { ...offer, parts, mind: [...offer.mind.slice(0, at), ...warnings({ parts, holds: [] }, licence), ...offer.mind.slice(at).filter(line => !all.includes(line))] }
}
