// What a connection, one of its tools and a key are in words. The service has names for all of it that nobody has to know.

import type { State } from "../states"
import { crewOf } from "../start/crew"
import type { Row } from "./use"

export type Connection = Row<"connectors.list">
export type Tool = Connection["tools"][number]
export type Rule = Tool["rule"]
export type Call = Row<"connectors.calls">

// ── What agents may do there ─────────────────────────────────────────────────

/** From the most careful to the loosest. */
export const RULES: readonly { id: Rule; name: string; says: string }[] = [
  { id: "off", name: "Off", says: "Nobody can use it" },
  { id: "read", name: "Only look", says: "It reads, without a question" },
  { id: "ask", name: "Ask me each time", says: "You see what would be sent, and say yes or no" },
  { id: "goal", name: "Yes, inside a goal", says: "One yes from you counts for the whole goal" },
  { id: "auto", name: "Always", says: "It changes things there, and nobody asks you" },
]
export const ruleOf = (rule: Rule) => RULES.find(({ id }) => id === rule)!
/** All that agents may do at a service, in a few words. */
export function sayMay(tools: readonly Pick<Tool, "rule">[]): string {
  const on = new Set(tools.map(({ rule }) => rule).filter((rule) => rule !== "off"))
  if (!on.size) return "Nothing is allowed yet"
  const looks = on.has("read")
  const then = on.has("auto") ? "changes things without asking you" : on.has("goal") ? "changes things after one yes for each goal" : on.has("ask") ? "asks you before anything else" : null
  if (!then) return "Only looks"
  return looks ? `Looks, and ${then}` : then.charAt(0).toUpperCase() + then.slice(1)
}

/** "search_issues" as words. Only for a tool that nobody described. */
export const plainName = (name: string): string => {
  const words = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[-_./]+/g, " ").trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name
}
/** What a tool does, in the first sentence that somebody wrote about it. */
export const toolTitle = ({ name, about }: Pick<Tool, "name" | "about">): string => about.trim().replace(/\.$/, "") || plainName(name)

// ── Who may ──────────────────────────────────────────────────────────────────

/** Those who look, plan and build: they get what nobody named somebody for. */
export const BUILD = ["explorer", "planner", "coder", "senior", "rescuer"] as const
/** Their word decides whether work is good, so they get something only when somebody names them. The one who tries the product like a customer never does. */
export const JUDGE = ["tester", "reviewer", "signer"] as const

const spaced = (role: string): string => role.replace(/-/g, "_")
export const colleague = (role: string): { name: string; does: string } => crewOf([{ name: spaced(role), about: "" }])[0]!
export const listed = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)
const isAll = (roles: readonly string[], of: readonly string[]): boolean => roles.length === of.length && of.every((each) => roles.includes(each))

/** Who may use something, for the beginning of a sentence. The usual ones have a word together. */
export function sayWho(roles: readonly string[]): string {
  if (!roles.length) return "Nobody"
  if (isAll(roles, BUILD)) return "Those who look, plan and build"
  const named = [...BUILD, ...JUDGE].filter((role) => roles.includes(role))
  const others = roles.filter((role) => !(named as readonly string[]).includes(role))
  return listed([...named, ...others].map((role) => colleague(role).name))
}

// ── How it is ────────────────────────────────────────────────────────────────

/** `says` is ours, because what the service says can come from the other side. That stands under it, as its own words. */
export const HOW: Record<Connection["state"], { mark: State; says: string; means: string }> = {
  ready: { mark: "done", says: "It works", means: "" },
  off: { mark: "todo", says: "It is switched off", means: "Nothing goes there." },
  paused: { mark: "paused", says: "Paused", means: "Nothing goes there until you switch it on again." },
  changed: { mark: "stuck", says: "It is not what you looked at any more", means: "What is different is off until you have seen it. Everything else goes on." },
  sign_in_again: { mark: "stuck", says: "Nobody is signed in there any more", means: "Work that needs it waits, and goes on by itself after you signed in." },
  no_answer: { mark: "away", says: "It does not answer", means: "Work that needs it goes on without it, and we try again by ourselves." },
  not_approved: { mark: "waiting", says: "It waits for your yes", means: "Nothing goes there before that." },
}
/** Those that need somebody stand first. */
const FIRST: readonly Connection["state"][] = ["not_approved", "changed", "sign_in_again", "no_answer", "ready", "paused", "off"]
/** `stuck`: its key is missing or over, which the service does not know before it is asked for something. */
export function inOrder(all: readonly Connection[], stuck: (of: Connection) => boolean = () => false): Connection[] {
  const place = (of: Connection): number => (stuck(of) ? 0 : FIRST.indexOf(of.state))
  return [...all].sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name))
}

const FROM: Record<Connection["from"], string> = {
  daychain: "Daychain knows this service, and has read what each part of it does.",
  public: "Out of a public list. Nobody at Daychain has looked at it.",
  own: "You gave its address. Nobody at Daychain has looked at it.",
}
export const sayFrom = (from: Connection["from"]): string => FROM[from]

/** The line under the name in a list. */
export function sayLine({ state, tools, secrets }: Pick<Connection, "state" | "tools" | "secrets">): string {
  if (state !== "ready") return HOW[state].says
  return `${sayMay(tools)}. ${secrets.length ? "With a key" : "No key"}`
}

/** What one call was. What was in it is never written down. */
export function sayCall({ effect, ok }: Pick<Call, "effect" | "ok">): { mark: State; says: string } {
  if (!ok) return { mark: "wrong", says: effect === "reads" ? "It was not looked up" : "It was refused, and nothing changed there" }
  return { mark: "done", says: effect === "reads" ? "Looked something up" : "Changed something there" }
}

/** What the service is about. That nobody of Daychain looked at it stands beside where it comes from, and only there. */
const UNSEEN = /^Nobody at Daychain has looked at this service\.\s*/
export const sayAbout = ({ about }: Pick<Connection, "about">): string => about.replace(UNSEEN, "")
export const isSaidAlready = (mind: string): boolean => mind.replace(UNSEEN, "") === ""

/** A sentence of the factory that calls a tool by its name for programs says its title here. */
export const sayTitles = (text: string, tools: readonly Tool[]): string => tools.reduce((all, tool) => all.replaceAll(`"${tool.name}"`, `“${toolTitle(tool)}”`), text)
