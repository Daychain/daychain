// The settings of a factory that stand in none of its files: the words that nobody outside may read, the public lists that are searched, and what goes
// for one connected service. In a file, the words would be told to everybody who reads the repository. They are read, changed and put back with the
// same calls as every other setting, so nobody has to know where one lives.

import type { CallAt, Handlers, Trial } from "../../../api/contract"
import type { Input, Output } from "../../../api/operations"
import type { ConnectorLimits, Extended, PublicList, Value } from "../../../extend/contract"
import { type Setting, settingOf } from "../../../extend/settings"
import { typedValue } from "../../../extend/src/commands/settings"
import { no } from "../no"
import type { Id } from "../protocol"
import type { Store } from "../store"
import { one } from "./handlers"
import type { Projects } from "./index"
import { versionOf } from "./shape"

/** Lists whose entries nobody at Daychain has looked at. Each is off until an owner switches it on. */
type List = PublicList["id"]
const LISTS: { [Name in List]?: string } = { "mcp-registry": "the public registry of MCP servers", "deepseek-harness": "the plugins for DeepSeek Harness" }
const TERMS = "private.terms", MOST_TERMS = 500
type Kept = { [TERMS]: string[]; lists: List[] }
export type KeptSettings = { terms(factory: string): string[]; lists(factory: string): readonly List[]; set(factory: string, change: Partial<Kept>): void }

export function openKept(store: Pick<Store, "get" | "set">): KeptSettings {
  const all = new Map<string, Kept>(), place = (factory: string): string => `kept:${factory}`
  const of = (factory: string): Kept => {
    let mine = all.get(factory)
    if (!mine) all.set(factory, mine = { [TERMS]: [], lists: [], ...JSON.parse(store.get(place(factory)) ?? "{}") as Partial<Kept> })
    return mine
  }
  return {
    terms: factory => of(factory)[TERMS], lists: factory => of(factory).lists,
    set(factory, change) {
      const mine = of(factory)
      // The same lists as before, with other words in them: whoever guards what goes out holds them, and reads them at every call.
      if (change[TERMS]) mine[TERMS].splice(0, Infinity, ...change[TERMS])
      if (change.lists) mine.lists.splice(0, Infinity, ...change.lists)
      store.set(place(factory), JSON.stringify(mine))
    },
  }
}

type Change = Input<"settings.set"> | Input<"settings.reset">
type Done = Omit<Trial, "asks" | "problem">
/** One such setting as it is now, and what changing it is. */
type Mine = { setting: Setting; value: Value; standard: boolean; would(next: Value | undefined, at: CallAt): Promise<Done>; decides(next: Value | undefined, at: CallAt): Promise<string | null>; run(next: Value | undefined, at: CallAt): Promise<string[]> }

/** `inner`: what answers for every other setting, and for connectors. */
export function keptHandlers({ projects, kept, whole, inner }: { projects: Projects; kept: KeptSettings; whole(project: Id): Promise<Extended | null>; inner: Handlers }): Handlers {
  const factoryOf = (project: Id): string => projects.factory(project)?.factory.id ?? no("not-now", "This project is not set up yet. It needs a few answers first.")
  const plain = (setting: Setting, value: Value, next: (value: Value | undefined) => { says: string[]; why: string | null; change: Partial<Kept> }, factory: string): Mine => ({
    setting, value, standard: JSON.stringify(value) === JSON.stringify(setting.standard),
    would: async given => ({ would: next(given).says, possible: true, costs: null, files: [] }), decides: async given => next(given).why,
    async run(given) { const { change, says } = next(given); kept.set(factory, change); return says },
  })

  async function find(project: Id, key: string): Promise<Mine | null> {
    const setting = settingOf(key)
    if (!setting) return null
    if (key === TERMS) {
      const factory = factoryOf(project), now = kept.terms(factory)
      return plain(setting, [...now], given => {
        const next = termsIn(given), gone = now.filter(word => !next.includes(word))
        return { change: { [TERMS]: next }, says: [next.length ? `${next.length} ${next.length === 1 ? "word is" : "words are"} held back from connected services.` : "No word is held back.", ...(gone.length ? [`These may leave again: ${gone.join(", ")}.`] : [])], why: gone.length ? "Words that were held back may leave again." : null }
      }, factory)
    }
    if (key.startsWith("lists.")) {
      const name = key.slice("lists.".length) as List, title = LISTS[name] ?? no("not-found", `There is no public list ${JSON.stringify(name)}. There are: ${Object.keys(LISTS).join(", ")}.`, { at: "key" }), factory = factoryOf(project), now = kept.lists(factory)
      return plain(setting, now.includes(name), given => {
        const on = given === undefined ? false : typeof given === "boolean" ? given : no("wrong", "Say yes or no.", { at: "value" })
        return { change: { lists: [...now.filter(one => one !== name), ...(on ? [name] : [])] }, says: [on ? `Whoever searches also searches ${title}. What they type goes there, and nobody at Daychain has looked at what is in it.` : `${title.charAt(0).toUpperCase()}${title.slice(1)} is not searched.`], why: on && !now.includes(name) ? "What is searched for goes to somebody else." : null }
      }, factory)
    }
    const [, connector, rest] = /^connectors\/([^/]+)\/(on|limits\.\w+)$/.exec(key) ?? []
    if (!connector || !rest) return null
    // connectors.change knows what each of these means, and what of it is more than before.
    const all = await whole(project), limits = all?.resolution().asked?.connectors.find(({ name }) => name === connector)?.limits, inside = inner["connectors.change"]!
    if (!all || !limits) return no("not-found", `There is no connector ${JSON.stringify(connector)} in this factory. connectors.list shows them.`, { at: "key" })
    const limit = rest === "on" ? null : rest.slice("limits.".length) as keyof ConnectorLimits, value: Value = limit === null ? all.state().find(({ name }) => name === connector)?.state !== "paused" : limits[limit]
    const input = (given: Value | undefined): Input<"connectors.change"> => { const next = given ?? setting.standard; return { project, connector, ...(limit === null ? { on: typeof next === "boolean" ? next : no("wrong", "Say yes or no.", { at: "value" }) } : { limits: { [limit]: typeof next === "number" ? next : no("wrong", "Give a number.", { at: "value" }) } }) } }
    return {
      setting, value, standard: value === setting.standard, would: (given, at) => inside.would!(input(given), at) as Promise<Done>, decides: async (given, at) => await inside.decides?.(input(given), at) ?? null,
      async run(given, at) { await inside.run(input(given), at); return [`${setting.title} at ${connector}: ${String(given ?? setting.standard)}.`] },
    }
  }
  const out = ({ setting, value, standard }: Mine, key: string): Output<"settings.get">["setting"] => ({ key, value, about: setting.says, from: standard ? "daychain" : key.startsWith("connectors/") && !key.endsWith("/on") ? "factory" : "machine", where: null, locked: false, protected: setting.guard !== null })
  const version = ({ value }: Mine): string => versionOf(value, null, null, false)
  const nextOf = (mine: Mine, input: Change): Value | undefined => ("value" in input ? (typeof input.value === "string" ? typedValue(mine.setting, input.value) : input.value as Value) : undefined)

  const changing = (name: "settings.set" | "settings.reset") => {
    const other = inner[name] as { run(input: Change, at: CallAt): Promise<unknown>; would(input: Change, at: CallAt): Promise<Done>; decides(input: Change, at: CallAt): Promise<string | null> }
    const mine = async (input: Change): Promise<Mine | null> => {
      const found = await find(one(projects, input.project), input.key)
      if (found && input.layer !== undefined && input.layer !== "machine" && input.layer !== "factory") no("wrong", `"${found.setting.title}" is the same for everybody here. Leave the level out.`, { at: "layer" })
      return found
    }
    return {
      async would(input: Change, at: CallAt) { const it = await mine(input); return it ? it.would(nextOf(it, input), at) : other.would(input, at) },
      async decides(input: Change, at: CallAt) { const it = await mine(input); return it ? it.decides(nextOf(it, input), at) : other.decides(input, at) },
      async run(input: Change, at: CallAt) {
        const it = await mine(input)
        if (!it) return other.run(input, at)
        if (at.options.if !== undefined && at.options.if !== version(it)) no("changed", `${input.key} is not as you read it any more.`, { now: { key: input.key, value: it.value } })
        return { says: await it.run(nextOf(it, input), at), files: [], needsYes: false, written: true }
      },
    }
  }
  return {
    "settings.set": changing("settings.set"), "settings.reset": changing("settings.reset"),
    "settings.get": { async run(input: Input<"settings.get">, at: CallAt) { const it = await find(one(projects, input.project), input.key); return it ? { data: { setting: out(it, input.key), below: null, fixed: null, works: it.setting.state }, version: version(it) } : inner["settings.get"]!.run(input, at) } },
  } as Handlers
}
/** Short words would hold back half of what is written. */
function termsIn(given: Value | undefined): string[] {
  if (given === undefined) return []
  const words = Array.isArray(given) ? [...new Set(given.map(word => (typeof word === "string" ? word.trim() : no("wrong", "Give a list of words.", { at: "value" }))))].filter(Boolean) : no("wrong", "Give a list of words.", { at: "value" }), short = words.find(word => word.length < 3 || word.length > 200)
  if (short !== undefined) no("wrong", `${JSON.stringify(short.slice(0, 40))} has to have 3 to 200 letters.`, { at: "value" })
  return words.length > MOST_TERMS ? no("wrong", `At most ${MOST_TERMS} words.`, { at: "value" }) : words
}
