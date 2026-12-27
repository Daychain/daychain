// Says in plain words what a setting is now, where that comes from, what it would
// be otherwise, and why it cannot be changed. Reads what the resolver found out.

import { flat, flow, lineOf, money, quote } from "../../../factory/src/text"
import { later } from "../../../factory/src/about"
import type { Origin, Setting as Resolved } from "../../../factory/src/contract"
import type { Explained, Known, Resolution, Value } from "../../contract"
import { namesIn, type Setting, settingOf, settings, works } from "../../settings"
import { count, few, isMap } from "../../plugins/text"

const LONG = 140
const short = (text: string): string => { const line = flat(text).trim(); return line.length > LONG ? `${line.slice(0, LONG).trimEnd()}…` : line }
/** Text out of a file. An ordinary name goes as it is. */
const said = (text: string): string => (/^[\w@/.:$%+~, ()-]*$/.test(text) ? short(text) : quote(short(text)))
const isEmpty = (value: Value | undefined): boolean => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length) || (isMap(value) && !Object.keys(value).length)

/** The value as one line for people. */
export function shows({ holds }: Pick<Setting, "holds">, value: Value): string {
  if (isEmpty(value)) return ("none" in holds && holds.none) || (holds.is === "screen" ? "None" : "Not set")
  const model = (item: unknown): string => (typeof item === "string" ? said(item) : isMap(item) ? [item["model"] ? `${said(String(item["model"]))}${item["reasoningLevel"] ? ` (${said(String(item["reasoningLevel"]))})` : ""}` : "", item["type"] ?? item["harness"] ?? item["provider"] ? said(String(item["type"] ?? item["harness"] ?? item["provider"])) : ""].filter(Boolean).join(", with ") || said(flow(item)) : String(item))
  const one = (item: unknown): string => (typeof item === "string" ? said(item) : Array.isArray(item) && item.every(part => typeof part === "string") ? said(lineOf(item as string[])) : isMap(item) && typeof item["name"] === "string" ? said(item["name"]) : said(flow(item)))
  switch (holds.is) {
    case "dollars": return typeof value === "number" ? `${money(value)}` : one(value)
    case "minutes": case "days": return typeof value === "number" ? count(value, holds.is.slice(0, -1)) : one(value)
    case "megabytes": return `${Number(value).toLocaleString("en-US")} MB`
    case "percent": return `${value} percent`
    case "choice": return holds.options[String(value)] ?? one(value)
    case "switch": return value === true ? "On" : value === false ? "Off" : one(value)
    case "model": return model(value)
    case "command": return Array.isArray(value) ? said(lineOf(value.map(String))) : one(value)
    case "list": return few((Array.isArray(value) ? value : isMap(value) ? Object.keys(value) : [value]).map(item => (holds.of === "model" ? model(item) : one(item))), 5)
    case "screen": return Array.isArray(value) ? few(value.map(one), 5) : isMap(value) ? few(Object.entries(value).map(([name, item]) => (item === null || typeof item === "object" ? said(name) : `${said(name)}: ${one(item)}`)), 5) : one(value)
    default: return one(value)
  }
}

/** Its title, and of which worker, step or project it is when there are several. */
export const titled = ({ title, key: shape }: Setting, key: string): string => { const names = Object.entries(namesIn(key)).filter(([name]) => shape.includes(`<${name}>`)).map(([, name]) => name.split("/").at(-1)!); return names.length ? `${title} (${names.join(", ")})` : title }

const OWN = "Daychain's own value"
export function whence({ layer, alias, file, line, chosen }: Origin): string {
  const at = file ? `${file}${line ? ` line ${line}` : ""}` : null
  if (chosen) return `Chosen in the app by ${chosen.by.replace(/^person:/, "")}`
  if (layer === "daychain" || (layer === "import" && alias === "daychain")) return OWN
  if (layer === "import") return `From the shared part ${alias}${at ? `, ${at}` : ""}`
  return layer === "machine" ? `From this machine${at ? `, ${at}` : ""}` : at ?? "From the files of this factory"
}

/** Whose words a value is in, when the files of a factory do not have it. */
const ELSEWHERE: Partial<Record<Setting["lives"]["in"], string>> = {
  service: "The settings of the service", record: "The record of the service", vault: "The vault", device: "This device", policy: "The rules of this machine", models: "The model names of this machine", places: "The folders that this machine knows", choices: "What was chosen in the app", program: "Fixed in Daychain",
}
/** The same setting as the map holds it: a rule for the network is the list of addresses in it. */
const valueOf = (setting: Setting, value: Value): Value => (setting.key === "networkPolicy" && isMap(value) ? (value["allowedHosts"] as Value | undefined) ?? [] : value)

/** Why it is not followed, or not all of it. For what stands in the files the resolver knows it, and tells everybody the same. */
export const why = (setting: Setting): string | null => setting.but ?? later(setting.key)?.fix ?? null
/** Why it cannot be changed, whatever its value is. */
export function closed(setting: Setting): string | null {
  if (setting.state === "new") return "This does not work yet, so there is nothing to change."
  if (setting.state === "read") return `${why(setting) ?? "Daychain reads this, and nothing follows it yet."} A change would do nothing.`
  if (setting.page === "organization") return "Your organization has fixed it. It can only be read here."
  if (setting.lives.in === "program") return setting.key === "machine.home" ? "It is said when the service starts, with DAYCHAIN_HOME." : "It is fixed in Daychain."
  return setting.who === "nobody" ? "It follows from other settings, and is only shown here." : null
}
/** A value that this machine or the organization has cut. */
const cut = ({ origin }: Resolved): string | null => (origin.layer === "machine" && !origin.chosen && origin.file === "policy.yaml" ? "This machine does not allow more." : null)

/** What stands under workerDefaults: the value that a worker has, or would have, without words of its own. The resolver shows it only at each worker. */
function common(resolution: Resolution, field: "model" | "runner"): Resolved | null {
  for (const { key, value, origin, under, ...rest } of resolution.settings) {
    if (settingOf(key)?.key !== `workers/<worker>/${field}`) continue
    const trail = [{ value, origin }, ...under], at = trail.findIndex(item => !item.origin.file?.startsWith("workers/"))
    if (at >= 0) return { ...rest, key: `workerDefaults.${field}`, ...trail[at]!, under: trail.slice(at + 1) }
  }
  return null
}
export const settingIn = (resolution: Resolution, key: string): Resolved | null => (key === "workerDefaults.model" || key === "workerDefaults.runner" ? common(resolution, key.slice(15) as "model") : resolution.settings.find(item => item.key === key) ?? null)

function explained(resolution: Resolution, key: string, setting: Setting, known: Known): Explained {
  const found = settingIn(resolution, key), make = (value: Value, from: string, below: Explained["below"], fixed: string | null): Explained => ({ key, setting, value, shows: shows(setting, value), from, below, fixed })
  const other = Object.hasOwn(known, key) ? known[key]! : null
  if (other) return make(other.value, other.from, null, closed(setting))
  if (found) {
    const { value, origin, under: [next] } = found
    return make(valueOf(setting, value), whence(origin), next ? { shows: shows(setting, valueOf(setting, next.value)), from: whence(next.origin) } : null, closed(setting) ?? cut(found))
  }
  const elsewhere = ELSEWHERE[setting.lives.in]
  return make(setting.standard, elsewhere && works(setting) && setting.lives.in !== "program" ? `${elsewhere} says it, and was not asked` : OWN, null, closed(setting))
}

export function explain(resolution: Resolution, key: string, known: Known = {}): Explained | null {
  const setting = settingOf(key)
  if (!setting || (key.includes("<") && setting.key === key)) return null
  // A name that this factory does not have is a slip and no setting.
  if (setting.key.includes("<") && !Object.hasOwn(known, key) && !resolution.settings.some(item => item.key === key || item.key.startsWith(`${key}/`)) && !NAMED[setting.key]?.(resolution, key)) return null
  return explained(resolution, key, setting, known)
}
/** Names that a person may add. A check of a project that is there, for example. */
export function mayAdd(resolution: Resolution, key: string): boolean {
  const setting = settingOf(key)?.key ?? "", { project, list } = namesIn(key)
  if (setting === "providers.<name>" || setting === "models.<model>") return true
  return project !== undefined && resolution.settings.some(item => item.key === `${project}/runner`) && (setting === "<project>/checks/<check>" || (setting === "<project>/paths.<list>" && settingOf(`paths.${list}`)?.key === `paths.${list}`))
}
/** Keys that the resolver leaves out while nobody says anything. */
const NAMED: Record<string, (resolution: Resolution, key: string) => boolean> = {
  "workers/<worker>/ladder": ({ settings: all }, key) => all.some(item => item.key === key.replace(/ladder$/, "instructions")),
  "workers/<worker>/names": ({ settings: all }, key) => all.some(item => item.key === key.replace(/names$/, "instructions")),
  "workers/<worker>/voices": ({ settings: all }, key) => all.some(item => item.key === key.replace(/voices$/, "instructions")),
  "<project>/branch": ({ settings: all }, key) => all.some(item => item.key === key.replace(/branch$/, "runner")),
}

/** A whole page. Only what works is on it, unless `all` is asked for. */
export function page(resolution: Resolution, of: Setting["page"], all = false, known: Known = {}): Explained[] {
  return settings.filter(setting => setting.page === of && (all || works(setting))).flatMap(setting => {
    if (!setting.key.includes("<")) return [explained(resolution, setting.key, setting, known)]
    const keys = new Set([...resolution.settings.map(item => item.key), ...Object.keys(known)])
    return [...keys].filter(key => settingOf(key) === setting).sort().map(key => explained(resolution, key, setting, known))
  })
}
