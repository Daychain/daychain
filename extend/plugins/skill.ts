// Turns a skill, a command or the text of an agent into what a factory has. The
// words stay those of their maker. What is different is the header, and places
// that only exist in another program; each of these is named on the card.

import type { Digest, Offer, Part, Role } from "../contract"
import { type Files, valueDigest } from "../../factory/src/files"
import { oneLine } from "../../engine/src/text"
import { JUDGES as ALL_JUDGES, MAKERS } from "../../factory/src/roles"
import { type Licence, LICENCE_FILE } from "./licence"
import { clean, count, few, folderOf, type Fields, headOf, isMap, lastOf, slug, textField, within } from "./text"

export type SkillPart = Extract<Part, { kind: "skill" }>
export type WorkerPart = Extract<Part, { kind: "worker" }>

export { MAKERS }
/** Whoever judges gets a skill only when the owner says so, one by one. */
export const JUDGES: readonly Role[] = ALL_JUDGES

/** Where a part comes from. Written into its header, so that an update can find it and the licence stays with it. `source`, `path` and `ref` are those of LockedSource, `part` is the folder or file in there. */
export type From = { source: string; path: string; part: string; ref: string | null; commit: string | null; licence: Licence & { text: string | null } }
export type Around = {
  files: Files
  from: From
  /** Folders of all skills here, by the name each of them gets. */
  names: ReadonlyMap<string, string>
  /** What stands in front of a name when one skill calls another, for example "superpowers". */
  prefix: string | null
  /** The file of the licence that comes along with it. */
  licence: string | null
}

const TEXT_BYTES = 64 * 1024
const MOST = { files: 300, bytes: 2 * 1024 * 1024, brought: 40 }
/** What stays behind although it lies in the folder of a skill. Each is named with its reason, because a person cannot see that something is missing. */
type Behind = readonly [file: RegExp | null, one: string, many: string]
const BEHIND: readonly [RegExp, string, string][] = [
  [/(^|\/)\.[^/]/, "a dot in front of a name hides it", "a dot in front of a name hides them"],
  [/^agents\/[\w-]+\.ya?ml$/i, "it is for the screen of another program", "they are for the screen of another program"],
  [/^package-lock\.json$/i, "it is a list for a program that loads packages", "they are lists for a program that loads packages"],
]
const LICENSED: Behind = [null, "another licence comes along already", "another licence comes along already"], TOP: Behind = [null, "a skill at the top of a repository brings along only folders such as references and scripts", "a skill at the top of a repository brings along only folders such as references and scripts"]
/** Of all skills together: one line for each reason, because the same one fifty times would hide the others. */
export function behindOf(all: { file: string; why: Behind }[]): { what: string; why: string }[] {
  return [...Map.groupBy(all, item => item.why)].map(([[, one, many], files]) => ({ what: count(files.length, "file"), why: `${files.length === 1 ? one : many}: ${few(files.map(item => item.file), 20)}` }))
}
/** Of a skill at the top of a repository, only these belong to it. */
export const OWN_FOLDERS = /^(references|scripts|assets|resources|templates|examples|data)\//
/** A line that a program carries out before the agent sees the text. */
const RUNS = /(?:^|\s)!`([^`\n]+)`/

// ── Our own header ───────────────────────────────────────────────────────────

export type Written = { name: string; description: string; roles: Role[]; body: string; from: Omit<From, "licence"> & { licence: string | null } }
/** SKILL.md as it is written into the tree. `kept` lets an update see whether a person has changed it since. */
export function skillText({ name, description, roles, body, from }: Written, others: SkillPart["files"]): string {
  const meta: Record<string, string | null> = { roles: roles.join(" "), source: from.source, path: from.path || null, part: from.part || null, ref: from.ref, commit: from.commit, kept: keptOf(description, body, others) }
  return ["---", `name: ${name}`, `description: ${JSON.stringify(description)}`, ...(from.licence ? [`license: ${JSON.stringify(from.licence)}`] : []), "metadata:", ...Object.entries(meta).flatMap(([key, value]) => (value === null ? [] : [`  ${key}: ${JSON.stringify(value)}`])), "---", "", body, ""].join("\n")
}
export const keptOf = (description: string, body: string, others: SkillPart["files"]): Digest => valueDigest([description, body, others.map(file => [file.path, file.text]).sort(([a], [b]) => (a! < b! ? -1 : 1))])

/** Reads our own header back. Null for a skill that did not come in this way. */
export function readWritten(text: string): (Written & { kept: string }) | null {
  const { meta, body } = headOf(text), data = isMap(meta["metadata"]) ? meta["metadata"] : {}, source = textField(data, "source"), kept = textField(data, "kept")
  if (!source || !kept) return null
  const roles = (textField(data, "roles") ?? "").split(/[\s,]+/).filter(Boolean) as Role[]
  return { name: String(meta["name"]), description: String(meta["description"]), roles, body, kept, from: { source, path: textField(data, "path") ?? "", part: textField(data, "part") ?? "", ref: textField(data, "ref"), commit: textField(data, "commit"), licence: textField(meta, "license") } }
}

// ── Skills ───────────────────────────────────────────────────────────────────

export function skillFrom(folder: string, around: Around): { part: SkillPart; left: { what: string; why: string }[]; behind: { file: string; why: Behind }[] } | { why: string } {
  const at = (path: string): string => (folder ? `${folder}/${path}` : path), read = clean(around.files.get(at("SKILL.md"))!)
  if ("why" in read) return { why: read.why }
  const { meta, body, mended } = headOf(read.text), name = around.names.get(folder)!, changed: string[] = [], left: { what: string; why: string }[] = []
  if (!name) return { why: "its name cannot be used" }
  if (!body) return { why: "it has no text" }
  const auto = RUNS.exec(body.replace(/```[\s\S]*?```/g, ""))
  if (auto) return { why: `it runs "${oneLine(auto[1]!, 60)}" by itself before an agent reads it` }
  const said = textField(meta, "name")
  if (said && slug(said) !== name) changed.push(`It was called ${JSON.stringify(oneLine(said, 80))}.`)
  if (mended) changed.push("Its header was not valid. Its name and description were read from it line by line.")
  changed.push(...headless(meta))
  if (read.marks) changed.push(`${count(read.marks, "mark")} that nobody can see ${read.marks === 1 ? "was" : "were"} taken out.`)

  // Its own files, and those elsewhere in the plugin that its text points to.
  const behind: { file: string; why: Behind }[] = [], stay = (why: Behind, file: string): void => { behind.push({ file: `${name}/${file}`, why }) }
  const files: SkillPart["files"] = [], text = new Map<string, string>(), todo: { file: string; to: string }[] = [], prefix = folder ? `${folder}/` : ""
  const inner = [...around.names.keys()].filter(other => other !== folder && other.startsWith(prefix)).map(other => `${other}/`)
  for (const path of [...around.files.keys()].sort()) {
    const to = path.slice(prefix.length)
    if (!path.startsWith(prefix) || path === at("SKILL.md") || inner.some(other => path.startsWith(other))) continue
    // A skill at the top of a repository brings along what lies in folders of skills, and not the whole project.
    if (!folder && !OWN_FOLDERS.test(to)) { if (!LICENCE_FILE.test(to)) stay(TOP, to); continue }
    const why = BEHIND.find(([sign]) => sign.test(to))
    if (why) { stay(why, to); continue }
    if (LICENCE_FILE.test(to)) { if (path !== around.licence) stay(LICENSED, to); continue }
    if (todo.length >= MOST.files) { left.push({ what: `files of ${name} after the first ${MOST.files}`, why: "it has too many" }); break }
    todo.push({ file: path, to })
  }
  const brought = new Map<string, string>(), lost = new Set<string>()
  let bytes = 0
  const taken = (file: string, to: string): string | null => {
    const got = clean(around.files.get(file)!)
    if ("why" in got) { left.push({ what: `${name}/${to}`, why: got.why }); return null }
    if ((bytes += Buffer.byteLength(got.text)) > MOST.bytes) { left.push({ what: `${name}/${to}`, why: "together its files have more than 2 MB" }); return null }
    return got.text
  }
  for (const { file, to } of todo) { const got = taken(file, to); if (got !== null) text.set(file, got) }

  /** What a text says for a file elsewhere in the plugin. "skill:name/file" is how an agent here opens one of another skill. Null when it stays as it is written. */
  const place = (path: string): string | null => {
    if (path === folder || path === at("SKILL.md") || (folder && path.startsWith(prefix) && around.files.has(path))) return null
    const skill = [...around.names].filter(([other]) => other !== folder && (path === other || path.startsWith(`${other}/`))).sort(([a], [b]) => b.length - a.length)[0]
    if (skill) { const rest = path.slice(skill[0].length + 1); return `skill:${skill[1]}${rest && rest !== "SKILL.md" ? `/${rest}` : ""}` }
    if (brought.has(path)) return brought.get(path)!
    if (!around.files.has(path) || brought.size >= MOST.brought) { if (/[^/]\.\w+$/.test(path)) lost.add(path); return null }
    const to = `shared/${path.replace(/^shared\//, "")}`, hides = BEHIND[0]!, got = hides[0].test(apart(folder, path)) ? (left.push({ what: `${name}/${to}`, why: hides[1] }), null) : taken(path, to)
    if (got === null) return null
    brought.set(path, to); text.set(path, got); todo.push({ file: path, to })
    return to
  }
  const moved = (file: string, own: string): string => own
    .replace(/(?:\$\{?\w*PLUGIN_ROOT\}?|\$\{extensionPath\})\/([\w@./-]*[\w-])/g, (all, path: string) => { const to = within("", path); return to === null ? all : place(to) ?? to })
    .replace(/(?:\$\{?\w*SKILL_(?:DIR|ROOT)\}?|\{baseDir\})\/([\w@./-]*[\w-])/g, (_, path: string) => path)
    // A whole skill is opened by its name, without a place inside it.
    .replace(/(?<![\w./$}-])((?:\.\.\/)+[\w@./-]*[\w-])(#[\w-]+)?/g, (all, path: string, spot: string | undefined) => { const to = within(folderOf(file), path), here = to === null ? null : place(to); return here === null ? all : `${here}${here.startsWith("skill:") ? "" : spot ?? ""}` })
    // "superpowers:writing-plans" is called writing-plans here.
    .replace(/(?<![\w/])([\w-]+):([a-z0-9][a-z0-9-]*)(?![\w/])/g, (all, before: string, called: string) => (before === around.prefix && [...around.names.values()].includes(called) ? called : all))
  const words = moved(at("SKILL.md"), body)
  // The list grows while it is read: a file that is brought along can point to the next one.
  for (let index = 0; index < todo.length; index++) {
    const { file, to } = todo[index]!, own = text.get(file)
    if (own !== undefined) files.push({ path: to, text: /\.(md|mdx|txt)$/i.test(file) ? moved(file, own) : own })
  }
  if (words !== body) changed.push("Places that are named another way here were written anew.")
  if (brought.size) changed.push(`Brings along ${few([...brought.keys()])}, because its text points there.`)
  if (lost.size) changed.push(`Its text points to ${few([...lost])}, which ${lost.size === 1 ? "is" : "are"} not there.`)
  if (Buffer.byteLength(words) > TEXT_BYTES - 4096) return { why: `its text has ${Math.ceil(Buffer.byteLength(words) / 1024)} KB, and 60 is the most` }
  return { part: skillPart(name, describe(meta, body, changed), words, files, changed, around.from), left, behind }
}

/** The part of a path that it does not share with this folder. */
function apart(folder: string, path: string): string {
  const [own, other] = [folder.split("/"), path.split("/")]
  let same = 0
  while (same < other.length - 1 && own[same] === other[same]) same++
  return other.slice(same).join("/")
}

/** A command that a person types there becomes a skill that an agent finds. */
export function skillFromCommand(file: string, name: string, around: Around): { part: SkillPart } | { why: string } {
  const read = clean(around.files.get(file)!)
  if ("why" in read) return read
  const { meta, body } = headOf(read.text), changed = ["It was a command that a person types. Here it is a skill that an agent opens when it fits.", ...headless(meta)], runs = RUNS.exec(body.replace(/```[\s\S]*?```/g, ""))
  if (!body) return { why: "it has no text" }
  if (runs) return { why: `it runs "${oneLine(runs[1]!, 60)}" by itself before an agent reads it` }
  // In code, "$1" belongs to the shell or to awk.
  const words = body.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((piece, index) => piece.replace(index % 2 ? /\$\{?ARGUMENTS\b(\[\d+\])?\}?/g : /\$(?:\{?ARGUMENTS\b(\[\d+\])?\}?|@|[1-9](?![\w.,]))/g, "[what you were asked for]")).join("")
  if (words !== body) changed.push('The place for what a person types behind it now says "[what you were asked for]".')
  if (/\w*PLUGIN_ROOT/.test(words)) return { why: "it needs programs of the plugin" }
  return { part: skillPart(name, describe(meta, body, changed), words, [], changed, around.from) }
}

function skillPart(name: string, description: string, body: string, others: SkillPart["files"], changed: string[], { licence, ...from }: From): SkillPart {
  // The licence of the source goes where the words go.
  const files = licence.text ? [...others, { path: "LICENSE", text: licence.text }] : others
  const main = { path: "SKILL.md", text: skillText({ name, description, roles: MAKERS, body, from: { ...from, licence: licence.name } }, files) }
  return { kind: "skill", name, says: description, roles: MAKERS, changed, files: [main, ...files], bytes: [main, ...others].reduce((sum, file) => sum + Buffer.byteLength(file.text), 0) }
}

/** What its header said about rights and about when it runs. The rest are only labels. */
function headless(meta: Fields): string[] {
  const known = Object.keys(meta).filter(key => /tools|model|hook|permission|context|agent|invo[ck]|effort|paths|shell|mcp/i.test(key)), byHand = meta["disable-model-invocation"] === true
  return [...(known.length ? [`Left out of its header: ${few(known)}.`] : []), ...(byHand ? ["Whoever made it wanted only a person to start it. Here an agent can open it."] : [])]
}

/** The format allows 1,024 characters. Agents see only this until they open the skill. */
function describe(meta: Fields, body: string, changed: string[]): string {
  // Some say it in several languages. English is what the other texts of a factory are in.
  const own = textField(meta, "description"), english = textField(meta, "description_en"), said = own && english && /[^\p{Script=Latin}\p{P}\p{N}\p{S}\p{Z}\s]/u.test(own) ? english : own, when = textField(meta, "when_to_use") ?? textField(meta, "when-to-use") ?? textField(meta, "whenToUse")
  if (!said) changed.push("It had no description. Its first sentence is used instead.")
  const first = body.split("\n").map(line => line.replace(/^#+\s*/, "").trim()).find(line => line && !/^[<`|-]/.test(line)) ?? "A skill without a description."
  const all = oneLine([said ?? first, ...(said && when ? [when] : [])].join(" "), 100_000)
  if ([...all].length > 1024) changed.push("Its description was longer than 1,024 characters and is cut.")
  return oneLine(all, 1024)
}

/** With another name or for others, as the owner chose it on the card. */
export function renamed(part: SkillPart, name: string, roles: Role[]): SkillPart {
  const [main, ...others] = part.files, written = readWritten(main!.text)!
  return { ...part, name, roles, files: [{ path: "SKILL.md", text: skillText({ ...written, name, roles }, others) }, ...others] }
}

// ── Agents ───────────────────────────────────────────────────────────────────

/** Only the words. Which model it has and what it may do is never taken from somebody else's file. */
export function workerFrom(file: string, around: Around): { part: WorkerPart } | { why: string } {
  const read = clean(around.files.get(file)!)
  if ("why" in read) return read
  const { meta, body } = headOf(read.text), name = slug(textField(meta, "name") ?? lastOf(file).replace(/\.md$/i, "")), changed: string[] = []
  if (!name || !body) return { why: name ? "it has no text" : "its name cannot be used" }
  const rights = ["model", "tools", "disallowedTools", "allowed-tools", "permissionMode", "reasoningEffort", "mcpServers", "hooks", "skills", "color", "memory", "isolation"].filter(key => key in meta)
  if (rights.length) changed.push(`Left out: ${few(rights, 12)}. What a worker may do is decided by its step, and its model by you.`)
  return { part: { kind: "worker", name, says: describe(meta, body, changed), changed, text: body } }
}
/** Where it is from stands in a line that only people read. */
export function workerText({ name, says, text }: Pick<WorkerPart, "name" | "says" | "text">, { source, licence }: Pick<Offer, "source" | "licence">): string {
  const from = oneLine(`${source.source}${source.path ? `/${source.path}` : ""}${source.commit ? ` at ${source.commit}` : ""}${licence.name ? `, ${licence.name}` : ""}`, 400)
  return ["---", `# From ${from}.`, `description: ${JSON.stringify(says)}`, "x-daychain:", `  names: [${JSON.stringify(name.split("-").map(part => part[0]!.toUpperCase() + part.slice(1)).join(" "))}]`, "---", text, ""].join("\n")
}
