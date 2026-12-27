// One folder of parts: the tree, or a shared source. It knows which file is which
// part, reads each part once, and checks it against the spec and against what
// Daychain adds. Whether parts fit together is not decided here.

import { looksSecret } from "../../engine/src/computer/secrets"
import { oneLine } from "../../engine/src/text"
import type { Digest, Layer, Origin, Problem, Skill } from "./contract"
import { placeOf } from "./extras"
import { hiddenLine, TEXT_BYTES, textOf, type Files } from "./files"
import { keysIn } from "./keys"
import { type Fault, isMap } from "./schema"
import { check } from "./spec"
import { flat, hides } from "./text"
import { type Place, readYaml, lineAt, YamlFault } from "./yaml"

export type Fields = Record<string, any>
export type Kind = "factory" | "imports" | "workers" | "runners" | "automations" | "scorers" | "webhooks" | "suites" | "tasks" | "routers" | "settings" | "blueprints" | "manifest"
/** Kinds that a shared source can offer, as the spec writes them in bundles and imports. */
export const SHARED = ["blueprints", "workers", "settings", "runners", "automations", "scorers", "routers"] as const
export type SharedKind = (typeof SHARED)[number]

export const LOCK = "daychain.lock.json"

export type Doc = {
  file: string
  value: Fields
  /** The text under the header of a Markdown file. */
  body: string
  bodyLine: number
  line(...path: (string | number)[]): number | null
  place: Place
}
export type ReadSkill = Skill & { /** Roles it is offered to. Empty means that it names none. */ roles: string[] }
export type SkillFolder = { /** Relative to the shelf. */ folder: string; /** Relative to its "skills" folder. */ path: string; /** The worker it belongs to. */ worker: string | null }

type Shape = { schema: string; section: string; one: string; tree?: RegExp; shared?: RegExp; markdown?: true }
const own = "[^/@][^/]*", any = `(?:@[^/]+/)?${own}`
export const SHAPES: Readonly<Record<Kind, Shape>> = {
  factory: { schema: "factory.schema.json", section: "5.1", one: "factory", tree: /^(factory)\.yaml$/ },
  manifest: { schema: "component-exports.schema.json", section: "4.1", one: "export manifest", shared: /^(warp-factory-component-exports)\.yaml$/ },
  imports: { schema: "import.schema.json", section: "4.1", one: "import", tree: /^imports\/([^/]+)\.ya?ml$/ },
  settings: { schema: "settings.schema.json", section: "4.1", one: "settings", shared: new RegExp(`^settings/(${own})\\.yaml$`) },
  blueprints: { schema: "factory.schema.json#/$defs/blueprint", section: "5.3", one: "blueprint", shared: new RegExp(`^blueprints/(${own})\\.yaml$`) },
  workers: { schema: "worker.schema.json", section: "5.2", one: "worker", tree: new RegExp(`^workers/(${any})/worker\\.md$`), shared: new RegExp(`^workers/(${own})/worker\\.md$`), markdown: true },
  runners: { schema: "runner.schema.json", section: "5.5", one: "runner", tree: new RegExp(`^runners/(${any})\\.yaml$`), shared: new RegExp(`^runners/(${own})\\.yaml$`) },
  automations: { schema: "automation.schema.json", section: "5.4", one: "automation", tree: new RegExp(`^automations/(${any})/automation\\.md$`), shared: new RegExp(`^automations/(${own})/automation\\.md$`), markdown: true },
  scorers: { schema: "scorer.schema.json", section: "5.7", one: "scorer", tree: new RegExp(`^scorers/(${any})/scorer\\.md$`), shared: new RegExp(`^scorers/(${own})/scorer\\.md$`), markdown: true },
  webhooks: { schema: "webhook.schema.json", section: "5.6", one: "webhook", tree: /^webhooks\/([^/]+)\.yaml$/ },
  suites: { schema: "benchmark-suite.schema.json", section: "5.8", one: "benchmark", tree: /^benchmarks\/([^/]+)\/suite\.yaml$/ },
  tasks: { schema: "benchmark-task.schema.json", section: "5.8", one: "benchmark task", tree: /^benchmarks\/([^/]+)\/tasks\/([^/]+)\.yaml$/ },
  // The spec gives routers a place and no form. They are only counted.
  routers: { schema: "", section: "4", one: "router", tree: new RegExp(`^routers/(${any})\\.yaml$`), shared: new RegExp(`^routers/(${own})\\.yaml$`) },
}
export const oneOf = (kind: Kind): string => SHAPES[kind].one
const SKILL = new RegExp(`^(?:workers/(${any})/)?skills/(.+)/SKILL\\.md$`)
/** Files that belong to a repository and not to the factory. */
const ORDINARY = /^(\.|docs\/|daychain\.lock\.json$|(README|LICEN[CS]E|NOTICE|CHANGELOG|CONTRIBUTING|SECURITY|CODEOWNERS|AGENTS|CLAUDE)(\.\w+)?$)/i
/** Whether a file is about the factory. The lock file is, although nobody writes in it. */
export const belongs = (path: string): boolean => path === LOCK || !ORDINARY.test(path)

export class Shelf {
  private readonly paths = new Map<Kind, Map<string, string>>()
  private readonly docs = new Map<string, Doc | null>()
  private readonly read1 = new Map<string, ReadSkill | null>()
  readonly skills: SkillFolder[] = []

  constructor(
    readonly files: Files,
    readonly at: { layer: Layer; alias: string | null; /** For messages: "" for the tree. */ from: string; digest: Digest | null },
    readonly report: (problem: Problem) => void,
  ) {
    for (const path of [...files.keys()].sort()) {
      const skill = SKILL.exec(path)
      if (skill) this.skills.push({ folder: path.slice(0, -"/SKILL.md".length), path: skill[2]!, worker: skill[1] ?? null })
      for (const [kind, shape] of Object.entries(SHAPES) as [Kind, Shape][]) {
        const name = (this.tree ? shape.tree : shape.shared)?.exec(path)?.slice(1).join("/")
        if (!name) continue
        const known = this.paths.get(kind) ?? new Map<string, string>()
        if (known.has(name)) this.problem("error", path, null, `the ${shape.one} "${name}"`, `It is in ${known.get(name)} as well. Keep one of the two.`, shape.section)
        else known.set(name, path)
        this.paths.set(kind, known)
      }
    }
  }

  get tree(): boolean { return this.at.layer === "factory" }
  names(kind: Kind): string[] { return [...(this.paths.get(kind)?.keys() ?? [])] }
  has(kind: Kind, name: string): boolean { return this.paths.get(kind)?.has(name) ?? false }
  path(kind: Kind, name: string): string | null { return this.paths.get(kind)?.get(name) ?? null }

  origin(file: string | null, line: number | null = null): Origin { return { layer: this.at.layer, alias: this.at.alias, file, line, chosen: null } }

  problem(level: Problem["level"], file: string | null, line: number | null, what: string, fix: string, section: string | null = null): void {
    this.report({ level, file, line, what: this.at.from ? `${what} (in ${this.at.from})` : what, fix, spec: section })
  }

  /** Text of a file in this folder, or null after a problem. Reading it twice reports once. */
  text(path: string, most = TEXT_BYTES): string | null {
    const bytes = this.files.get(path), no = (what: string, fix: string, line: number | null = null): null => {
      if (!this.docs.has(`text ${path}`)) { this.docs.set(`text ${path}`, null); this.problem("error", path, line, what, fix) }
      return null
    }
    if (!bytes) return null
    if (bytes.length > most) return no(`this file has ${Math.ceil(bytes.length / 1024)} KB, and ${most / 1024} KB is the most`, "Make it shorter, or move a part to another file.")
    const text = textOf(bytes)
    if (text === null) return no("this file is not text", "Save it as UTF-8 text.")
    const hidden = hiddenLine(text.replace(/^\ufeff/, ""))
    if (hidden !== null) return no("a character that cannot be seen", "Type this line again. Hidden characters can make a text say something else than it shows.", hidden)
    return text.replace(/^\ufeff/, "")
  }

  /** A part, read and checked once. Null when there is none, or after a problem. */
  doc(kind: Kind, name: string): Doc | null {
    const file = this.path(kind, name)
    if (file === null) return null
    if (!this.docs.has(file)) this.docs.set(file, this.read(kind, file))
    return this.docs.get(file)!
  }

  /** A file with a header that the spec does not know. What is wrong with it is only a warning, so a shelf of its own hears it. */
  request(file: string): Doc | null {
    if (!this.docs.has(file)) this.docs.set(file, new Shelf(new Map([[file, this.files.get(file)!]]), this.at, problem => this.report({ ...problem, level: "warning" })).parse(file, true, "2"))
    return this.docs.get(file)!
  }

  /** A skill with the other files of its folder. The rules are those of the open SKILL.md format, as the engine reads it. */
  skill(at: SkillFolder): ReadSkill | null {
    if (!this.read1.has(at.folder)) this.read1.set(at.folder, this.readSkill(at))
    return this.read1.get(at.folder)!
  }
  private readSkill({ folder }: SkillFolder): ReadSkill | null {
    const file = `${folder}/SKILL.md`, doc = this.parse(file, true, "4")
    if (!doc) return null
    const { name, description, metadata } = doc.value, own = folder.split("/").at(-1)!
    const no = (what: string, fix: string, line = 1): null => { this.problem("error", file, line, what, fix, "4"); return null }
    if (typeof name !== "string" || name.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return no("the name of this skill cannot be used", "Use small letters, digits and single dashes.", doc.line("name") ?? 1)
    if (name !== own) return no(`this skill is called "${name}" and its folder "${own}"`, "Give both the same name.", doc.line("name") ?? 1)
    if (typeof description !== "string" || !description.trim()) return no("this skill has no description", "Say in one sentence when it helps. Agents only see that sentence until they open the skill.")
    if (!doc.body.trim()) return no("this skill has no text", "Write below the header what to do.")
    const files: Skill["files"] = []
    for (const path of this.files.keys()) {
      if (!path.startsWith(`${folder}/`) || path === file) continue
      if (textOf(this.files.get(path)!) === null) this.problem("shown", path, null, "this file of a skill is not text", "Agents cannot open it. Put what they need in a text file.", "4")
      else { const text = this.text(path, 1024 * 1024); if (text !== null) files.push({ path: path.slice(folder.length + 1), text }) }
    }
    const roles = isMap(metadata) && typeof metadata["roles"] === "string" ? metadata["roles"].split(/[\s,]+/).filter(Boolean) : [], letters = description.replace(/\s+/g, " ").trim().length
    if (letters > DESCRIPTION) this.problem("warning", file, doc.line("description"), `the description of this skill has ${letters} letters`, `Agents read the first ${DESCRIPTION}. Say in them when the skill helps.`, "4")
    return { name, description: oneLine(description, DESCRIPTION), body: doc.body.trim(), files, origin: this.origin(file, 1), roles }
  }

  private read(kind: Kind, file: string): Doc | null {
    const { schema, section, markdown } = SHAPES[kind], doc = this.parse(file, markdown === true, "3")
    if (!doc || (kind === "factory" && !this.version(doc))) return null
    const faults = schema ? check(schema, this.tree || kind === "settings" ? doc.value : withAliases(doc.value)) : []
    for (const fault of faults) this.fault(doc, fault, section)
    this.keys(kind, doc, section)
    return this.extensions(kind, doc) && !faults.length ? doc : null
  }

  private parse(file: string, markdown: boolean, section: string): Doc | null {
    const text = this.text(file)
    if (text === null) return null
    const merge = text.split("\n").findIndex(line => line.startsWith("<<<<<<< ")) + 1
    if (merge) { this.problem("error", file, merge, "a merge in this file was not finished", "Choose which of the two versions stays, and take out the lines with <<<<<<<, ======= and >>>>>>>.", section); return null }
    const head = markdown ? /^---[ \t]*\n((?:[\s\S]*?\n)?)---[ \t]*(?:\n|$)/.exec(text) : null
    if (markdown && !head) { this.problem("error", file, 1, "this file has no header, or its header has no end", 'Begin the file with a line "---", then the settings, then another line "---". The text comes after that.', section); return null }
    const shift = head ? 1 : 0
    let yaml
    try { yaml = readYaml(head ? head[1]! : text) } catch (error) {
      if (!(error instanceof YamlFault)) throw error
      this.problem("error", file, error.line === null ? null : error.line + shift, `this file ${error.message}`, "Correct that line.", section)
      return null
    }
    const odd = unfit(yaml.value, [])
    if (odd) {
      const line = lineAt(yaml.place, odd.at) + shift
      if (odd.hidden) this.problem("error", file, line, "a character that cannot be seen", "Type this line again without it. Hidden characters can make a text say something else than it shows.", section)
      else this.problem("error", file, line, "a name with more than one line", "Write the name on one line.", section)
      return null
    }
    const value = yaml.value ?? (head ? {} : null)
    if (!isMap(value)) { this.problem("error", file, 1, value === null ? "this file is empty" : "this file does not hold names with values", "Write names and values, for example: description: What it is for.", section); return null }
    return { file, value, body: head ? text.slice(head[0].length) : "", bodyLine: head ? head[0].split("\n").length : 1, line: (...path) => lineAt(yaml.place, path) + shift, place: yaml.place }
  }

  /** A factory for another version gets one clear answer and not a list of every line. */
  private version(doc: Doc): boolean {
    const version = doc.value["schemaVersion"]
    if (version === "0.2.0" || version === undefined) return true
    const line = doc.line("schemaVersion")
    if (typeof version === "string" && /^v\d+(alpha|beta)\d+$/.test(version)) this.product(doc, line)
    else this.problem("error", doc.file, line, `this factory says it is written for version ${JSON.stringify(version)} of the Open Factory Spec`, 'This Daychain reads version "0.2.0". Write schemaVersion: "0.2.0", with the quotes, and run the check again. It names what does not fit.', "1")
    return false
  }

  /** What Warp's own product writes looks like this format and is another one. */
  private product(doc: Doc, line: number | null): void {
    const headers = (path: RegExp): string[] => [...this.files.keys()].filter(file => path.test(file)).map(file => textOf(this.files.get(file)!)?.split(/^---[ \t]*$/m)[1] ?? "")
    const workers = headers(/^workers\/.*worker\.md$/), scorers = headers(/^scorers\/.*scorer\.md$/)
    const count = (texts: string[], sign: RegExp): number => texts.filter(text => sign.test(text)).length
    const changes = [
      'schemaVersion becomes "0.2.0"',
      ...["alias", "credentialStrategy", "github"].filter(key => key in doc.value).map(key => `${key} goes out of factory.yaml`),
      ...(isMap(doc.value["workerDefaults"]) && "workerHost" in doc.value["workerDefaults"] ? ["workerHost goes out of workerDefaults"] : []),
      ...(count(workers, /^workerRole:.*[A-Z]/m) ? [`workerRole is written in small letters (${count(workers, /^workerRole:.*[A-Z]/m)} workers)`] : []),
      ...(count(workers, /managedSecret/) ? ["harness.auth.source: managedSecret becomes secret"] : []),
      ...(count(scorers, /^selfImprovement:/m) ? [`selfImprovement goes out of the scorers (${count(scorers, /^selfImprovement:/m)})`] : []),
      ...(scorers.some(text => !/^name:/m.test(text)) ? ["every scorer gets a name"] : []),
      ...([...this.files.keys()].some(file => /^skills\/[^/]+\.ya?ml$/.test(file)) ? ["skills/<name>.yaml becomes an import with a skills selector"] : []),
      ...(JSON.stringify(doc.value).includes('"warp/') || workers.some(text => /warp\//.test(text)) ? ["what comes from warp/ is replaced, because only Warp can serve it"] : []),
    ]
    this.problem("error", doc.file, line, "this is a factory for Warp's own product and not for the public Open Factory Spec 0.2.0. The two look alike", `To use it here: ${changes.join("; ")}. Then run the check again. Daychain changes nothing by itself.`, "1")
  }

  private fault(doc: Doc, { at, what, known }: Fault, section: string | null): void {
    const key = String(at.at(-1) ?? ""), near = known?.filter(name => distance(name, key) <= 2).sort((a, b) => distance(a, key) - distance(b, key))[0]
    // The value may be the key itself. It is not repeated: what is printed ends up in logs.
    if (what.includes("form") && isKeyName(at)) return this.problem("error", doc.file, doc.line(...at), `${at.join(".")} has to be the name of a key, and not the key itself`, `Write a name here, such as ACME_KEY. ${REPLACE}`, section)
    const needs = /^needs "(.+)"$/.exec(what)?.[1]
    const place = known ? placeOf(key) : null
    const fix = place ? `Write it ${place}.`
      : near ? `Did you mean "${near}"?`
      : known ? `Take it out, or correct its name. Known here: ${known.join(", ") || "nothing"}.`
      : needs ? `Add ${needs}.`
      : what === "must be a list" && typeof at.at(-1) === "string" ? `Write it in square brackets, for example ${key}: [one, two].`
      : key === "url" && what.includes("form") ? 'Write it like https://models.acme.example/v1, without a name or password in it. Only plain letters work: a name in another alphabet is written in its form with "xn--".'
      : key === "language" && what.includes("form") ? "Write the short code of the language, for example nl for Dutch, en, de or pt-BR."
      : key === "extends" && what.includes("form") ? (this.tree ? 'Write the import and the name, for example daychain/coder. In a tree, only shared parts can be built on.' : "Write the plain name of a neighbour, or { source, path, name } for a part of another source.")
      : "Correct this line."
    this.problem("error", doc.file, doc.line(...at), `${at.join(".") || "this file"} ${what}`, fix, section)
  }

  /** Checks what stands under x-daychain, and lists what belongs to other programs. */
  private extensions(kind: Kind, doc: Doc): boolean {
    let fine = true
    const others = new Set<string>()
    const walk = (value: unknown, at: (string | number)[]): void => {
      if (Array.isArray(value)) return value.forEach((item, index) => walk(item, [...at, index]))
      if (!isMap(value) || at.at(-1) === "filter") return
      const free = FREE.has(String(at.at(-1))) || ["params", "gateOverrides"].includes(String(at.at(-2)))
      for (const [key, item] of Object.entries(value)) {
        if (free || !key.startsWith("x-")) { walk(item, [...at, key]); continue }
        if (key !== "x-daychain") { others.add(key); continue }
        const form = formAt(kind, at)
        if (form === null) { fine = false; this.problem("error", doc.file, doc.line(...at, key), `${[...at, key].join(".")} is in a place where Daychain does not read it`, "Move it to where it belongs. docs/open-factory-spec.md, section 2, lists the places."); continue }
        for (const fault of check(`daychain#/$defs/${form}`, item)) {
          fine = false
          this.fault(doc, { ...fault, at: [...at, key, ...fault.at], what: fault.what.replace("the spec knows", "Daychain knows") }, null)
        }
      }
    }
    walk(doc.value, [])
    if (others.size) this.problem("shown", doc.file, null, [...others].join(", "), "This is for another program. Daychain leaves it alone.", "1")
    return fine
  }

  /** Keys themselves, where only a name belongs. Their place is said, and never what stands there. */
  private keys(kind: Kind, doc: Doc, section: string): void {
    const no = (level: "error" | "warning", at: (string | number)[], what: string, fix: string): void => this.problem(level, doc.file, doc.line(...at), `${at.join(".")} ${what}`, `${fix} ${REPLACE}`, at.includes("x-daychain") ? null : section)
    const walk = (value: unknown, at: (string | number)[]): void => {
      if (typeof value === "string") {
        if (!looksSecret(value)) return
        if (isKeyName(at)) no("error", at, "has to be the name of a key, and not the key itself", "Write a name here, such as ACME_KEY.")
        else no("warning", at, "looks like a key", "Files are read by many. Put the key in the vault, and take it out here.")
      } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...at, index]))
      else if (isMap(value)) for (const [name, item] of Object.entries(value)) {
        if (at.at(-1) !== "mcpServers") { walk(item, [...at, name]); continue }
        // One with our own words, in the one place where they count, is checked by extend/ with everything else that it says.
        const main = kind === "factory" && at.length === 1
        if (main && isMap(item) && Object.hasOwn(item, "x-daychain")) continue
        for (const place of keysIn(item)) no("error", [...at, name, ...place], "looks like a key", `Files are read by many. Put the key in the vault, and ${main ? "only its name here" : "connect the service under mcpServers in factory.yaml, with the name of the key"}, under x-daychain: key. For another program that looks it up itself, write \${NAME}.`)
      }
    }
    walk(doc.value, [])
  }

  /** Files that no rule of the spec gives a meaning, one for each folder. */
  strays(used: ReadonlySet<string>): string[] {
    const known = new Set([...this.paths.values()].flatMap(paths => [...paths.values()]))
    const left = [...this.files.keys()].filter(path => !known.has(path) && !used.has(path) && !ORDINARY.test(path) && !path.startsWith("requests/") && !this.skills.some(skill => path.startsWith(`${skill.folder}/`)))
    return [...new Set(left.map(path => (path.split("/").length > 2 ? path.split("/").slice(0, 2).join("/") : path)))]
  }
}

/** As many as the open SKILL.md format allows. */
const DESCRIPTION = 1_024
const REPLACE = "If this was a real key, replace it with a new one where you got it: git may have kept this file."
/** Places that hold the name of a key. */
const isKeyName = (at: (string | number)[]): boolean => ["key", "secretName"].includes(String(at.at(-1))) || at.at(-2) === "secrets"

/** In these maps every name is somebody's own, so "x-ray" is a stage there and not an extension. */
const FREE = new Set(["stages", "mcpServers", "env", "headers", "params", "staffing", "workers", "gateOverrides", "gates", "bundles"])

function formAt(kind: Kind, at: (string | number)[]): string | null {
  const path = at.join("/")
  if (at.at(-2) === "stages" && (kind === "blueprints" || (kind === "factory" && at[0] === "blueprint"))) return "stage"
  if (path === "") return { factory: "factory", settings: "factory", runners: "runner", workers: "worker", automations: "automation" }[kind as string] ?? null
  if (kind === "factory" && at.length === 2 && at[0] === "repositories") return "repository"
  if (kind === "factory" && at.length === 2 && at[0] === "mcpServers") return "connector"
  if (at.at(-1) === "harness" && ((["factory", "settings"].includes(kind) && /^(worker|agent)Defaults\/harness$/.test(path)) || (["workers", "automations"].includes(kind) && path === "harness"))) return "harness"
  return null
}

/**
 * Inside a shared source a plain name in `extends` means a neighbour. Section 4.1
 * asks for that and the schemas allow it only for settings, so it is checked as if
 * the source had an alias.
 */
function withAliases(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withAliases)
  if (!isMap(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "extends" && typeof item === "string" && !item.includes("/") ? `here/${item}` : withAliases(item)]))
}

/** The first text that shows something else than it says: written as "\u200b" it stands in no line of the file. A name or a title never has a line break. */
function unfit(value: unknown, at: string[]): { at: string[]; hidden: boolean } | null {
  if (typeof value === "string") return hides(value) ? { at, hidden: true } : ["name", "title"].includes(at.at(-1)!) && flat(value) !== value ? { at, hidden: false } : null
  if (typeof value !== "object" || value === null) return null
  for (const [key, item] of Object.entries(value)) {
    const here = [...at, key], odd = hides(key) ? { at: here, hidden: true } : flat(key) !== key ? { at: here, hidden: false } : unfit(item, here)
    if (odd) return odd
  }
  return null
}

/** How many letters have to change to get from one name to the other. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1))
    row = next
  }
  return row[b.length]!
}
