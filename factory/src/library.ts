// Finds parts by the names that files use for each other: in the tree, in the
// shared sources that `imports/` names, and in sources that those name themselves.
// It only uses copies that the lock file names by their digest.

import { compare } from "./versions"
import { box, version } from "./box"
import type { Digest, Lock, LockedSource } from "./contract"
import type { Files } from "./files"
import { check } from "./spec"
import { readYaml, YamlFault } from "./yaml"
import { type Doc, type Fields, LOCK, oneOf, SHARED, type SharedKind, Shelf, type SkillFolder } from "./shelf"

export type Import = { alias: string; entry: LockedSource; shelf: Shelf; selected: Record<SharedKind, ReadonlySet<string>>; skills: SkillFolder[] }
export type Found = {
  shelf: Shelf
  /** Its name in that folder. */
  name: string
  /** One name for the whole factory: "coder", or "@daychain/coder" for a part of an import and for the file that replaces it. */
  key: string
  doc: Doc
}
/** Who asks, for a problem and for the rule that an override may name its own original. */
export type Asker = { shelf: Shelf; file: string; line: number | null; self?: string }
export type Named = { source: string; path: string; ref: string | null }

const HOSTS: Record<string, string> = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org", "azure-devops": "dev.azure.com" }
export const hostOf = (forge: string): string => HOSTS[forge.trim().toLowerCase()] ?? forge.trim().toLowerCase()
/** What the spec calls a host: its own word for the well-known ones. */
export const forgeOf = (host: string): string => Object.keys(HOSTS).find(forge => HOSTS[forge] === host) ?? host
/** Section 4.1: these kinds can be replaced at "@alias/name". */
const REPLACED = new Set<string>(["workers", "runners", "automations", "scorers", "routers"])

/** One spelling for a shared source, or what is wrong with it. */
export function spell(source: string | { owner: string; repo: string; codeForge?: string | null; ref?: string | null }, path: string | undefined, forges: readonly string[]): Named | { problem: string } {
  let host: string | null, owner: string, repo: string, ref: string | null
  if (typeof source === "string") {
    const found = /^\s*(?:([^\s:@/]+)\s*:\s*)?([^@:]+)\/([^@/:]+?)\s*(?:@\s*([^@\s]+)\s*)?$/.exec(source)
    if (!found) return { problem: `${JSON.stringify(source)} is not written as owner/repository` }
    ;[host, owner, repo, ref] = [found[1] ?? null, found[2]!, found[3]!, found[4] ?? null]
  } else [host, owner, repo, ref] = [source.codeForge ?? null, source.owner, source.repo, source.ref?.trim() || null]
  if (host === null && forges.length > 1) return { problem: "does not say on which code forge it is, and this factory has more than one" }
  const parts = [...owner.trim().split("/"), repo.trim()]
  if (parts.some(part => !/^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(part) || part.includes(".."))) return { problem: "has an owner or repository name that cannot be used" }
  if (ref !== null && (!/^[\w][\w./+-]*$/.test(ref) || ref.includes(".."))) return { problem: `asks for ${JSON.stringify(ref)}, which is not the name of a branch, a tag or a commit` }
  const folder = (path ?? "").split("/").filter(part => part && part !== ".").join("/")
  return { source: `${hostOf(host ?? forges[0] ?? "github")}:${parts.join("/")}`, path: folder, ref }
}

export const isBox = (named: { source: string; path: string }): boolean => named.source === box.source && named.path === box.path
const short = (digest: Digest): string => digest.slice(7, 19)

export function readLock(tree: Shelf): Lock | null {
  const text = tree.files.has(LOCK) ? tree.text(LOCK) : null
  if (text === null) return null
  const broken = (what: string, line: number | null = null): null => { tree.problem("error", LOCK, line, what, "This file is written by the command and never by hand. Take it back from the last version that worked, or remove it and run daychain import:update."); return null }
  let value: unknown
  try { value = JSON.parse(text) } catch { return broken("this file is not valid JSON") }
  // JSON.parse takes the last of two equal names without a word.
  try { readYaml(text) } catch (error) { if (error instanceof YamlFault) return broken(`this file ${error.message}`, error.line); throw error }
  const faults = check("daychain#/$defs/lock", value)
  return faults.length ? broken(`${faults[0]!.at.join(".") || "this file"} ${faults[0]!.what}`) : (value as Lock)
}

export class Library {
  readonly imports = new Map<string, Import>()
  /** Every locked source that something in the factory uses. */
  readonly used = new Set<LockedSource>()
  /** What the files name and nobody has locked, or what is locked and not on this machine. */
  readonly missing: { alias: string | null; named: Named; entry: LockedSource | null }[] = []
  private readonly shelves = new Map<string, Shelf>()

  constructor(
    readonly tree: Shelf,
    readonly lock: Lock | null,
    readonly forges: readonly string[],
    private readonly copy: (entry: LockedSource) => Files | null,
  ) {
    if (lock && compare(lock.daychain, version) > 0) tree.problem("refused", LOCK, null, `this factory was made with Daychain ${lock.daychain}, and this is ${version}`, "Install the newer Daychain. An older one could leave out protections it does not know.")
    for (const alias of tree.names("imports")) this.take(alias)
    for (const kind of REPLACED) for (const name of tree.names(kind as SharedKind)) this.replacement(kind as SharedKind, name)
  }

  private take(alias: string): void {
    const { tree } = this, file = tree.path("imports", alias)!, wrong = (what: string, fix: string, line: number | null = null): void => tree.problem("error", file, line, what, fix, "4.1")
    if (alias === "warp" || alias === "team") return wrong(`the name "${alias}" cannot be used`, "The spec keeps this name for others. Rename the file.")
    if (/[\s\\:*?[\]@]/.test(alias)) return wrong(`the name ${JSON.stringify(alias)} cannot be used`, "Use a name without spaces and signs for the file.")
    const doc = tree.doc("imports", alias)
    if (!doc) return
    const named = spell(doc.value["source"], doc.value["path"], this.forges)
    if ("problem" in named) return wrong(`source ${named.problem}`, "Write it as github.com:owner/repository@version.", doc.line("source"))
    const entry = this.lock?.sources.find(item => item.alias === alias && item.source === named.source && item.path === named.path && item.ref === named.ref)
    if (!entry) this.missing.push({ alias, named, entry: null })
    if (!entry) return wrong(`the import "${alias}" has no exact version yet`, "Run daychain import:update. It shows what the import holds and writes the version down.", doc.line("source"))
    const shelf = this.shelf(entry, alias)
    if (!shelf) return this.absent(entry, file, doc.line("source"))
    this.imports.set(alias, { alias, entry, shelf, ...this.select(alias, doc, shelf) })
  }

  private absent(entry: LockedSource, file: string, line: number | null): void {
    const own = isBox(entry)
    this.missing.push({ alias: entry.alias, named: entry, entry })
    this.tree.problem("error", file, line, own ? `the factory in the box of Daychain ${entry.ref?.replace(/^v/, "") ?? "?"} is not on this machine` : `the copy ${short(entry.digest)} of ${entry.source} is not on this machine`, own ? "Run daychain upgrade to use the one of this Daychain. It first shows what changes." : "Run daychain import:update. It gets exactly the version that is written down.", "4.1")
  }

  private shelf(entry: LockedSource, alias: string | null): Shelf | null {
    const key = `${entry.digest} ${alias}`, files = this.copy(entry)
    if (!files) return null
    if (!this.shelves.has(key)) this.shelves.set(key, new Shelf(files, { layer: "import", alias, from: alias ? `the import "${alias}"` : entry.source, digest: entry.digest }, this.tree.report))
    this.used.add(entry)
    return this.shelves.get(key)!
  }

  /** Which parts an import takes: its bundles and lists, without what it excludes. */
  private select(alias: string, doc: Doc, shelf: Shelf): Pick<Import, "selected" | "skills"> {
    const wrong = (what: string, fix: string, line: number | null): void => this.tree.problem("error", doc.file, line, what, fix, "4.1")
    const bundles: string[] = doc.value["bundles"] ?? [], manifest = shelf.doc("manifest", "warp-factory-component-exports"), offered: Fields = manifest?.value["bundles"] ?? {}
    for (const name of bundles) if (!Object.hasOwn(offered, name)) wrong(`"${alias}" has no bundle "${name}"`, Object.keys(offered).length ? `It has: ${Object.keys(offered).join(", ")}.` : "It has no bundles. Name the parts you want instead, for example: workers: { include: [coder] }.", doc.line("bundles"))
    const choose = <T>(kind: string, all: T[], names: (item: T) => string[]): Set<T> => {
      const fits = (pattern: string) => { const glob = /[*?[]/.test(pattern) ? new Bun.Glob(pattern) : null; return all.filter(item => names(item).some(name => (glob ? glob.match(name) : name === pattern))) }
      const chosen = new Set<T>()
      for (const bundle of bundles) for (const pattern of (offered[bundle]?.[kind] ?? []) as string[]) {
        const hits = fits(pattern)
        if (!hits.length) shelf.problem("error", manifest!.file, manifest!.line("bundles", bundle, kind), `the bundle "${bundle}" offers ${JSON.stringify(pattern)} under ${kind}, and there is no such part`, "This has to be put right in the shared source. Until then, name the parts you want one by one.", "4.1")
        for (const hit of hits) chosen.add(hit)
      }
      const list = doc.value[kind] as { include: string[]; exclude?: string[] } | undefined
      for (const pattern of list?.include ?? []) {
        const hits = fits(pattern)
        if (!hits.length) wrong(`"${alias}" has nothing called ${JSON.stringify(pattern)} under ${kind}`, all.length ? `It has: ${all.map(item => names(item)[0]).join(", ")}.` : `It has no ${kind} at all.`, doc.line(kind, "include"))
        for (const hit of hits) chosen.add(hit)
      }
      for (const pattern of list?.exclude ?? []) for (const hit of fits(pattern)) chosen.delete(hit)
      return chosen
    }
    const selected = Object.fromEntries(SHARED.map(kind => [kind, choose(kind, shelf.names(kind), name => [name])])) as Record<SharedKind, Set<string>>
    const skills = [...choose("skills", shelf.skills.filter(skill => skill.worker === null), skill => [skill.path.split("/").at(-1)!, skill.path])]
    if (!skills.length && SHARED.every(kind => !selected[kind].size)) this.tree.problem("warning", doc.file, null, `the import "${alias}" takes nothing`, "Add bundles, or name the parts you want.", "4.1")
    return { selected, skills }
  }

  /** A file at "@alias/name" has to replace something. */
  private replacement(kind: SharedKind, name: string): void {
    const [, alias, part] = /^@([^/]+)\/(.+)$/.exec(name) ?? []
    if (!alias) return
    const file = this.tree.path(kind, name)!, from = this.imports.get(alias)
    if (!from) {
      if (!this.tree.has("imports", alias)) this.tree.problem("error", file, null, `"@${alias}/${part}" changes a part of an import that does not exist`, `Add imports/${alias}.yaml, or move this file out of the folder "@${alias}".`, "4.1")
    } else if (!from.shelf.has(kind, part!)) this.tree.problem("error", file, null, `"${alias}" has no ${oneOf(kind)} "${part}" to change`, `It has: ${from.shelf.names(kind).join(", ") || "none"}.`, "4.1")
  }

  /** The part a file names, or null after a problem. */
  find(kind: SharedKind, ref: unknown, by: Asker): Found | null {
    const no = (what: string, fix: string, section = "4.1", level: "error" | "refused" = "error"): null => { by.shelf.problem(level, by.file, by.line, what, fix, section); return null }
    const one = oneOf(kind)
    if (typeof ref !== "string") {
      const { source, path, name } = ref as { source: string; path?: string; name: string }, named = spell(source, path, this.forges)
      if ("problem" in named) return no(`source ${named.problem}`, "Write it as github.com:owner/repository@version.")
      const entry = this.lock?.sources.find(item => item.source === named.source && item.path === named.path && item.ref === named.ref)
      if (!entry) this.missing.push({ alias: null, named, entry: null })
      if (!entry) return no(`${named.source} has no exact version yet`, "Run daychain import:update.")
      const alias = [...this.imports.values()].find(item => item.entry.digest === entry.digest)?.alias ?? null, shelf = this.shelf(entry, alias)
      if (!shelf) { this.absent(entry, by.shelf.tree ? by.file : LOCK, by.shelf.tree ? by.line : null); return null }
      return this.shared(kind, name, shelf, by) ?? (shelf.has(kind, name) ? null : no(`${named.source} has no ${one} "${name}"`, `It has: ${shelf.names(kind).join(", ") || "none"}.`))
    }
    if (!by.shelf.tree) {
      if (ref.includes("/")) return no(`"${ref}" names a part of another source`, "Inside a shared source, write a plain name for a neighbour, or { source, path, name } for a part of another source.")
      return this.shared(kind, ref, by.shelf, by) ?? (by.shelf.has(kind, ref) ? null : no(`there is no ${one} "${ref}" here`, `There is: ${by.shelf.names(kind).join(", ") || "none"}.`))
    }
    if (/^warp\//.test(ref)) return no(`"${ref}" is served by Warp`, `Only Warp's own product can get it. Use a ${one} of your own or of an import.`, "4.1", "refused")
    if (!ref.includes("/")) {
      const doc = this.tree.doc(kind, ref)
      if (doc) return { shelf: this.tree, name: ref, key: ref, doc }
      return this.tree.has(kind, ref) ? null : no(`there is no ${one} "${ref}"`, this.near(kind, ref), kind === "runners" ? "5.2" : "2")
    }
    const slash = ref.indexOf("/"), alias = ref.slice(0, slash), name = ref.slice(slash + 1), from = this.imports.get(alias)
    if (!from) return this.tree.has("imports", alias) ? null : no(`there is no import "${alias}"`, `Add imports/${alias}.yaml. Imports here: ${[...this.imports.keys()].join(", ") || "none"}.`)
    if (!from.shelf.has(kind, name)) return no(`"${alias}" has no ${one} "${name}"`, `It has: ${from.shelf.names(kind).join(", ") || "none"}.`)
    if (!from.selected[kind].has(name)) return no(`the import "${alias}" does not take the ${one} "${name}"`, `Add it to ${this.tree.path("imports", alias)}: ${kind}: { include: ["${name}"] }.`)
    return this.shared(kind, name, from.shelf, by)
  }

  /** A part of a shared source, or the file in the tree that replaces it. */
  private shared(kind: SharedKind, name: string, shelf: Shelf, by: Asker): Found | null {
    const key = keyOf(shelf, name)
    if (REPLACED.has(kind) && this.tree.has(kind, key) && !(by.shelf.tree && by.self === key)) { const doc = this.tree.doc(kind, key); if (doc) return { shelf: this.tree, name: key, key, doc } }
    const doc = shelf.doc(kind, name)
    return doc ? { shelf, name, key, doc } : null
  }

  private near(kind: SharedKind, name: string): string {
    const elsewhere = [...this.imports.values()].filter(item => item.selected[kind].has(name)).map(item => `${item.alias}/${name}`)
    if (elsewhere.length) return `Did you mean ${elsewhere.join(" or ")}?`
    const all = [...this.tree.names(kind).filter(item => !item.startsWith("@")), ...[...this.imports.values()].flatMap(item => [...item.selected[kind]].map(part => `${item.alias}/${part}`))]
    return all.length ? `There is: ${all.join(", ")}.` : `Make one with daychain make:${oneOf(kind)} ${name}.`
  }
}

const keyOf = (shelf: Shelf, name: string): string => (shelf.tree ? name : `@${shelf.at.alias ?? shelf.at.from}/${name}`)
/** As a file in the tree writes it. */
export const refOf = (key: string): string => key.replace(/^@/, "")
