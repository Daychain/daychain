// The settings, for whoever types a command, clicks, or asks through the interface
// for outside agents. Every word comes from the one map in extend/settings.ts.

import type { Approval, ChoiceKey, Choice } from "../../../factory/src/contract"
import type { Explained, Extended, Known, Principal, Step, Value } from "../../contract"
import { guardsOf, pages, type Setting, settingOf } from "../../settings"
import { count } from "../../plugins/text"
import { changeSetting, explain, findSettings, page } from "../settings"
import { WHEN } from "../settings/change"
import { type Agree, cardDigest, type Done, fail, person, type Said, takeIn, valueOf } from "./common"

type By = { by: Principal; via: Approval["via"] }
/** Changes what the service, the vault or this device keeps itself. Whoever calls has a way for each, or none. */
export type Elsewhere = (step: Extract<Step, { by: "elsewhere" }>, key: string) => Promise<Said>

const YES: Record<string, boolean> = { true: true, on: true, yes: true, false: false, off: false, no: false }
/** What somebody typed, as the kind of value that this setting has. A list is typed with commas, or as JSON. Whether it fits is looked at later. */
export function typedValue(setting: Pick<Setting, "holds">, text: string): Value {
  const { holds } = setting, plain = text.trim(), asJson = (): Value | undefined => { try { return JSON.parse(plain) as Value } catch { return undefined } }
  if (plain === "") return holds.is === "list" ? [] : ""
  if ("least" in holds) { const number = Number(plain.replace(/^\$/, "").replace(/\s*(dollars?|minutes?|days?|mb|megabytes?|percent|%)$/i, "")); return Number.isNaN(number) ? plain : number }
  switch (holds.is) {
    case "switch": return Object.hasOwn(YES, plain.toLowerCase()) ? YES[plain.toLowerCase()]! : plain
    // The words on the screen count as well as the word in the file.
    case "choice": return Object.hasOwn(holds.options, plain) ? plain : Object.entries(holds.options).find(([, words]) => words.toLowerCase() === plain.toLowerCase())?.[0] ?? plain
    case "list": { const list = plain.startsWith("[") ? asJson() : undefined; return list ?? plain.split(/,|\n/).map(item => item.trim()).filter(Boolean) }
    case "screen": return asJson() ?? plain
    case "model": return plain.startsWith("{") ? asJson() ?? plain : plain
    case "text": return holds.long ? text : plain
    default: return plain
  }
}

const asks = (setting: Setting): boolean => guardsOf(setting).length > 0
const line = ({ key, setting, shows, fixed }: Explained): string => `${key}  ${setting.title}: ${shows}${fixed ? " (fixed)" : ""}`
const asData = ({ key, setting, value, shows, from, below, fixed }: Explained): Record<string, unknown> => ({ key, page: setting.page, title: setting.title, says: setting.says, does: setting.does, value, shows, from, below, fixed, protected: asks(setting), counts: setting.from, ...(setting.but ? { but: setting.but } : {}) })

/** By words, by the beginning of a key, or all of them page by page. */
export function settingsList(whole: Pick<Extended, "resolution">, ask: { words?: string; page?: Setting["page"]; all?: boolean } = {}, known: Known = {}): Said {
  const resolution = whole.resolution(), every = (ask.page ? [ask.page] : Object.keys(pages) as Setting["page"][]).flatMap(name => page(resolution, name, ask.all, known))
  const words = ask.words?.trim(), begins = words ? every.filter(item => item.key.startsWith(words)) : every
  const wanted = begins.length ? begins : findSettings(words!).flatMap(setting => every.filter(item => item.setting === setting))
  const says = words ? wanted.map(line) : [...Map.groupBy(wanted, item => item.setting.page)].flatMap(([name, items]) => [`${pages[name].title}. ${pages[name].says}`, ...items.map(item => `  ${line(item)}`)])
  return { says: says.length ? says : [`No setting fits "${words}".`], data: { settings: wanted.map(asData) } }
}

export function settingsGet(whole: Pick<Extended, "resolution">, key: string, known: Known = {}): Said {
  const found = explain(whole.resolution(), key, known)
  if (!found) { const near = findSettings(key.replace(/[^\p{L}\p{N}]+/gu, " ")).slice(0, 3).map(item => item.key); return fail(`there is no setting ${JSON.stringify(key)}`, near.length ? `Did you mean ${near.join(", ")}?` : "See them all with daychain settings:list.") }
  const { setting, shows, from, below, fixed } = found
  return { says: [`${setting.title}: ${shows}`, setting.says, setting.does, `${from}.`, ...(below && (below.shows !== shows || below.from !== from) ? [`Without that it would be ${below.shows}. ${below.from}.`] : []), ...(setting.but && !fixed?.startsWith(setting.but) ? [setting.but] : []), ...(fixed ? [`It cannot be changed here. ${fixed}`] : asks(setting) ? ["A weaker value waits for the owner's yes."] : [])], data: { setting: asData(found) } }
}

/** `value` undefined: takes back what these files or the owner say, so that what is below counts again. */
export async function settingsSet(whole: Extended, key: string, value: Value | undefined, agree: Agree, { by, via }: By, elsewhere?: Elsewhere): Promise<Done> {
  person(by)
  const step = valueOf(await changeSetting(whole.where, key, value, by)), setting = settingOf(key)!
  if (step.by === "elsewhere") return elsewhere ? { ok: true, ...await elsewhere(step, key) } : { ok: false, says: [`"${setting.title}" is kept by ${KEEPER[setting.lives.in] ?? "something else"}, and is changed there.`], data: { elsewhere: { at: step.at, value: step.value } } }
  const answers = [{ key: "yes" as const, label: "Change it" }, { key: "no" as const, label: "Leave it as it is" }]
  if (step.by === "files") return takeIn(whole, step.change, { title: `Change "${setting.title}"?`, answers, done: step.change.says.map(line => (line.endsWith("before your yes.") ? WHEN[setting.from] : line)) }, agree, by, via)
  const now = explain(whole.resolution(), key), card = { title: `Change "${setting.title}"?`, says: [step.value === null ? `What you chose goes. What counts then is ${now?.below?.shows ?? "Daychain's own value"}.` : `${setting.title}: ${now?.shows ?? "not set"} becomes ${typeof step.value === "number" ? `${step.value}` : String(step.value)}.`, setting.does], shows: [], mind: [], answers, needs: "owner" as const }
  if (!(await agree(card))) return { ok: false, says: ["Nothing was changed."], data: { changed: [], card, seen: cardDigest(card) } }
  valueOf(await whole.choose({ key: key as ChoiceKey, value: step.value as Choice["value"] | null, by }))
  const next = explain(whole.resolution(), key)
  return { ok: true, says: [`${setting.title}: ${next?.shows ?? "not set"}.`], data: { changed: [key], value: next?.value ?? null } }
}
const KEEPER: Partial<Record<Setting["lives"]["in"], string>> = { service: "the service", record: "the service", vault: "the vault", device: "this device", policy: "the rules of this machine", models: "the names of models on this machine", places: "the list of folders on this machine", lock: "daychain.lock.json" }

/** Everything that is wrong with the files, and what waits for a yes. */
export async function settingsCheck(whole: Extended): Promise<Done> {
  const { state, problems, asks } = await whole.follow(), wrong = problems.filter(item => item.level !== "warning")
  return {
    ok: !wrong.length, data: { state, problems, asks },
    says: [wrong.length ? `${count(wrong.length, "thing")} ${wrong.length === 1 ? "is" : "are"} wrong.` : state === "waiting" ? "The files are fine, and something in them waits for your yes." : "The files are fine, and they count.", ...problems.map(({ file, line: at, what, fix }) => `${file ?? "the factory"}${at ? ` line ${at}` : ""}: ${what}. ${fix}`), ...asks.flatMap(ask => ask.says)],
  }
}
