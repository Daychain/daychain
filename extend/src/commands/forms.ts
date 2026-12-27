// What the functions here know, in the forms of api/operations: one connector, plugin,
// wish or secret as the app, the command and outside agents get it. Whoever answers an
// operation takes a form from here and writes none of its own. forms.test.ts holds each
// against the catalogue. A change of files becomes a "FileChange" with editOf() of the
// service, which also makes the lines of the difference.

import type { Output } from "../../../api/operations"
import type { Seen, UseLine } from "../../../vault/contract"
import type { CallLine, Entry, Extended, Listed, Offer, PartUse, ResolvedConnector } from "../../contract"
import { UNREAD } from "../../grow"
import { proposalCard } from "../../grow/card"
import { entryOf, titleOf } from "../catalogue"
import { allowed } from "../connect/pin"
import { inWords } from "../connect/servers"
import { pluginList } from "./add"
import { cardDigest } from "./common"
import { connectList, type connectLook } from "./connect"

type Item<N extends "connectors.list" | "connectors.find" | "connectors.calls" | "plugins.list" | "plugins.find" | "wishes.list" | "wishes.usage" | "secrets.list" | "secrets.used"> = Output<N>["items"][number]
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
/** The number of a task as the project calls it. The factory counts several projects together. */
const taskOf = (task: string | null): string | null => (task === null ? null : task.slice(task.lastIndexOf(":") + 1))

// ── Connectors ───────────────────────────────────────────────────────────────

/** Every connector that the files name, also one that waits for a yes. */
export function connectorForms(whole: Extended): Item<"connectors.list">[] {
  const states = new Map((connectList(whole).data["connectors"] as { name: string; state: Item<"connectors.list">["state"]; says: string }[]).map(one => [one.name, one]))
  return (whole.resolution().asked?.connectors ?? []).map((connector: ResolvedConnector) => {
    const from = entryOf(connector), title = titleOf(connector, connector.name), listed = from !== null && (title === from.title || connector.from === from.name), { state, says } = states.get(connector.name)!, tools = Object.entries(connector.tools)
    return {
      id: connector.name, name: title, about: listed ? `${from.use} ${from.reads} ${from.changes}` : `Nobody at Daychain has looked at this service.${from ? ` It answers at the same path as a ${from.title}.` : ""}`, from: listed ? "daychain" : "own", state, says,
      rights: inWords(allowed([connector])), sends: tools.length ? [`What agents write into a call goes to ${connector.hosts.join(", ")}.`] : [], secrets: connector.key ? [connector.key.secret] : [],
      tools: tools.map(([name, { rule, roles }]) => ({ name, about: from && Object.hasOwn(from.tools, name) ? from.tools[name]!.does : "", rule, roles })),
    }
  })
}
/** Hits of a search. Nothing of them is known besides what the list says, so they can do nothing yet. The id is what connectors.add takes, so one whose address does not fit in it is left out and not cut. */
export const foundConnectors = (hits: readonly Listed[]): Item<"connectors.find">[] => hits.filter(({ list, source }) => list === "daychain" || source.length <= 120).map(({ list, name, title, says, source, known }) =>
  ({ id: list === "daychain" ? name : source, name: cut(title, 200), about: cut(`${says} (${known.join("; ")})`, 2_000), from: list === "daychain" ? "daychain" : "public", state: "off", says: "It is not connected.", rights: [], sends: [], secrets: [], tools: [] }))
/** One of the list that has to be filled in before anybody can ask it anything. */
export const blankForm = ({ name, title, use, reads, changes, mind, asks }: Entry): Output<"connectors.look"> => ({
  connector: { id: name, name: title, about: `${use} ${reads} ${changes}`, from: "daychain", state: "off", says: "It was not asked yet, because something has to be filled in first.", rights: [], sends: [], secrets: [], tools: [] },
  asks: asks.map(({ label, example }) => cut(`${label}, for example ${example}`, 1_000)), fill: asks.map(({ name, label, example }) => ({ name, about: cut(`${label}, for example ${example}`, 1_000) })), minds: mind.map(line => cut(line, 1_000)), key: null, signIn: [],
})
/** A name in the vault for a service that nobody here knows. */
const keyNameOf = (name: string): string => `KEY_${name}`.toUpperCase().replace(/[^A-Z0-9]+/g, "_").slice(0, 100)
/** What a service would be here, before anything is connected. Each line that is the service's own word says so. */
export function lookForm({ draft: { name, title, from, entry }, tried, data, says }: Awaited<ReturnType<typeof connectLook>>): Output<"connectors.look"> {
  const tools = data["tools"] as { tool: string; does: string; hint: string | null; rule: Item<"connectors.list">["tools"][number]["rule"]; fault: string | null }[], needs = data["needs"] as { secret: string; hosts: string[]; purpose: string; steps: string[] } | null, ways = tried.signIn?.ways ?? [], key = entry["x-daychain"]?.key?.secret, host = entry.url && URL.canParse(entry.url) ? new URL(entry.url).hostname : null
  return {
    connector: {
      id: cut(name, 120), name: cut(title, 200), about: from ? `${from.use} ${from.reads} ${from.changes}` : "Nobody at Daychain has looked at this service. What it says about itself is not checked.", from: from ? "daychain" : "own", state: "off",
      says: tried.ok ? "It answers, and is not connected." : tried.says.join(" ") || "It does not answer.", rights: [], sends: host ? [`What agents write into a call would go to ${host}.`] : [], secrets: key ? [key] : [],
      tools: tools.map(({ tool, does, hint, rule, fault }) => ({ name: tool, about: `${does}.${hint ? ` ${hint}.` : ""}${fault ? ` Cannot be used here: ${fault}.` : ""}`, rule, roles: [] })),
    },
    asks: [
      ...(needs && !ways.length ? [`It needs the key ${needs.secret}, which is not in the vault. It would go only to ${needs.hosts.join(", ")}.`, ...needs.steps] : []), ...(ways.length ? [`Somebody signs in there first${tried.signIn?.at ? `, at ${tried.signIn.at}` : ""}. secrets.sign_in begins it.`] : []),
      ...(tried.ok && tools.length && tools.every(({ rule }) => rule === "off") ? ["Which of its tools agents may use, and how. None is on by itself."] : []),
    ].map(line => cut(line, 1_000)),
    minds: [...(from?.mind ?? ["Nobody at Daychain has looked at this service."]), ...says.filter(line => /^The key \S+ was not used/.test(line))].map(line => cut(line, 1_000)),
    key: needs && !ways.length ? { name: needs.secret, about: cut(needs.purpose, 500), hosts: needs.hosts, steps: needs.steps.map(line => cut(line, 1_000)) }
      : !key && !tried.ok && tried.signIn && !ways.length && host ? { name: keyNameOf(name), about: cut(title, 500), hosts: [host], steps: [`Make a key at ${host} that can do as little as possible.`] } : null, signIn: tried.ok ? [] : [...ways],
  }
}
export const callForm = ({ at, connector, tool, task, effect, ok, why }: CallLine): Item<"connectors.calls"> => ({ at, connector, tool, task: taskOf(task), effect: effect === "read" ? "reads" : "changes", ok, why: cut(why, 500) })

// ── Plugins ──────────────────────────────────────────────────────────────────

/** One for each source: all its parts were taken over from there together, and go or change together. */
export async function pluginForms(whole: Extended): Promise<Item<"plugins.list">[]> {
  const uses = new Map((await whole.grow.usage()).map(use => [use.part, use.opened])), all = new Map<string, Item<"plugins.list">>()
  for (const { part, source, commit, on } of (await pluginList(whole)).data["plugins"] as { part: string; source: string; commit: string | null; on: boolean }[]) {
    const one = all.get(source) ?? { id: cut(source, 120), name: cut(source.replace(/^.*?([^/:]+?)(?:\.git)?$/, "$1"), 200), source: cut(source, 1_000), digest: "", state: "off" as Item<"plugins.list">["state"], parts: [], opened: 0 }
    if (commit && !one.digest.includes(commit)) one.digest = one.digest ? `${one.digest}, ${commit}` : commit
    if (on) one.state = "on"
    one.parts.push(part.replace("/", " "))
    one.opened += uses.get(part.replace(/^skill\//, "skills/")) ?? 0
    all.set(source, one)
  }
  return [...all.values()]
}
export const foundPlugin = ({ list, title, says, source, known }: Listed): Item<"plugins.find"> => ({ name: cut(title, 200), about: cut(says, 2_000), source: cut(source, 1_000), list, looked: !known.some(line => /nobody at daychain/i.test(line)) })
export const offerForm = ({ id, source, title, by, fits, parts, left, reaches, secrets, licence, mind, differences }: Offer): Output<"plugins.look"> => ({
  source: source.source, digest: id, title: cut(title, 200), by: cut(by, 200), fits, parts: parts.map(({ kind, name, says }) => ({ kind, name, says: cut(says, 2_000) })), left: left.map(({ what, why }) => ({ what: cut(what, 500), why })), reaches,
  secrets: secrets.map(({ name }) => name), licence: cut(licence.says, 500), mind, differences: differences && differences.flatMap(({ tool, what, says }) => [`${tool} is ${what}.`, ...says]),
})

// ── Wishes ───────────────────────────────────────────────────────────────────

/** `seen` goes back with the yes, so that nobody agrees to something that changed since. */
export function wishForms(whole: Extended): Item<"wishes.list">[] {
  return whole.grow.wishes().map(({ id, title, missing, tasks, state, note, proposal: made }) => {
    const proposal = made === null ? null : whole.grow.proposal(made)
    return { id, title: cut(title, 300), times: missing.length, tasks, state, made: proposal && { kind: proposal.kind, says: proposal.says.map(line => cut(line, 2_000)), trial: proposal.trial?.verdict ?? null, needsYes: state === "waiting", seen: cardDigest(proposalCard(proposal, state === "in" && note === UNREAD)) } }
  })
}
export const usageForm = ({ part, by, offered, opened, helped }: PartUse): Item<"wishes.usage"> => ({ part: part.replace(/^skills\//, "skill "), by, offered, opened, helped })

// ── Secrets ──────────────────────────────────────────────────────────────────

const user = (by: UseLine["by"]): string => `${by.kind} ${"name" in by ? by.name : "project" in by ? by.project : by.person.slice("person:".length)}`

/** The vault has left out already what this person may not see. A viewer is not even told the kind. */
export const secretForm = ({ id, name, kind, purpose, owner, state, place, hosts, uses, valueAt, endsAt, lastUsed }: Seen): Omit<Item<"secrets.list">, "kind"> & { kind?: Item<"secrets.list">["kind"] } => ({
  id, name, ...(kind ? { kind } : {}), about: purpose, of: owner.kind, whose: owner.kind === "project" ? owner.project : owner.kind === "person" ? owner.person : null, state,
  ...(place ? { place: place.in } : {}), ...(hosts ? { hosts } : {}), ...(uses ? { usedBy: uses.map(({ by }) => user(by)) } : {}), ...(valueAt !== undefined ? { set: valueAt } : {}), ...(endsAt !== undefined ? { ends: endsAt } : {}), ...(lastUsed !== undefined ? { lastUsed: lastUsed?.at ?? null } : {}),
})
export const useForm = ({ at, by, host, result }: UseLine): Item<"secrets.used"> => ({ at, by: user(by), host: host ?? "", ok: typeof result === "number" || result === "handed" })
