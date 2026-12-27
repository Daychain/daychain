// Connectors, plugins, wishes and secrets of a factory, over the calls. What each one does is in extend/src/commands and vault/src/commands, and its
// form in extend/src/commands/forms.ts. This file opens the factory, says for whom it is done, and takes a yes only to the card that was read.
//
// A program may look, propose and take away. Whatever reaches further waits for a person, and a value of a secret never comes from a program.

import type { CallAt, Caller, Handlers, Trial, Who } from "../../../api/contract"
import type { Input, Output, Role } from "../../../api/operations"
import type { Card, Change, ConnectorLimits, Digest, Extended, Principal, PublicList, Role as Seat, ToolRule } from "../../../extend/contract"
import type { SecretName, Seen, SmallRequest } from "../../../vault/contract"
import * as commands from "../../../extend/src/commands"
import { type Agree, cardDigest, CommandFault, type Done, forms, seen } from "../../../extend/src/commands"
import { lists } from "../../../extend/src/index"
import { catalogue, entryOf } from "../../../extend/src/catalogue"
import { VaultFault } from "../../../vault/src/index"
import { RefusedError } from "../../../vault/src/fault"
import { plainActor } from "../engines/socket"
import { No, no } from "../no"
import { pageOf } from "../page"
import type { Jobs } from "../parts"
import type { Id } from "../protocol"
import { editOf } from "./edits"
import { one } from "./handlers"
import type { Projects } from "./index"
import type { Reach } from "./reach"

type Edit = Output<"plugins.install">
type Connector = Output<"connectors.get">["connector"]
type By = { by: `person:${string}`; via: "app" | "terminal" }
type Here = { id: Id; whole: Extended; me: By; /** Whether whoever decides here is an owner. */ owner: boolean }
/** One change that shows a card first. `ask` runs once to show it and once more to do it. */
type Carded<I, O> = {
  ask(here: Here, input: I, agree: Agree, at: CallAt): Promise<Done>
  /** Why a person decides it, for operations with a `when`. `asks`: how many protections it touches. */
  why?(here: Here, input: I, done: Done): string | null
  /** The yes is for exactly one state that the request itself names, so the card is not worked out twice. */
  bound?: true
  out(here: Here, input: I, done: Done, edit: Edit): O | Promise<O>
  message(input: I): string
}

/** So many requests are remembered with what was read. An older one is looked at again. */
const MOST_ASKS = 1_000, MOST_LINES = 1_000
const later: Agree = async () => null
const principal = ({ id }: Who): `person:${string}` => `person:${plainActor(id)}`
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
const LOCAL = /^\s*(\/|~|\.{1,2}(\/|$)|file:)/i

/** The card as lines. The words of somebody else stand under a line that says so, and none of them is left out. */
const linesOf = ({ title, says, shows, mind }: Card): string[] => [
  title, ...says, ...shows.flatMap(({ label, text, strange }) => { const lines = text.split("\n"); return strange ? [`${label}, in its own words:`, ...lines.map(line => `  ${line}`)] : lines.length === 1 ? [`${label}: ${text}`] : [`${label}:`, ...lines.map(line => `  ${line}`)] }), ...mind,
].filter(line => line.trim())

/** What a person can put right is said as such, whoever found it. */
async function told<T>(work: () => Promise<T> | T): Promise<T> {
  try { return await work() } catch (error) {
    if (error instanceof No) throw error
    if (error instanceof CommandFault) { const says = error.problems.map(({ what, fix }) => `${capital(what)}. ${fix}`).join(" "); return no(/^there is no (?!key)|^nothing here came from/i.test(error.problems[0]?.what ?? "") ? "not-found" : "refused", says) }
    if (error instanceof VaultFault || error instanceof RefusedError) return no(/^There is no secret called/.test(error.message) ? "not-found" : "refused", error.message)
    throw error
  }
}

export function extendHandlers({ projects, reach, jobs, lists: folder, searched = () => [], keysChanged, now = Date.now }: {
  projects: Projects; reach: Reach; jobs: Pick<Jobs, "start">
  /** Where a list that is searched on this computer is kept. */
  lists: string
  /** The public lists that an owner has switched on for this factory. */
  searched?: (factory: string) => readonly PublicList["id"][]
  /** A value is new, or is gone: the engines hear of it at once. */
  keysChanged(): Promise<void>
  now?: () => number
}): Handlers {
  /** What was read before the yes: for a request by its id, and for a person who has just shown that they are there by the call itself. */
  const asked = new Map<Id, Digest>(), read = new WeakMap<CallAt, Digest>(), signing = new Map<string, Id>()

  async function open(project: Id | undefined, at: CallAt, changes = false): Promise<Here> {
    const id = one(projects, project), where = projects.where(id) ?? no("not-now", "This project is not set up yet. It needs a few answers first."), { caller } = at
    const whole = await told(async () => await reach.of(where)) ?? no("not-now", "The vault of this factory is not open, so nothing is connected and no key can be used. factory.troubles says why.")
    if (caller.kind === "nobody") return no("signed-out", "This needs a sign-in.")
    const given = caller.kind === "program" ? caller.program.grant.projects : null, { tree } = projects.row(id)
    if (changes && !at.yes && given && projects.rows().some(row => row.id !== id && row.tree === tree && row.archived === null && !given.includes(row.id))) no("not-allowed", "Another project has the same factory, and this program was not given it. Ask the person.")
    const who = at.yes ?? caller.person
    return { id, whole, me: { by: principal(who), via: caller.surface === "command" ? "terminal" : "app" }, owner: who.role === "owner" }
  }
  /**
   * Sends a key along only when a person asks for this look themselves, when the address is one that Daychain knows and nobody has filled in, or when
   * this very key goes to this very address already. A program could have it sent to any other path of the service otherwise.
   */
  const looker = ({ me, whole }: Here, words: commands.ConnectWords, { caller, yes }: CallAt): Principal => {
    if (yes || caller.kind === "person") return me.by
    try {
      const { from, entry } = commands.draftFor(words), key = entry["x-daychain"]?.key?.secret
      return (from && !words.filled) || (whole.resolution().inForce?.connectors ?? []).some(one => one.url === entry.url && one.key?.secret === key) ? me.by : programOf(caller)
    } catch { return programOf(caller) }
  }
  const programOf = (caller: Caller): Principal => (caller.kind === "program" ? `program:${plainActor(caller.program.id)}.for.${plainActor(caller.person.id)}` : "system")

  /** Shown, decided and done. Between the yes and the writing nothing may have become different. */
  function carded<I extends { project?: Id | undefined }, O>(it: Carded<I, O>) {
    const look = async (input: I, at: CallAt) => {
      const here = await open(input.project, at, true), found: { change: Change | null } = { change: null }
      const done = await told(() => it.ask(here, input, async (_, change) => { found.change = change ?? null; return null }, at)), card = done.data["card"] as Card | undefined
      return { here, done, card: card ?? null, change: found.change }
    }
    const remember = (at: CallAt, card: Card): void => {
      const digest = cardDigest(card)
      if (!at.ask) { read.set(at, digest); return }
      asked.set(at.ask, digest)
      if (asked.size > MOST_ASKS) asked.delete(asked.keys().next().value!)
    }
    return {
      async would(input: I, at: CallAt): Promise<Omit<Trial, "asks" | "problem">> {
        const { here, done, card, change } = await look(input, at), says = done.says.join(" ")
        if (!card) return { would: done.says, possible: done.ok, costs: null, files: [], ...(done.ok ? {} : { why: says || "Nothing would be different." }) }
        remember(at, card)
        return { would: linesOf(card), possible: true, costs: null, files: change ? editOf(here.whole.where, change, { needsYes: false, written: false }).files.map(({ path, diff }) => ({ path, diff })) : [] }
      },
      async decides(input: I, at: CallAt): Promise<string | null> {
        const { here, done, card } = await look(input, at)
        if (card) remember(at, card)
        return it.why ? it.why(here, input, done) : null
      },
      async run(input: I, at: CallAt): Promise<O> {
        const here = await open(input.project, at, true), known = at.ask ? asked.get(at.ask) : read.get(at), edit: Edit = { says: [], files: [], needsYes: false, written: false }
        let agree: Agree
        if (known !== undefined) agree = seen(known)
        else if (at.ask) return no("changed", "Nobody has read what this does now. Look at it again.")
        else if (it.bound && at.caller.kind === "person") agree = async () => true
        else {
          // Nobody had to be asked. That holds only as long as no protection is touched.
          const first = await look(input, at)
          if (!first.card) return first.done.ok ? it.out(here, input, first.done, edit) : no("refused", first.done.says.join(" ") || "Nothing would be different.")
          if (Number(first.done.data["asks"] ?? 0) > 0 || it.why?.(here, input, first.done)) no("person-only", "Only a person decides this.")
          agree = seen(cardDigest(first.card))
        }
        // How the files were is read before they are written, because afterwards it is gone.
        const done = await told(() => it.ask(here, input, async (card, change) => { const yes = await agree(card, change); if (yes && change) Object.assign(edit, editOf(here.whole.where, change, { needsYes: false, written: true })); return yes }, at))
        if (at.ask) asked.delete(at.ask)
        if (!done.ok) return done.data["card"] ? no("changed", "It is not as it was when this was shown. Look at it again.") : no(done.data["moved"] ? "changed" : "refused", done.says.join(" ") || "Nothing was changed.")
        if (edit.written) edit.needsYes = (await projects.took(here.id, it.message(input))).state === "waiting"
        return it.out(here, input, done, { ...edit, says: done.says })
      },
    }
  }

  // ── Connectors ─────────────────────────────────────────────────────────────

  const formOf = ({ whole }: Here, name: string): Connector => forms.connectorForms(whole).find(item => item.id === name) ?? no("not-found", `There is no connector ${JSON.stringify(name)} in this factory. connectors.list shows them.`, { at: "connector" })
  const now_ = ({ whole }: Here, name: string) => (whole.resolution().asked?.connectors ?? []).find(item => item.name === name) ?? null
  const limitsOf = (limits: Input<"connectors.change">["limits"]): Partial<ConnectorLimits> => Object.fromEntries(Object.entries(limits ?? {}).filter(([, value]) => value !== undefined))
  /** "url=https://git.example.com", as a call that only reads can give it. */
  const filledIn = (all: readonly string[] = []): Record<string, string> => Object.fromEntries(all.map(one => { const at = one.indexOf("="); return at > 0 ? [one.slice(0, at).trim(), one.slice(at + 1)] : no("wrong", "Write it as name=value.", { at: "filled" }) }))
  /** What is no role is refused with the entry, in the words of extend/. */
  const seats = (roles: readonly string[]): Seat[] => roles as Seat[]
  const wordsOf = ({ connector, name, like, filled, secret, tools, roles, limits }: Input<"connectors.add">): commands.ConnectWords => ({
    what: connector, ...(name === undefined ? {} : { name }), ...(like === undefined ? {} : { like }), ...(filled ? { filled: filled as Record<string, string> } : {}), ...(secret === undefined ? {} : { key: secret }), ...(roles ? { roles: seats(roles) } : {}), ...(limits ? { limits: limitsOf(limits) } : {}),
    ...(tools ? { tools: Object.fromEntries(Object.entries(tools as Record<string, ToolRule | "off">).filter(([, rule]) => rule !== "off")) as Record<string, ToolRule> } : {}),
  })
  const NEW_WORDS = "What it says about its tools is told to agents, and is different now."

  const adding = carded<Input<"connectors.add">, Connector>({
    ask: (here, input, agree, at) => commands.connectAdd(here.whole, wordsOf(input), agree, { ...here.me, by: looker(here, wordsOf(input), at) }),
    out: (here, input) => formOf(here, input.name ?? commands.draftFor(wordsOf(input)).name),
    message: ({ connector }) => `Connect ${connector}`,
  })
  const allowing = carded<Input<"connectors.allow">, Connector>({
    ask: ({ whole, me }, { connector, tool, rule, roles }, agree) => commands.connectAllow(whole, connector, { tool, rule, ...(roles ? { roles: seats(roles) } : {}) }, agree, me),
    why: (_, __, { data }) => (Number(data["asks"] ?? 0) > 0 ? "Agents may do more there, or are asked about less." : null),
    out: (here, { connector }) => formOf(here, connector), message: ({ connector, tool }) => `Change what agents may do with ${tool} at ${connector}`,
  })
  const limiting = carded<Input<"connectors.change">, Connector>({
    ask: ({ whole, me }, { connector, limits }, agree) => commands.connectLimits(whole, connector, limitsOf(limits), agree, me),
    why: (here, { connector, limits }, { data }) => { const old = now_(here, connector)?.limits; return Number(data["asks"] ?? 0) > 0 || (old && Object.entries(limitsOf(limits)).some(([key, value]) => value > old[key as keyof ConnectorLimits])) ? "A limit is raised." : null },
    out: (here, { connector }) => formOf(here, connector), message: ({ connector }) => `Change the limits of ${connector}`,
  })
  const testing = carded<Input<"connectors.test">, Connector>({
    // Only an owner takes over what is different. Everybody else learns that it is.
    ask: async (here, { connector }, agree, at) => {
      const done = await commands.connectTest(here.whole, connector, agree, { ...here.me, by: at.yes || at.caller.kind === "person" ? here.me.by : programOf(at.caller) })
      return done.ok || done.data["state"] === "no_answer" ? { ...done, ok: true, data: { ...done.data, card: undefined } } : done
    },
    why: (_, __, { data }) => (data["card"] ? NEW_WORDS : null),
    out: (here, { connector }, { data, says }) => ({ ...formOf(here, connector), ...(data["state"] === "no_answer" ? { state: "no_answer" as const, says: says.join(" ") } : data["state"] === "ready" ? { state: "ready" as const, says: says.join(" ") } : {}) }),
    message: ({ connector }) => `Take over what ${connector} says now`,
  })
  const parting = carded<Input<"connectors.remove">, Connector>({
    ask: ({ whole, me }, { connector }, agree) => commands.connectRemove(whole, connector, agree, me),
    out: (_, { connector }, { says }) => ({ id: connector, name: connector, about: "", from: "own", state: "off", says: says.join(" "), rights: [], sends: [], secrets: [], tools: [] }), message: ({ connector }) => `Take ${connector} away`,
  })
  /** Limits stand in the files, and whether it is used now is kept beside them. */
  const switchSays = ({ connector, on }: Input<"connectors.change">): string[] => (on === undefined ? [] : [on ? `Agents may use ${connector} again.` : `${connector} is paused. Nothing goes there until it is switched on again.`])
  const hasLimits = ({ limits }: Input<"connectors.change">): boolean => Object.keys(limitsOf(limits)).length > 0

  // ── Plugins ────────────────────────────────────────────────────────────────

  /** A folder of this computer is opened only for a person who owns the factory: a program would learn from the answer what stands in it. */
  const sourceOf = (source: string, { caller }: CallAt): { address: string } => (LOCAL.test(source) && !(caller.kind === "person" && caller.person.role === "owner") ? no("person-only", "A folder of the factory's computer is opened only when an owner asks for it. Give the address of a repository.", { at: "source" }) : { address: source })
  const packageOf = async ({ whole }: Here, id: string): Promise<string> => (await forms.pluginForms(whole)).find(item => item.id === id || item.source === id || item.name === id)?.source ?? (/^(skill|shared)[ /]/.test(id) ? id.replace(" ", "/") : no("not-found", `Nothing here came from ${JSON.stringify(id)}. plugins.list shows what did.`, { at: "plugin" }))
  const edits = (_: Here, __: unknown, ___: Done, edit: Edit): Edit => edit
  const moved = (done: Done, digest: string): Done => (done.data["offer"] !== undefined && done.data["offer"] !== digest ? { ...done, ok: false, data: { moved: true }, says: ["What is at this address now is not what was shown. Look at it again."] } : done)

  // ── Wishes ─────────────────────────────────────────────────────────────────

  const wishOf = ({ whole }: Here, id: string): Output<"wishes.add"> => forms.wishForms(whole).find(item => item.id === id) ?? no("not-found", `There is no wish ${JSON.stringify(id)}. wishes.list shows them.`, { at: "wish" })

  // ── Secrets ────────────────────────────────────────────────────────────────

  const roleOf = (caller: Caller): Role => { if (caller.kind === "nobody") return "viewer"; const all: Role[] = ["viewer", "member", "owner"], mine = all.indexOf(caller.person.role); return all[caller.kind === "program" ? Math.min(mine, all.indexOf(caller.program.grant.role)) : mine]! }
  const secretsOf = ({ whole, me }: Here, role: Role): Seen[] => whole.vault.see({ person: me.by, role }, whole.factory)
  /** The nearest one of this name that this factory can use, and never one of another factory. */
  const secretOf = (here: Here, name: string): Seen => { const all = secretsOf(here, "owner").filter(item => item.name === name), order = ["factory", "project", "machine", "person"]; return all.sort((a, b) => order.indexOf(a.owner.kind) - order.indexOf(b.owner.kind))[0] ?? no("not-found", `There is no secret called ${name} here. secrets.list shows the names.`, { at: "name" }) }
  const shownSecret = (here: Here, name: string, { caller }: CallAt): Output<"secrets.set"> => forms.secretForm(secretsOf(here, roleOf(caller)).find(item => item.id === secretOf(here, name).id) ?? secretOf(here, name))
  /** One that was only prepared has an id already, and still nothing in it. */
  const nothingYet = ({ state, name }: Seen): void => { if (state === "missing") no("not-now", `${name} has no value yet. A person puts it in with: daychain key:add ${name}`) }
  /** The smallest request that shows whether it works: of the service in Daychain's list, or the list of models. */
  const smallFor = ({ whole }: Here, name: SecretName): SmallRequest | undefined => {
    const all = whole.resolution().inForce ?? whole.resolution().asked
    for (const connector of all?.connectors ?? []) if (connector.key?.secret === name) { const signIn = entryOf(connector)?.signIn; if (signIn?.kind === "key" && connector.key.put) return { ...signIn.check, put: connector.key.put } }
    for (const { url, key, speaks } of Object.values(all?.providers ?? {})) if (key === name && url) { const base = url.replace(/\/+$/, ""); return speaks === "anthropic" ? { method: "GET", url: `${base.endsWith("/v1") ? base : `${base}/v1`}/models`, put: { header: "x-api-key", before: "" } } : { method: "GET", url: `${base}/models`, put: { header: "authorization", before: "Bearer " } } }
    return undefined
  }
  const stopsOf = ({ whole }: Here, secret: Seen): string[] => whole.vault.stops(secret.id)

  return {
    "connectors.find": { run: async ({ project, find = "", after, limit }, at) => { const { whole } = await open(project, at); return pageOf(forms.foundConnectors((await told(() => commands.connectFind(find, lists({ folder, on: [...searched(whole.factory)] }), MOST_LINES))).data["connectors"] as never), { after, limit }) } },
    "connectors.list": { run: async ({ project, after, limit }, at) => pageOf(forms.connectorForms((await open(project, at)).whole), { after, limit }) },
    "connectors.look": {
      async run(input, at) {
        const here = await open(input.project, at), filled = filledIn(input.filled), from = catalogue.find(({ name }) => name === input.connector.trim().toLowerCase())
        if (from?.asks.some(({ name }) => !filled[name]?.trim())) return forms.blankForm(from)
        const { connector, name, like, secret } = input, words = wordsOf({ connector, name, like, secret, ...(input.filled ? { filled } : {}) })
        return told(async () => forms.lookForm(await commands.connectLook(here.whole, words, looker(here, words, at))))
      },
    },
    "connectors.add": { run: adding.run, would: adding.would },
    "connectors.get": {
      async run({ project, connector }, at) {
        const here = await open(project, at), form = formOf(here, connector), { data } = await told(() => commands.connectGet(here.whole, connector))
        return { connector: form, differences: (data["differences"] as { tool: string; what: string; says: string[] }[]).flatMap(({ tool, what, says }) => [`${tool} is ${what}.`, ...says]) }
      },
    },
    "connectors.allow": allowing,
    "connectors.test": {
      ...testing,
      async decides(input, at) { const why = await testing.decides(input, at); return at.caller.kind === "nobody" || at.caller.person.role !== "owner" ? null : why },
      async run(input, at) {
        if ((at.yes ?? (at.caller.kind === "nobody" ? null : at.caller.person))?.role === "owner") return testing.run(input, at)
        const here = await open(input.project, at), { state, differences = [], ...rest } = (await told(() => commands.connectTest(here.whole, input.connector, later, { ...here.me, by: programOf(at.caller) }))).data as { state?: Connector["state"]; differences?: unknown[] }
        return { ...formOf(here, input.connector), ...(state ? { state } : { state: "changed" as const, says: "Something is different there now. An owner looks at it and takes it over." }), ...(rest && differences.length ? { state: "changed" as const } : {}) }
      },
    },
    "connectors.change": {
      async would(input, at) {
        const files = hasLimits(input) ? await limiting.would(input, at) : null
        if (!files) { formOf(await open(input.project, at, true), input.connector); return { would: switchSays(input), possible: input.on !== undefined, costs: null, files: [], ...(input.on === undefined ? { why: "Say what is to be different: `on` or `limits`." } : {}) } }
        return { ...files, would: [...files.would, ...switchSays(input)] }
      },
      async decides(input, at) {
        const more = hasLimits(input) ? await limiting.decides(input, at) : null
        return more ?? (input.on === true && formOf(await open(input.project, at, true), input.connector).state === "paused" ? "Agents can use it again." : null)
      },
      async run(input, at) {
        if (!hasLimits(input) && input.on === undefined) no("wrong", "Say what is to be different: `on` or `limits`.")
        if (hasLimits(input)) await limiting.run(input, at)
        const here = await open(input.project, at, true), { connector, on } = input
        if (on !== undefined) await told(() => commands.connectSwitch(here.whole, connector, on, here.me.by))
        return formOf(here, connector)
      },
    },
    "connectors.remove": { run: parting.run, would: parting.would },
    "connectors.calls": { run: async ({ project, connector, after, limit }, at) => pageOf((await open(project, at)).whole.calls({ limit: MOST_LINES, ...(connector === undefined ? {} : { connector }) }).map(forms.callForm), { after, limit }) },

    "plugins.find": { run: async ({ project, find = "", after, limit }, at) => { const { whole } = await open(project, at); return pageOf(((await told(() => commands.pluginFind(find, lists({ folder, on: [...searched(whole.factory)] }), MOST_LINES))).data["plugins"] as Parameters<typeof forms.foundPlugin>[0][]).map(forms.foundPlugin), { after, limit }) } },
    "plugins.list": { run: async ({ project, after, limit }, at) => { const { whole } = await open(project, at); return pageOf(await told(() => forms.pluginForms(whole)), { after, limit }) } },
    "plugins.look": { async run({ project, source }, at) { const { whole } = await open(project, at); return told(async () => forms.offerForm((await commands.pluginLook(whole, sourceOf(source, at))).offer)) } },
    "plugins.install": carded<Input<"plugins.install">, Edit>({
      bound: true, out: edits, message: ({ source }) => `Take over ${source}`,
      ask: async ({ whole, me }, { source, digest, parts }, agree, at) => {
        const { offer } = await commands.pluginLook(whole, sourceOf(source, at))
        // Exactly this state is fetched again, so what is taken over is what was shown.
        if (offer.id !== digest) return moved({ ok: false, says: [], data: { offer: offer.id } }, digest)
        return moved(await commands.pluginAdd(whole, { source: { ...sourceOf(source, at), ...(offer.source.commit ? { ref: offer.source.commit } : {}), ...(offer.source.path ? { path: offer.source.path } : {}) }, parts: (parts ?? offer.parts.filter(({ kind }) => kind !== "connector").map(({ kind, name }) => `${kind}/${name}`)).map(part => part.replace(" ", "/")) }, agree, me), digest)
      },
    }),
    "plugins.update": carded<Input<"plugins.update">, Edit>({
      bound: true, out: edits, message: ({ plugin }) => `Bring ${plugin} up to date`,
      ask: async (here, { plugin, digest }, agree) => {
        const shown: { card?: Card } = {}, done = await commands.pluginUpdate(here.whole, async (card, change) => { shown.card = card; return agree(card, change) }, here.me, {}, { source: await packageOf(here, plugin), digest })
        return done.ok || !shown.card ? done : { ...done, data: { ...done.data, card: shown.card } }
      },
    }),
    "plugins.switch": carded<Input<"plugins.switch">, Edit>({
      out: edits, message: ({ plugin, on }) => `Switch ${plugin} ${on ? "on" : "off"}`, why: (_, { on }) => (on ? "Its parts work again with their rights." : null),
      ask: async (here, { plugin, on }, agree) => commands.pluginSwitch(here.whole, await packageOf(here, plugin), on, agree, here.me),
    }),
    "plugins.remove": carded<Input<"plugins.remove">, Edit>({ out: edits, message: ({ plugin }) => `Take ${plugin} out`, ask: async (here, { plugin }, agree) => commands.pluginRemove(here.whole, await packageOf(here, plugin), agree, here.me) }),

    "wishes.list": { run: async ({ project, after, limit }, at) => pageOf(forms.wishForms((await open(project, at)).whole), { after, limit }) },
    "wishes.add": {
      async run({ project, what }, at) { const here = await open(project, at), { data } = await told(() => commands.growAdd(here.whole, what, here.me.by)); return wishOf(here, (data["wish"] as { id: string }).id) },
      async would({ project, what }, at) { await open(project, at); const enough = what.trim().length >= 10; return { would: ["It is noted, and made when it was missed often enough or somebody has it made."], possible: enough, costs: null, files: [], ...(enough ? {} : { why: "This says too little. Write a sentence about what is missing." }) } },
    },
    "wishes.build": {
      async would({ project, wish }, at) { const { title } = wishOf(await open(project, at), wish); return { would: [`Models make something for ${JSON.stringify(title)}, another one reads it, and it is tried on earlier work.`, "Nothing that reaches further goes in without a yes."], possible: true, costs: "What the models take, inside the setting budgets.extendUsd.", files: [] } },
      async run({ project, wish }, at) {
        const here = await open(project, at, true), { title } = wishOf(here, wish)
        const job = jobs.start("wishes.build", { project: here.id, by: at.caller, says: `Something is made for ${JSON.stringify(title)}.` }, async () => {
          const done = await told(() => commands.growBuild(here.whole, wish, here.me.by))
          await projects.took(here.id, `Make something for ${title}`)
          if (!done.ok) no("refused", done.says.join(" "))
          return wishOf(here, wish)
        })
        return { data: job, job: job.id }
      },
    },
    "wishes.settle": {
      async would({ project, wish, seen: digest, take }, at) {
        const here = await open(project, at), { data, says } = await told(() => commands.growSettle(here.whole, wish, later, here.me.by)), card = data["card"] as Card | undefined
        const fits = data["seen"] === digest
        return { would: card ? [take ? "Yes, it goes in." : "No, it stays out.", ...linesOf(card)] : says, possible: Boolean(card) && fits, costs: null, files: [], ...(fits ? {} : { why: "What was made is not what you saw. Look at it again with wishes.list." }) }
      },
      async run({ project, wish, seen: digest, take }, at) {
        const here = await open(project, at, true), done = await told(() => commands.growSettle(here.whole, wish, async card => (cardDigest(card) !== digest ? null : take), here.me.by))
        if (done.data["card"]) no("changed", "What was made is not what you saw. Look at it again.", { at: "seen" })
        await projects.took(here.id, `${take ? "Take in" : "Refuse"} what was made for ${wish}`)
        return wishOf(here, wish)
      },
    },
    "wishes.undo": {
      async would({ project, wish }, at) { const { title, state } = wishOf(await open(project, at), wish), possible = state === "in"; return { would: [`What was made for ${JSON.stringify(title)} is taken out.`], possible, costs: null, files: [], ...(possible ? {} : { why: "Nothing of it is in the factory now." }) } },
      async run({ project, wish }, at) { const here = await open(project, at, true); await told(() => commands.growUndo(here.whole, wish, here.me.by)); await projects.took(here.id, `Take out what was made for ${wish}`); return wishOf(here, wish) },
    },
    "wishes.usage": { run: async ({ project, after, limit }, at) => pageOf((await (await open(project, at)).whole.grow.usage()).map(forms.usageForm), { after, limit }) },

    "secrets.list": { run: async ({ project, after, limit }, at) => pageOf(secretsOf(await open(project, at), roleOf(at.caller)).map(forms.secretForm), { after, limit }) },
    "secrets.used": {
      async run({ project, name, after, limit }, at) {
        const here = await open(project, at)
        secretOf(here, name)
        return pageOf(here.whole.vault.record({ secret: name, limit: MOST_LINES }).uses.filter(line => line.factory === here.whole.factory).map(forms.useForm), { after, limit })
      },
    },
    "secrets.prepare": {
      async would({ project, name, about, hosts }, at) { const here = await open(project, at), there = secretsOf(here, "owner").some(item => item.name === name && item.owner.kind === "factory" && item.state !== "missing"); return { would: [`${name} is written down, for ${JSON.stringify(about)}. It has no value until a person puts one in, and can go only to ${hosts.join(", ")}.`], possible: !there, costs: null, files: [], ...(there ? { why: `There is a secret called ${name} already.` } : {}) } },
      async run({ project, name, about, hosts, kind }, at) {
        const here = await open(project, at, true), by = at.caller.kind === "program" ? programOf(at.caller) : here.me.by
        await told(() => commands.keyPrepare(here.whole.vault, { name, about, hosts, ...(kind ? { kind } : {}), owner: { kind: "factory", factory: here.whole.factory } }, by))
        return shownSecret(here, name, at)
      },
    },
    "secrets.set": {
      async run({ project, name, value, about, hosts }, at) {
        if (at.caller.kind !== "person" || at.ask) return no("person-only", "Only a person puts a value in, on the factory's own computer.")
        const here = await open(project, at), there = secretsOf(here, "owner").find(item => item.name === name && item.owner.kind !== "person")
        // A new value for the key that this factory uses now, wherever it belongs. A new name belongs to the factory.
        const owner = there && there.state !== "missing" ? there.owner : { kind: "factory" as const, factory: here.whole.factory }
        await told(() => commands.keySet(here.whole.vault, { name, owner, ...(about === undefined ? {} : { about }), ...(hosts?.length ? { hosts } : {}) }, async () => value, here.me.by, now))
        await keysChanged()
        return shownSecret(here, name, at)
      },
    },
    "secrets.change": {
      async would({ project, name, about, hosts, ends }, at) {
        const secret = secretOf(await open(project, at), name), given = secret.place?.in === "given" && at.caller.kind === "program", possible = !secret.id.startsWith("missing:") && !given
        return {
          would: [...(about === undefined ? [] : [`${name} is for: ${about}`]), ...(hosts?.length ? [`${name} can go only to ${hosts.join(", ")}. Until now it can go to ${secret.hosts?.join(", ") || "no address"}.`] : []), ...(ends === undefined ? [] : [ends === null ? `${name} does not end.` : `${name} ends on ${new Date(ends).toISOString().slice(0, 10)}.`])],
          possible, costs: null, files: [], ...(possible ? {} : { why: given ? "Whoever runs this server gave it. They say where it may go." : `${name} has no value yet.` }),
        }
      },
      async run({ project, name, about, hosts, ends }, at) {
        const here = await open(project, at), secret = secretOf(here, name)
        if (secret.id.startsWith("missing:")) nothingYet(secret)
        if (secret.place?.in === "given" && at.caller.kind === "program") no("person-only", "Whoever runs this server gave it. They say where it may go.")
        await told(() => here.whole.vault.change(secret.id, { ...(about === undefined ? {} : { purpose: about }), ...(hosts?.length ? { hosts } : {}), ...(ends === undefined ? {} : { endsAt: ends }) }, here.me.by))
        await keysChanged()
        return shownSecret(here, name, at)
      },
    },
    "secrets.sign_in": {
      async run({ project, connector, way = "browser", back }, at) {
        const here = await open(project, at), { whole, me } = here, key = `${whole.factory}\n${connector}`, begun = signing.get(key), last = begun === undefined ? null : whole.vault.signIn.look(begun)
        const out = ({ open, code, until, state, says }: NonNullable<typeof last>): Output<"secrets.sign_in"> => {
          if (state !== "waiting") signing.delete(key)
          return { url: state === "waiting" ? open : "", code: state === "waiting" ? code : null, ends: until, state: state === "cancelled" ? "failed" : state, says: says || (state === "waiting" ? "Open the address, and sign in there. Look at the name of the page before you type anything." : state === "done" ? "The factory is signed in there." : "Nobody has signed in.") }
        }
        if (back !== undefined) return last?.state === "waiting" ? out(await told(() => whole.vault.signIn.finish(begun!, back))) : no("not-now", "No sign-in waits for this. Begin one first.", { at: "back" })
        if (last && (last.state !== "waiting" || last.until > now())) return out(last)
        const known = now_(here, connector), { signIn } = await told(() => commands.connectSignIn(whole, known ? { what: known.url ?? known.from ?? connector, name: known.name } : { what: connector }, way, me.by))
        signing.set(key, signIn.id)
        return out(signIn)
      },
    },
    "secrets.test": {
      async run({ project, name }, at) {
        const here = await open(project, at), secret = secretOf(here, name)
        nothingYet(secret)
        await told(() => here.whole.vault.check(secret.id, here.me.by, smallFor(here, name)))
        return shownSecret(here, name, at)
      },
    },
    "secrets.remove": {
      async would({ project, name }, at) { const here = await open(project, at), secret = secretOf(here, name), possible = !secret.id.startsWith("missing:"); return { would: [`The value of ${name} is deleted from the vault, and nobody can bring it back.`, ...(possible ? stopsOf(here, secret) : [])], possible, costs: null, files: [], ...(possible ? {} : { why: `${name} has no value. The files ask for it, and the entry goes when they do not name it any more.` }) } },
      async run({ project, name }, at) {
        const here = await open(project, at), secret = secretOf(here, name), stopped = secret.id.startsWith("missing:") ? [] : stopsOf(here, secret)
        if (secret.id.startsWith("missing:")) nothingYet(secret)
        const { says } = await told(() => here.whole.vault.remove(secret.id, here.me.by))
        await keysChanged()
        return { stopped, next: says.join(" ") || null }
      },
    },
  }
}
