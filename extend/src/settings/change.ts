// Works out what to do to change a setting, and does nothing yet: a change of the
// files that apply() of factory/ writes after somebody has seen it, a choice of
// the owner, or a word on who else keeps it. A change is tried out on a copy in
// memory first. One that breaks something, or that would do nothing because
// another place says otherwise, is refused with the reason.

import { textOf } from "../../../factory/src/files"
import { lineOf, wordsOf } from "../../../factory/src/text"
import { prefixOf } from "../../../factory/src/site"
import { JUDGES, MAKERS } from "../../plugins/skill"
import { isMap } from "../../plugins/text"
import { ahead, imagine, type Imagined, no, openTree, type Texts } from "../../plugins/tree"
import type { Change, Principal, Result, Step, Value, Where } from "../../contract"
import { namesIn, type Setting, settingOf } from "../../settings"
import type { Reading } from "../../../factory/src/read"
import { closed, explain, mayAdd, settingIn, shows, titled, whence } from "./explain"
import { findSettings } from "./find"
import { alike, bodyIn, headIn, inHead, type Path, valueAt, withBody, withValue, YamlFault } from "./yaml"

const MAIN = "factory.yaml", allRoles = [...MAKERS, ...JUDGES]
/** These have a function of their own: the service, the vault, this device, or a command of factory/. */
const OTHERS: readonly Setting["lives"]["in"][] = ["service", "record", "vault", "device", "policy", "models", "places", "lock"]

// ── Does the value fit? ──────────────────────────────────────────────────────

type Fault = { what: string; fix: string }
/** The value as the files have it, or what is wrong with it. */
export function fit(setting: Pick<Setting, "holds" | "title">, value: Value): { value: Value } | Fault {
  const { holds } = setting, wrong = (fix: string): Fault => ({ what: `${JSON.stringify(value)} does not fit "${setting.title}"`, fix }), empty = value === null || value === ""
  if (empty && holds.is !== "screen" && holds.is !== "switch") return "none" in holds && holds.none ? { value: holds.is === "list" ? [] : value } : wrong("It cannot be empty. To go back to what counts without you, reset it.")
  if ("least" in holds) {
    const most = holds.most ?? Infinity, unit = holds.is === "number" ? "" : ` ${holds.is}`
    return typeof value === "number" && Number.isFinite(value) && value >= holds.least && value <= most ? { value } : wrong(`Give a number${unit ? ` of${unit}` : ""} from ${holds.least}${most === Infinity ? "" : ` to ${most}`}.`)
  }
  switch (holds.is) {
    case "choice": return typeof value === "string" && Object.hasOwn(holds.options, value) ? { value } : wrong(`Choose one of: ${Object.entries(holds.options).map(([key, words]) => `${key} (${words})`).join(", ")}.`)
    case "switch": return typeof value === "boolean" ? { value } : wrong("It is on or off: true or false.")
    case "text": case "folder": return typeof value !== "string" ? wrong("Give a text.") : value.includes("\n") && !("long" in holds) ? wrong("Give it on one line.") : { value }
    case "address": return typeof value === "string" && URL.canParse(value) ? { value } : wrong("Give a whole address, for example https://factory.example.com.")
    case "color": return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? { value } : wrong("Give a color such as #1f6feb.")
    case "model": return typeof value === "string" || isMap(value) ? { value } : wrong('Give a name such as "sonnet", or "service/model".')
    case "command": return typeof value === "string" ? { value: wordsOf(value) } : Array.isArray(value) && value.length && value.every(part => typeof part === "string") ? { value } : wrong("Give a command, for example npm test.")
    case "list": {
      if (!Array.isArray(value)) return wrong("Give a list.")
      const plain = value.every(item => typeof item === "string" && item.trim() !== "" || (holds.of === "model" && isMap(item)) || (holds.of === "command" && Array.isArray(item)))
      return plain ? { value: holds.of === "command" ? value.map(item => (Array.isArray(item) ? lineOf(item.map(String)) : item)) : value } : wrong(`Give a list of ${holds.of}s.`)
    }
    default: return { value }
  }
}

// ── Where it is written ──────────────────────────────────────────────────────

/** One value in one file. `seed` is the file when it is not there yet. */
type Edit = { file: string; seed: string | null; path: Path; value: Value | undefined; /** The path is in the header of a Markdown file; "body" is the text under it. */ in: "yaml" | "head" | "body" }
type Placed = { edits: Edit[]; also?: string[] } | Fault

const refFile = (kind: "workers" | "runners", ref: string): { file: string; seed: string | null } => {
  const [alias, name] = ref.replace(/^@/, "").includes("/") ? ref.replace(/^@/, "").split("/") as [string, string] : [null, ref], end = kind === "workers" ? "/worker.md" : ".yaml"
  const extend = alias && `extends: ${alias}/${name}\n`
  return { file: `${kind}/${alias ? `@${alias}/` : ""}${name}${end}`, seed: extend && (kind === "workers" ? `---\n${extend}---\n` : extend) }
}

const OFF = ["x-daychain", "skills", "off"]
/** The list is written as a whole, so it keeps what a shared part switched off. Taken back, our own words about these go. */
function offAfter(main: string, all: readonly string[], skills: readonly string[], on: boolean | undefined): string[] | undefined {
  const same = (name: string): boolean => skills.some(skill => name === skill || name === skill.split("/").at(-1)), mine = valueAt(main, OFF) as string[] | undefined ?? []
  const next = on === undefined ? mine.filter(name => !same(name)) : on ? all.filter(name => !same(name)) : [...new Set([...mine, ...all, ...skills])]
  return next.length || (on === true && !mine.length) ? next : undefined
}
/** Several skills at once, such as all of one plugin. By their names in the settings: "style", "@garden/plants". */
export async function switchSkills(where: Where, skills: readonly string[], on: boolean, says: string[]): Promise<Result<Change>> {
  const opened = await openTree(where)
  if (!opened.ok) return opened
  const { reading } = opened, now = reading.resolution.settings, left = skills.filter(skill => now.find(item => item.key === `skills/${skill}/on`)?.value === !on)
  if (!left.length) return no(`${skills.length === 1 ? "it is" : "all of it is"} switched ${on ? "on" : "off"} already`, "There is nothing to change.")
  const main = textOf(reading.files.get(MAIN)!) ?? "", made = imagine(reading, where, { [MAIN]: withValue(main.replace(/\r\n?/g, "\n"), OFF, offAfter(main, reading.draft.factory?.skills.off ?? [], left, on)) }, says)
  return made.ok ? { ok: true, value: made.value.change } : made
}

function placed(key: string, setting: Setting, value: Value | undefined, { files, resolution, draft }: Reading): Placed {
  const names = namesIn(key), { lives } = setting, path = lives.at.split(".").map(part => part.replace(/^<(\w+)>$/, (_, name: string) => names[name] ?? "")), main = textOf(files.get(MAIN)!) ?? ""
  const one = (edit: Partial<Edit>, ...also: string[]): Placed => ({ edits: [{ file: MAIN, seed: null, path, value, in: "yaml", ...edit }], ...(also.length ? { also } : {}) }), now = (name: string): Value => resolution.settings.find(item => item.key === name)?.value ?? null
  const project = names["project"] ?? null, projects = draft.factory?.projects ?? []

  if (setting.key === "workerDefaults.model") return { edits: model({ file: MAIN, seed: null, path: ["workerDefaults"], value, in: "yaml" }) }
  if (setting.key === "skills/<skill>/on") {
    return one({ path: OFF, value: offAfter(main, draft.factory?.skills.off ?? [], [names["skill"]!], value as boolean | undefined) })
  }
  if (lives.in === "factory") {
    const everybody = project && projects.length > 1 ? ["It counts for every project of this factory."] : []
    if (setting.key !== "<project>/secrets") return one({}, ...everybody)
    // The key of the product is only given when the factory says that it uses it at all.
    const known = new Set(valueAt(main, ["secrets"]) as string[] | undefined ?? []), fresh = ((value ?? []) as string[]).filter(name => !known.has(name))
    return { edits: [{ file: MAIN, seed: null, path, value, in: "yaml" }, ...(fresh.length ? [{ file: MAIN, seed: null, path: ["secrets"], value: [...known, ...fresh], in: "yaml" as const }] : [])], ...(everybody.length ? { also: everybody } : {}) }
  }
  if (lives.in === "repository") {
    const list = valueAt(main, ["repositories"]), index = Array.isArray(list) ? list.findIndex(item => isMap(item) && (`${item["owner"]}/${item["name"]}` === project || `${item["codeForge"]}:${item["owner"]}/${item["name"]}` === project)) : -1
    return index < 0 ? { what: `${project} does not stand in ${MAIN} in a way that is understood here`, fix: "Change it there with an editor." } : one({ path: ["repositories", String(index), ...path] })
  }
  if (lives.in === "runner") {
    const ref = now(`${project}/runner`)
    if (typeof ref !== "string") return { what: `${project} has no computer yet`, fix: `Say which first, with ${project}/runner.` }
    const { file, seed } = refFile("runners", ref), text = files.has(file) ? textOf(files.get(file)!) ?? "" : seed ?? "", others = projects.map(item => item.id).filter(id => id !== project && now(`${id}/runner`) === ref)
    const also = others.length ? [`${others.join(", ")} ${others.length === 1 ? "uses" : "use"} the same computer, so it counts there too.`] : [], all = (edit: Partial<Edit>): Placed => one({ file, seed, ...edit }, ...also)
    // What the file below says about a group goes when this file begins to say something about it, so the rest of the group is written along.
    if (setting.key === "<project>/checks/<check>") {
      const group = Object.fromEntries(resolution.settings.filter(item => item.key.startsWith(`${project}/checks/`)).map(item => [item.key.slice(`${project}/checks/`.length), item.value])), own = valueAt(text, ["x-daychain", "checks"]), next: Record<string, Value> = { ...(isMap(own) ? own as Record<string, Value> : group) }
      if (value === undefined) delete next[names["check"]!]; else next[names["check"]!] = value
      return all({ path: ["x-daychain", "checks"], value: next })
    }
    if (path[0] === "instanceShape") {
      if (value === undefined) return all({ path: ["instanceShape"] })
      const size = { vcpus: now(`${project}/limits.cpus`), memoryGb: Number(now(`${project}/limits.memoryMb`)) / 1024 }
      return all({ path: ["instanceShape"], value: path[1] === "vcpus" ? { ...size, vcpus: value } : { ...size, memoryGb: Number(value) / 1024 } })
    }
    return all({})
  }
  if (lives.in === "worker") {
    const { file, seed } = refFile("workers", names["worker"]!)
    if (setting.key === "workers/<worker>/instructions") return one({ file, seed, path: [], in: "body" })
    return setting.key === "workers/<worker>/model" ? { edits: model({ file, seed, path: [], value, in: "head" }) } : one({ file, seed, in: "head" })
  }
  if (lives.in === "blueprint") {
    const own = valueAt(main, ["blueprint"]), way = [...draft.library?.imports.values() ?? []].find(item => item.selected.blueprints.has("way")), who = typeof value === "string" ? value.replace(/^@/, "") : value
    if (isMap(own) && !own["extends"]) return value === undefined ? { what: "this step is written out in full in factory.yaml", fix: "Say who does it instead. Without a worker the step cannot be done." } : one({ path: ["blueprint", "stages", names["stage"]!, "worker"], value: who! })
    return own === undefined && way ? one({ path: ["blueprint"], value: value === undefined ? undefined : { extends: `${way.alias}/way`, staffing: { [names["stage"]!]: who! } } }) : one({ path: ["blueprint", "staffing", names["stage"]!], value: who })
  }
  if (lives.in === "skill") {
    const skill = names["skill"]!, at = resolution.settings.find(item => item.key === `skills/${skill}`)?.origin
    if (setting.key === "skills/<skill>/roles") {
      const odd = ((value ?? []) as string[]).filter(role => !(allRoles as readonly string[]).includes(role)), given = ["x-daychain", "skills", "roles", skill], own = at?.layer === "factory" && at.file && valueAt(main, given) === undefined
      if (odd.length) return { what: `there is no ${odd.join(", ")} here`, fix: `Those who can have a skill: ${allRoles.join(", ")}.` }
      // Its own file says it, or for one of a shared part the main file.
      if (own) return one({ file: at.file!, in: "head", value: (value as string[] | undefined)?.length ? (value as string[]).join(" ") : undefined })
      return value !== undefined && !(value as string[]).length ? { what: "somebody has to have it", fix: `To give it to nobody, switch it off: skills/${skill}/on.` } : one({ path: given })
    }
    if (at?.layer !== "factory" || !at.file) return { what: "this skill comes from a shared part", fix: "Copy it into this factory first, with daychain eject. It is yours then, and an upgrade leaves it as it is." }
    return one({ file: at.file, in: "head" })
  }
  return { what: "this cannot be changed here", fix: "Change it where it stands." }
}

/** A name and a program with its model replace each other, so only one of them stands there. */
const model = (edit: Edit): Edit[] => (["model", "harness"] as const).map(name => ({ ...edit, path: [...edit.path, name], value: isMap(edit.value) === (name === "harness") ? edit.value : undefined }))

// ── The change ───────────────────────────────────────────────────────────────

export const WHEN: Record<Setting["from"], string> = {
  now: "It counts at once.", "next session": "Agents that start from then on go by it.", "next task": "It counts from the next task on.", restart: "It counts after the service was started again.", "after your yes": "It counts at once.",
}

const unknown = (key: string): Extract<Result<never>, { ok: false }> => { const near = findSettings(key.replace(/[^\p{L}\p{N}]+/gu, " ")).slice(0, 3); return no(`there is no setting ${JSON.stringify(key)}`, near.length ? `Did you mean ${near.map(item => item.key).join(", ")}?` : "Look for it with daychain settings, followed by a word.") }

/** The files with one more value in them, or one less. */
function withOne(reading: Reading, key: string, setting: Setting, value: Value | undefined): Result<{ texts: Texts; also: string[] }> {
  const target = placed(key, setting, value, reading), texts: Texts = {}
  if ("what" in target) return no(target.what, target.fix)
  for (const { file, seed, path, value, in: part } of target.edits) {
    const there = texts[file] ?? (reading.files.has(file) ? textOf(reading.files.get(file)!)?.replace(/\r\n?/g, "\n") ?? null : seed)
    if (there === null) return no(`${file} cannot be changed`, reading.files.has(file) ? "It is not a text." : "This part is not in the files of this factory.", file)
    try { texts[file] = part === "yaml" ? withValue(there, path, value) : part === "body" ? withBody(there, String(value ?? "")) : inHead(there, head => withValue(head, path, value)) } catch (error) {
      if (!(error instanceof YamlFault)) throw error
      return { ok: false, problems: [{ level: "error", file, line: error.line === null ? null : error.line + (part === "head" ? 1 : 0), what: error.message, fix: `The value is ${path.join(".")}.`, spec: null }] }
    }
    // A file of ours that says nothing any more goes.
    if (value === undefined && seed !== null && isBare(texts[file]!, part)) texts[file] = null
  }
  return { ok: true, value: { texts, also: target.also ?? [] } }
}
/** A rule for the network is the list of addresses in it. */
const meant = (setting: Setting, value: Value): Value => (setting.key === "networkPolicy" && isMap(value) ? value["allowedHosts"] as Value ?? [] : value)
/** As people read it. */
const plain = (setting: Setting, value: Value): string => shows(setting, meant(setting, value))

/**
 * Leave out the value to take away what this factory says, so that what is below counts again. `files`: into the files of the factory, where it is one
 * of the versions and counts on every machine, also for a setting that an owner can choose with one click for this machine alone.
 */
export async function changeSetting(where: Where, key: string, value: Value | undefined, by: Principal, { files = false }: { files?: boolean } = {}): Promise<Result<Step>> {
  if (!/^person:./.test(by)) return no("only a person can change a setting", "Sign in as the owner.")
  const setting = settingOf(key)
  if (!setting) return unknown(key)
  const fits = value === undefined ? { value } : fit(setting, value)
  if ("what" in fits) return no(fits.what, fits.fix)
  const elsewhere = OTHERS.includes(setting.lives.in), shut = closed(setting)
  if (elsewhere) return shut ? no(`"${setting.title}" cannot be changed`, shut) : { ok: true, value: { by: "elsewhere", at: setting.lives, value: fits.value ?? null } }

  const opened = await openTree(where)
  if (!opened.ok) return opened
  const { reading } = opened, before = explain(reading.resolution, key), found = settingIn(reading.resolution, key)
  // What the resolver follows counts more than what the map says about it.
  if (shut && !found?.followed) return no(`"${setting.title}" cannot be changed`, shut)
  if (setting.who === "nobody") return no(`"${setting.title}" cannot be changed`, shut ?? "It is only shown here.")
  if (!before && (value === undefined || !mayAdd(reading.resolution, key))) return no(`there is no ${key} in this factory`, "Look at the names with daychain settings.")
  if (setting.quick && !(files && setting.lives.in === "factory") && (value !== undefined || found?.origin.chosen)) return { ok: true, value: { by: "choose", key, value: fits.value ?? null } }
  if (setting.lives.in === "choices") return no("there is nothing to take back", "Nobody has chosen anything here.")

  const made = withOne(reading, key, setting, fits.value)
  if (!made.ok) return made
  const tried = imagine(reading, where, made.value.texts, [])
  if (!tried.ok) return tried
  const { change, asks, draft } = tried.value, next = settingIn({ ...reading.resolution, settings: draft.settings.map(item => ({ ...item, waits: false })) }, key), was = before?.shows ?? "not set"
  if (value === undefined && !change.files.length) return no("this factory says nothing about it", `What counts comes from here: ${before!.from}.`)
  const kept = plain(setting, next ? next.value : setting.standard)
  if (value !== undefined && next?.origin.layer === "machine" && !next.origin.chosen) return no(`this machine does not allow more than ${kept}`, "Whoever owns the machine can change that in its rules.")
  // Also when nobody has said it yet: a version that changes nothing only stands in the way of those that do.
  if (value !== undefined && (!change.files.length || (next && alike(meant(setting, found ? found.value : setting.standard), meant(setting, next.value))))) {
    // A list is added to the one below it, so an empty one takes nothing away.
    const stay = Array.isArray(fits.value) && Array.isArray(next?.value) ? next.value.filter(item => !(fits.value as Value[]).some(own => alike(own, item))).length : 0
    return no(`it is ${was} already`, stay ? `${stay === 1 ? "This entry comes" : "These entries come"} with what the factory builds on, and ${stay === 1 ? "stays" : "stay"}. Your own are added to ${stay === 1 ? "it" : "them"}, and go again when you reset this setting.` : found && next && change.files.length && alike(found.origin, next.origin) && found.origin.file !== null ? `${whence(found.origin)} says it, and counts more than this.` : "There is nothing to change.")
  }
  // A long text is said on its own. What it is put together with stays the same.
  const long = setting.holds.is === "text" && setting.holds.long
  change.says = [value !== undefined && long ? `${titled(setting, key)}: ${shows(setting, fits.value!)}` : value === undefined ? `${titled(setting, key)}: ${was === kept ? "your words go" : `${kept} again, and not ${was}`}.` : `${titled(setting, key)}: ${was} becomes ${kept}.`, setting.does, ...made.value.also, asks.length ? "Nothing of it counts before your yes." : WHEN[setting.from]]
  return { ok: true, value: { by: "files", change, asks } }
}

/** Several values as one change, with one yes and one way back. `first`: files that come along, such as those of a new worker that gets a step here. */
export async function changeSettings(where: Where, values: readonly (readonly [key: string, value: Value | undefined])[], by: Principal, first: Change = { files: [], says: [] }): Promise<Result<Imagined>> {
  if (!/^person:./.test(by)) return no("only a person can change a setting", "Sign in as the owner.")
  const opened = await openTree(where)
  if (!opened.ok) return opened
  const { reading } = opened, prefix = prefixOf(where.tree, reading.site), says: string[] = []
  let texts: Texts = Object.fromEntries(first.files.map(({ path, content }) => [path.slice(prefix.length), content === null || typeof content === "string" ? content : textOf(content)])), now = ahead(reading, texts)
  for (const [key, value] of values) {
    const setting = settingOf(key)
    if (!setting) return unknown(key)
    const fits = value === undefined ? { value } : fit(setting, value), shut = closed(setting)
    if ("what" in fits) return no(fits.what, fits.fix)
    if (shut || OTHERS.includes(setting.lives.in) || setting.lives.in === "choices") return no(`"${setting.title}" cannot be changed together with others`, shut ?? "Change it by itself.")
    const made = withOne(now, key, setting, fits.value)
    if (!made.ok) return made
    const before = settingIn(reading.resolution, key)
    texts = { ...texts, ...made.value.texts }; now = ahead(reading, texts)
    const after = settingIn(now.resolution, key), [was, is] = [before, after].map(found => plain(setting, found ? found.value : setting.standard))
    if (was !== is) says.push(`${titled(setting, key)}: ${was} becomes ${is}.`, ...made.value.also)
  }
  return imagine(reading, where, texts, [...first.says, ...says])
}

/** Whether a file only names what it builds on. */
const isBare = (text: string, part: Edit["in"]): boolean => {
  if (part !== "yaml" && bodyIn(text)) return false
  const head = part === "yaml" ? text : headIn(text), value = valueAt(head, [])
  return !/(^|\s)#/.test(head) && isMap(value) && Object.keys(value).every(key => key === "extends")
}
