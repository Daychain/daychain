// What a factory is made of, for people and programs: its models and where they come from, its workers and skills, what it builds on, every setting
// and every protection. Everything is read from the factory files as factory/ puts them together. change.ts has what changes them.

import type { Caller, Handlers } from "../../../api/contract"
import { operation, type Output } from "../../../api/operations"
import { onlySome } from "../../../api/src/rights"
import { nameOf, programs as modelPrograms } from "../../../cli/src/models"
import { settingOf, settings as knownSettings, type Setting as Known } from "../../../extend/settings"
import { explain, findSettings } from "../../../extend/src/settings/index"
import type { Attempt } from "../../../engine/src/contract"
import type { LockedSource, Origin, Provider, Resolution, ResolvedFactory, Setting, Skill, Where } from "../../../factory/src/contract"
import { protections, weaker } from "../../../factory/src/guard"
import { mine, owned, resolve } from "../../../factory/src/index"
import type { Images } from "../engines/images"
import type { KeyRing } from "../engines/keys"
import type { Programs } from "../engines/programs"
import type { EngineSocket } from "../engines/socket"
import { no } from "../no"
import type { Id } from "../protocol"
import { one, personOf } from "./handlers"
import { idOf, type Projects, sentence } from "./index"
import { pageOf } from "../page"
import { versionOf } from "./shape"

type Part = Output<"parts.get">
type Kind = Part["kind"]
export type FactoryHandlerOptions = { projects: Projects; programs: Programs; keys: KeyRing; images: Images; socket: (id: Id) => EngineSocket | null; ask?: typeof fetch }

const from = (origin: Origin): Part["from"] => (origin.layer === "daychain" ? "daychain" : origin.layer === "import" ? "import" : "factory")
const place = ({ file, line }: Origin): string | null => (file === null ? null : line === null ? file : `${file}:${line}`)

export function factoryHandlers({ projects, programs, keys, socket, ask = fetch }: FactoryHandlerOptions): Handlers {
  /** The files as they are now, and what of them is put together. */
  async function open(id: Id | undefined): Promise<{ id: Id; where: Where; resolution: Resolution; factory: ResolvedFactory }> {
    const which = one(projects, id), resolution = await projects.read(which), where = projects.where(which)
    if (!resolution || !where) return no("not-now", "This project is not set up yet. It needs a few answers first.")
    const factory = resolution.asked ?? resolution.inForce
    return factory ? { id: which, where, resolution, factory } : no("not-now", `The factory files cannot be read: ${sentence(resolution.problems.filter(({ level }) => level === "error"))}`)
  }
  /** Every approved or asked factory that whoever asks may know of, each once. A program that was given some projects finds out nothing of the others, so not which services or parts they use either. */
  const factories = (caller: Caller): { id: Id; name: string; factory: ResolvedFactory; approved: boolean }[] => {
    const seen = new Set<string>(), some = onlySome(caller)
    return projects.rows().filter(row => row.archived === null && (!some || some.includes(row.id))).flatMap(row => {
      const found = projects.factory(row.id), factory = found?.inForce ?? found?.asked
      if (!factory || seen.has(row.tree!)) return []
      seen.add(row.tree!)
      return [{ id: row.id, name: row.name, factory, approved: found!.inForce !== null }]
    })
  }
  const placeOf = async (project: Id | undefined): Promise<[Where, Resolution]> => { const { where, resolution } = await open(project); return [where, resolution] }

  // ── Settings ───────────────────────────────────────────────────────────────

  const layerOf = ({ layer, chosen }: Origin, key: string): Output<"settings.get">["setting"]["from"] => (chosen ? "person" : layer === "import" && key.startsWith("enforced.") ? "organization" : layer)
  const settingOut = ({ key, value, origin }: Setting): Output<"settings.get">["setting"] => {
    const map = settingOf(key)
    return { key, value, about: map?.says ?? "A value of the factory files.", from: layerOf(origin, key), where: origin.chosen ? null : place(origin), locked: map?.who === "nobody", protected: map?.guard != null }
  }
  /** One that nobody has set. Null: there is no such thing here. */
  const unsetOut = (resolution: Resolution, key: string): Output<"settings.get">["setting"] | null => { const it = explain(resolution, key); return it && { key, value: it.value, about: it.setting.says, from: "daychain", where: null, locked: it.fixed !== null, protected: it.setting.guard != null } }

  // ── Models ─────────────────────────────────────────────────────────────────

  type ProviderOut = Output<"providers.test">
  /** Asks the provider for its list of models. Nothing of a project goes there, and the key only to the address that the owner approved. */
  async function test(name: string, provider: Provider, owner: { id: Id; factory: ResolvedFactory } | null): Promise<ProviderOut> {
    const out = (state: ProviderOut["state"], says: string): ProviderOut => ({ name, speaks: provider.speaks, url: provider.url, key: provider.key ?? null, local: provider.local ?? false, state, says })
    let key: string | null = null
    if (provider.key) {
      const row = owner && projects.factory(owner.id), part = owner && projects.part(owner.id)
      if (!row?.inForce || !row.factory.id || !part) return out("unknown", "Its key is only used after an owner said yes to the factory.")
      const { values, missing } = await keys.of({ id: row.factory.id, approved: row.inForce }, part.id)
      key = values[provider.key] ?? null
      if (key === null) return out("signed-out", missing.find(item => item.name === provider.key)?.says ?? `Nobody has given ${provider.key} yet.`)
    }
    const base = provider.url.replace(/\/+$/, ""), url = provider.speaks === "anthropic" && !base.endsWith("/v1") ? `${base}/v1/models` : `${base}/models`
    try {
      const answer = await ask(url, { headers: provider.speaks === "anthropic" ? { "anthropic-version": "2023-06-01", ...(key ? { "x-api-key": key } : {}) } : key ? { authorization: `Bearer ${key}` } : {}, redirect: "error", signal: AbortSignal.timeout(15_000) })
      if (answer.status === 401 || answer.status === 403) return out("refused", key ? "It does not take this key." : "It wants a key, and the factory files name none.")
      if (!answer.ok) return out("silent", `It answers with a fault (${answer.status}).`)
      const list = (await answer.json().catch(() => null)) as { data?: unknown[] } | null
      return out("ok", Array.isArray(list?.data) ? `It answers and has ${list.data.length} ${list.data.length === 1 ? "model" : "models"}.` : "It answers.")
    } catch { return out("silent", `${new URL(provider.url).host} does not answer.`) }
  }
  function providersHere(caller: Caller): { name: string; provider: Provider; owner: { id: Id; factory: ResolvedFactory } | null }[] {
    const all = new Map<string, { name: string; provider: Provider; owner: { id: Id; factory: ResolvedFactory } | null }>()
    for (const item of factories(caller)) for (const [name, provider] of Object.entries(item.factory.providers)) if (!all.has(name)) all.set(name, { name, provider, owner: item })
    for (const { provider: name, from } of projects.offers()) if (name && from && !all.has(name)) all.set(name, { name, provider: from, owner: null })
    return [...all.values()]
  }

  const handlers: Handlers = {
    "models.list": {
      async run({ provider, usable, after, limit }, { caller }) {
        const all = new Map<string, Output<"models.list">["items"][number]>(), priced = new Map(factories(caller).flatMap(({ factory }) => Object.entries(factory.models)))
        const put = async (choice: { harness: string; provider: string | null; model: string }, label: string, local: boolean): Promise<void> => {
          const id = idOf(choice), facts = priced.get(choice.provider ? `${choice.provider}/${choice.model}` : choice.model), account = choice.provider ? null : await programs.account(choice.harness)
          if (all.has(id)) return
          const why = account && account.state !== "ok" ? account.says : ""
          all.set(id, { id, label, provider: choice.provider ?? choice.harness, local, price: facts?.price ? { fresh: facts.price.fresh, cached: facts.price.cached, output: facts.price.output } : null, context: facts?.contextTokens ?? null, usable: !why, why })
        }
        for (const offer of projects.offers()) if (offer.model !== null) await put({ harness: offer.harness, provider: offer.provider, model: offer.model }, offer.label, offer.from?.local ?? false)
        for (const { factory } of factories(caller)) for (const { picks } of factory.workers) for (const pick of picks) await put(pick, nameOf(pick), (pick.provider && factory.providers[pick.provider]?.local) || false)
        return pageOf([...all.values()].filter(item => (provider === undefined || item.provider === provider) && (!usable || item.usable)), { after, limit })
      },
    },
    "providers.list": {
      async run({ after, limit }, { caller }) {
        const accounts = await Promise.all(modelPrograms.map(async ({ id }): Promise<ProviderOut> => { const account = await programs.account(id); return { name: id, speaks: "program", url: null, key: null, local: false, state: account?.state === "limit" ? "refused" : account?.state ?? "unknown", says: account?.says ?? "It is not known here." } }))
        const others = providersHere(caller).map(({ name, provider }): ProviderOut => ({ name, speaks: provider.speaks, url: provider.url, key: provider.key ?? null, local: provider.local ?? false, state: "unknown", says: "Nobody has asked it yet. providers.test does." }))
        return pageOf([...accounts, ...others], { after, limit })
      },
    },
    "providers.test": {
      async run({ name }, { caller }) {
        if (modelPrograms.some(({ id }) => id === name)) { const account = (await programs.account(name, true))!; return { name, speaks: "program", url: null, key: null, local: false, state: account.state === "limit" ? "refused" : account.state, says: account.says } }
        const found = providersHere(caller).find(item => item.name === name) ?? no("not-found", `There is no provider ${JSON.stringify(name)}.`)
        return test(name, found.provider, found.owner)
      },
    },
    "accounts.list": { run: async ({ after, limit }) => pageOf((await Promise.all(programs.ids.map(id => programs.account(id)))).flatMap(account => (account ? [account] : [])), { after, limit }) },
    "accounts.sign_in": {
      async run({ program }, at) {
        personOf(at.caller, "sign in to a model program")
        if (!programs.ids.includes(program)) no("not-found", `There is no model program ${JSON.stringify(program)}. There are: ${programs.ids.join(", ")}.`)
        // Whoever waits for this sign-in goes on by itself: the engine looks again after a while, and one that has stopped is woken here.
        try { return await programs.signIn(program, () => void projects.refresh()) } catch (error) { return no("not-now", (error as Error).message) }
      },
    },
    "routing.get": {
      async run({ project }) {
        const { id, factory } = await open(project), part = projects.part(id) ?? factory.projects[0] ?? no("not-now", "The factory files name no project."), rows: Attempt[] = [], engine = socket(id)
        // How often each did well follows from the record of the engine. Without one there is nothing to say yet.
        if (engine) try { for (let after = 0, more = true; more && rows.length < 20_000; ) { const next = await engine.get<Attempt[]>(`/attempts?after=${after}&limit=500`); rows.push(...next); more = next.length === 500; after = next.at(-1)?.id ?? after } } catch {}
        return { roles: Object.entries(part.profile.roles).map(([role, picks]) => ({ role, picks: picks.map((pick, at) => {
          const same = rows.filter(row => row.role === role && row.pick.harness === pick.harness && row.pick.model === pick.model && (row.pick.provider ?? null) === (pick.provider ?? null)), ended = same.filter(row => row.outcome === "accepted" || row.outcome === "refused")
          // The engine calls it by its command. People and every other call here say claude-code.
          return { pick: { program: pick.harness === "claude" ? "claude-code" : pick.harness, provider: pick.provider ?? null, model: pick.model, effort: pick.effort }, tries: same.length, landed: ended.length ? ended.filter(row => row.outcome === "accepted").length / ended.length : null, why: at === 0 ? "It is asked first." : `It takes over when the ${at === 1 ? "one" : `${at}`} before it did not manage.` }
        }) })) }
      },
    },

    "parts.list": { run: async ({ project, kind, after, limit }) => pageOf((await allParts(...await placeOf(project))).filter(part => kind === undefined || part.kind === kind).map(({ text: _, ...part }) => part), { after, limit }) },
    "parts.get": { async run({ project, kind, name }) { const part = await partIn((await open(project)).where, kind, name); return { data: part, version: part.version! } } },
    "imports.list": {
      async run({ after, limit }, { caller }) {
        const all = new Map<string, LockedSource>()
        for (const { factory } of factories(caller)) for (const source of factory.sources) all.set(`${source.source} ${source.path} ${source.digest}`, source)
        return pageOf([...all.values()].map(({ source, path, ref, digest }) => ({ source: `${source}${ref ? `@${ref}` : ""}${path ? ` (${path})` : ""}`, digest, newer: null })), { after, limit })
      },
    },
    "settings.list": {
      async run({ project, find, after, limit }) {
        const { resolution } = await open(project), all = resolution.settings.map(settingOut), words = find?.trim()
        if (!words) return pageOf(all, { after, limit })
        // Whoever looks for something finds it also when nobody has set it yet.
        const unset = (wanted: readonly Known[]) => wanted.flatMap(({ key }) => (key.includes("<") || all.some(item => item.key === key) ? [] : unsetOut(resolution, key) ?? [])), begins = [...all, ...unset(knownSettings)].filter(({ key }) => key.startsWith(words)), shapes = findSettings(words)
        return pageOf(begins.length ? begins : shapes.flatMap(shape => { const set = all.filter(({ key }) => settingOf(key) === shape); return set.length ? set : unset([shape]) }), { after, limit })
      },
    },
    "settings.get": {
      async run({ project, key }) {
        const { resolution } = await open(project), found = resolution.settings.find(item => item.key === key), map = settingOf(key), fixed = (map && (explain(resolution, key)?.fixed ?? keeperOf(map, key))) ?? null
        if (!found) {
          const setting = map && unsetOut(resolution, key), near = findSettings(key.replace(/[^\p{L}\p{N}]+/gu, " ")).slice(0, 3).map(item => item.key)
          return setting ? { data: { setting, below: null, fixed, works: map.state }, version: settingVersion(undefined) } : no("not-found", map && keeperOf(map, key) ? `"${map.title}" does not stand with the settings here. ${keeperOf(map, key)}` : `There is no setting ${JSON.stringify(key)}. ${near.length ? `Did you mean ${near.join(", ")}?` : "settings.list shows all."}`, { at: "key" })
        }
        const [under] = found.under
        return { data: { setting: settingOut(found), below: under ? { value: under.value, from: place(under.origin) ?? under.origin.layer } : null, fixed, works: map?.state ?? (found.followed ? "followed" : "read") }, version: settingVersion(found) }
      },
    },
    "settings.check": {
      async run({ project }) {
        const id = one(projects, project), resolution = (await projects.read(id)) ?? no("not-now", "This project is not set up yet. It needs a few answers first.")
        return { ok: resolution.state === "ready" || resolution.state === "waiting", problems: resolution.problems.map(({ file, line, what, fix }) => ({ where: file ? `${file}${line ? `:${line}` : ""}` : "", what, fix })) }
      },
    },
    "rules.list": {
      async run({ project, after, limit }) {
        const { resolution } = await open(project), asks = new Map(resolution.asks.map(item => [`${item.key} ${item.project}`, item])), agreed = resolution.approval?.values ?? []
        const by = resolution.approval?.by.replace(/^person:/, "") ?? null
        return pageOf(Object.entries(protections).map(([key, { label, risk, stricter }]) => {
          const mine = agreed.filter(value => value.key === key), waits = [...asks.values()].filter(item => item.key === key), less = mine.some(({ value, floor }) => stricter !== "any" && weaker(stricter, value, floor).length > 0)
          return { key, says: `${label}. ${waits.length ? `It waits for a yes: ${waits.flatMap(({ says }) => says).join(" ")}`.slice(0, 600) : less ? `It is less careful than Daychain has it. ${risk}` : "It is as careful as Daychain has it."}`, weaker: less, by: less ? by : null }
        }), { after, limit })
      },
    },
  }
  return handlers
}

// ── Parts ────────────────────────────────────────────────────────────────────

/** What is only worth knowing, such as a value that nothing follows yet, is nothing wrong. */
const wrongIn = ({ problems }: Resolution, file: string): string[] => problems.filter(problem => problem.file === file && problem.level !== "shown").map(({ what, fix }) => `${what}. ${fix}`)
const partVersion = (text: string): string => `sha256:${new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 32)}`
/** As factory/ calls it: the name of its folder, with the import in front when it is one of an import's. */
export const refOf = (kind: Kind, name: string): string => (kind === "blueprint" ? "blueprint" : `${kind}s/${name}`)

function partsOf({ resolution, factory }: { resolution: Resolution; factory: ResolvedFactory }): (Part & { text: string })[] {
  const wrong = (file: string | null): string[] => (file === null ? [] : wrongIn(resolution, file))
  const part = (kind: Kind, name: string, about: string, origin: Origin | null, text: string): Part & { text: string } =>
    ({ kind, name, about: about.slice(0, 2_000), from: origin ? from(origin) : "daychain", file: origin?.file ?? null, text: text.slice(0, 200_000), problems: wrong(origin?.file ?? null), version: partVersion(text) })
  const skills = new Map<string, Skill>()
  for (const seat of Object.values(factory.crew)) for (const skill of seat.skills) skills.set(skill.name, skill)
  const runners = new Map(factory.projects.map(project => [project.runner, project]))
  return [
    ...factory.workers.map(({ name, description, instructions, origins }) => part("worker", name, description, origins.at(-1) ?? null, instructions)),
    ...[...skills.values()].map(({ name, description, body, origin }) => part("skill", name, description, origin, body)),
    ...[...runners].map(([name, { id, profile }]) => part("runner", name, `The computer of ${id}: ${profile.recipe.image}`, resolution.settings.find(item => item.key === `${id}/image`)?.origin ?? null, JSON.stringify(profile.recipe, null, 2))),
    part("blueprint", "way", `The steps of the work: ${factory.blueprint.stages.map(stage => stage.label).join(", ")}`, factory.blueprint.from, JSON.stringify(factory.blueprint, null, 2)),
    ...(["scorers", "benchmarks"] as const).flatMap(kind => factory.shown[kind].map(({ name, description, origin, digest }) => part(kind === "scorers" ? "scorer" : "benchmark", name, description, origin, digest))),
  ]
}
/**
 * All of them. A part of the factory's own has its whole file, as parts.change writes it back, also while something is wrong with it or nobody uses it
 * yet. A part of an import has what it says, because there is no file here to change.
 */
async function allParts(where: Where, resolution: Resolution): Promise<(Part & { text: string })[]> {
  const factory = resolution.asked ?? resolution.inForce, used = factory ? partsOf({ resolution, factory }) : [], steps = await mine(where, "blueprint")
  const own = [...(await owned(where)).filter(({ kind }) => Kinds.includes(kind as Kind)), ...(steps ? [{ kind: "blueprint", name: "way", ...steps }] : [])], left = new Map(own.map(item => [item.kind === "blueprint" ? "blueprint" : item.file, item]))
  const with_ = (part: Part, { file, text }: { file: string; text: string }): Part & { text: string } => ({ ...part, from: "factory", file, text, version: partVersion(text) })
  const known = used.map(part => { const at = part.kind === "blueprint" ? "blueprint" : part.file ?? "", mine = left.get(at); left.delete(at); return mine ? with_(part, mine) : part })
  return [...known, ...[...left.values()].map(item => with_({ kind: item.kind as Kind, name: item.name, about: "Nobody uses it yet.", from: "factory", file: item.file, problems: wrongIn(resolution, item.file), version: "" }, item))]
}
const Kinds: readonly Kind[] = ["worker", "skill", "runner", "scorer", "benchmark"]
/** By its name as the list has it, or by its plain name when it is one of an import's. */
export async function partIn(where: Where, kind: Kind, name: string): Promise<Part> {
  const all = (await allParts(where, await resolve(where))).filter(part => part.kind === kind), plain = (it: string): string => it.replace(/^@[^/]+\//, "")
  return all.find(item => item.name === name) ?? all.find(item => plain(item.name) === plain(name)) ?? no("not-found", `There is no ${kind} ${JSON.stringify(name)}. There are: ${all.map(item => item.name).join(", ") || "none"}.`)
}

// ── Settings ─────────────────────────────────────────────────────────────────

/** The value and who says it: the same number from another place is another state. */
export const settingVersion = (found: Setting | undefined): string => versionOf(found?.value ?? null, found?.origin.layer ?? null, found?.origin.file ?? null, Boolean(found?.origin.chosen))

/** What is kept outside of a factory's files, and which call changes it. */
const KEEPERS: Partial<Record<Known["lives"]["in"], string>> = {
  service: "It is said when the service is set up on this computer.", models: "It is a name that this computer gives to a model. models.name changes it.", places: "It is where the code lies on this computer. projects.place changes it.",
  policy: "It is a rule of this computer, for every factory on it. Only whoever looks after the computer changes it.", vault: "The vault keeps it. secrets.set and secrets.change do that.", device: "Each app keeps it for itself, and it is changed there.", lock: "Daychain writes it itself. imports.update brings it up to date.",
}
const RECORDED: [RegExp, string][] = [[/^automations\//, "automations.change"], [/^people\//, "people.change_role"], [/^alerts\./, "notices.change"], [/^improvements\./, "improvements.place"], [/^issues$/, "issues.link"], [/^connectors\//, "connectors.change"]]
/** Of a connected service. Each of these calls shows what agents would read and do before it asks. */
const CONNECTED: [RegExp, string][] = [[/^mcpServers$/, "connectors.add and connectors.remove change it."], [/\/(tools|roles)$/, "connectors.allow changes it."], [/\/(key|hosts)$/, "It belongs to the connection: connectors.remove takes that away, and connectors.add makes it anew."], [/\/limits\./, "connectors.change changes it."]]
const connectedBy = (key: string): string | null => (/^(mcpServers$|connectors\/)/.test(key) ? CONNECTED.find(([like]) => like.test(key))?.[1] ?? null : null)
/** What of the service itself a call changes. */
const SERVICE: Record<string, string> = { "service.name": "factory.rename changes it.", "service.demo": "projects.restore brings the example, and projects.archive puts it away.", ...Object.fromEntries(Object.keys(operation("factory.change_settings").in.properties!).map(name => [`service.${name}`, "factory.change_settings changes it."])) }
export const keeperOf = ({ lives }: Known, key: string): string | null => connectedBy(key) ?? (Object.hasOwn(SERVICE, key) ? `It belongs to the service on this computer. ${SERVICE[key]}` : lives.in === "record" ? `The service keeps it. ${RECORDED.find(([like]) => like.test(key))?.[1] ?? "The app"} changes it.` : KEEPERS[lives.in] ?? null)
