// The state folder of this machine, DAYCHAIN_HOME: approvals, the copy in force,
// what the owner set in the app, where things are, and copies of shared sources.
// Nothing in it comes from a repository.

import { randomUUID } from "node:crypto"
import { existsSync, linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { box, boxFiles } from "./box"
import type { Approval, Choice, Digest, Id, LockedSource, MachineModels, Places, Policy, Problem, ResolvedFactory, Where } from "./contract"
import { type Files, FilesFault, folderDigest, readFolder, readPlain, TEXT_BYTES, textOf, valueDigest } from "./files"
import type { History } from "./history"
import { isBox } from "./library"
import type { Base, Machine } from "./resolve"
import { realOf } from "./site"
import { check } from "./spec"
import { readYaml, YamlFault } from "./yaml"

/** A whole approved factory, with what is needed to lay the owner's later choices over it. */
export type Kept = { factory: ResolvedFactory; base: Base }
/** Where a copy came from. */
type Source = Pick<LockedSource, "source" | "path" | "commit">

/** Which file says that this machine has met the factory in this folder. Also used when a copy of the data comes back in another folder: linux/src/restore/rehome.ts. */
export const metAt = (tree: string): string => `trees/${valueDigest(tree).slice(7, 39)}.json`

export class State {
  readonly problems: Problem[] = []
  private readonly tree: string
  /** One small file for each factory, so that commands at the same time do not undo each other. */
  private readonly met: string
  constructor(private readonly where: Where) { this.tree = realOf(where.tree); this.met = metAt(this.tree) }

  /** Null until the machine has met this factory. */
  id(): Id | null {
    const found = this.json<{ factory: Id }>(this.met)?.factory
    if (found && /^[0-9a-f-]{36}$/.test(found)) return found
    if (existsSync(join(this.where.home, this.met))) this.broken(this.met, null, "is damaged, so nobody can say what you agreed to", "Take it back from a backup, or remove it. Then the factory asks for your yes again.")
    return null
  }
  meet(): Id {
    // Whoever comes second takes what the first one wrote.
    if (!existsSync(join(this.where.home, this.met))) this.save(this.met, this.fresh(), true)
    const id = this.id()
    if (!id) throw new FilesFault(this.met, "in the state folder is damaged", "Take it back from a backup, or remove it")
    return id
  }
  private fresh(): { tree: string; factory: Id } { return { tree: this.tree, factory: randomUUID() } }

  /** A new factory in the place of an earlier one begins without anything that was said about that one. */
  begin(): void { this.save(this.met, this.fresh()) }

  /** Null when there is none, and when it is not what was recorded for this factory. */
  approval(): Approval | null {
    const found = this.own<Approval>("approval")
    if (!found) return null
    return found.factory === this.id() && found.digest === approvalDigest(found) ? found : null
  }
  kept(): Kept | null { return this.own<Kept>("in-force") }
  choices(): Choice[] { return this.own<Choice[]>("choices") ?? [] }
  history(): History | null { return this.own<History>("history") }
  keep(name: "approval" | "in-force" | "choices" | "history", value: unknown): void { this.save(`factories/${this.meet()}/${name}.json`, value) }
  forget(...names: ("approval" | "in-force")[]): void { const id = this.id(); if (id) for (const name of names) rmSync(join(this.where.home, "factories", id, `${name}.json`), { force: true }) }

  /** Everything that a machine adds to the files of a factory. */
  machine(): Machine {
    const policy = this.yaml<Policy>("policy.yaml", "policy")
    return { policy, places: this.places(), models: this.models(), choices: this.choices(), copy: entry => this.copy(entry) }
  }
  places(): Places { const found = this.yaml<Places>("places.yaml", "places"); return found && found !== "broken" ? found : { version: 1, repositories: {} } }
  models(): MachineModels { const found = this.yaml<MachineModels>("models.yaml", "models"); return found && found !== "broken" ? found : { version: 1, providers: {}, names: {} } }

  /**
   * The files of a source, when this machine got them itself from exactly there. A lock
   * file comes with a repository, so its word about where a copy is from is not enough.
   */
  copy(entry: Source & { digest: Digest }): Files | null {
    if (isBox(entry) && entry.commit === null && entry.digest === box.digest) return boxFiles
    return existsSync(join(this.where.home, recordOf(entry))) ? this.filesOf(entry.digest) : null
  }
  /** Keeps a shared source by its digest, and remembers where it is from. */
  store(files: Files, { source, path, commit }: Source): Digest {
    const digest = folderDigest(files), folder = this.copyOf(digest)
    if (!this.filesOf(digest)) {
      const fresh = `${folder}.${randomUUID()}`
      try {
        mkdirSync(fresh, { recursive: true, mode: 0o700 })
        for (const [name, bytes] of files) { mkdirSync(dirname(join(fresh, name)), { recursive: true, mode: 0o700 }); writeFileSync(join(fresh, name), bytes, { mode: 0o600, flag: "wx" }) }
        this.putInPlace(fresh, folder, digest)
      } finally { rmSync(fresh, { recursive: true, force: true }) }
    }
    const from = { source, path, commit, digest }
    this.save(recordOf(from), from)
    return digest
  }
  /** Another command may do the same at this moment and may be reading what is there. So a good copy is never taken away, and only a damaged one is moved aside. */
  private putInPlace(fresh: string, folder: string, digest: Digest): void {
    for (let tries = 0; ; tries++) {
      try { return renameSync(fresh, folder) } catch (error) {
        if (this.filesOf(digest)) return
        if (tries === 5) throw error
      }
      const aside = `${folder}.${randomUUID()}`
      try { renameSync(folder, aside) } catch (error) { if (!isGone(error)) throw error }
      rmSync(aside, { recursive: true, force: true })
    }
  }
  /** Whoever changed a copy has changed what the owner agreed to. */
  private filesOf(digest: Digest): Files | null {
    for (let tries = 0; ; tries++) {
      if (!existsSync(this.copyOf(digest))) return null
      try { const files = readFolder(this.copyOf(digest)); return folderDigest(files) === digest ? files : null } catch (error) {
        if (error instanceof FilesFault) return null
        // Moved aside while it was being read.
        if (!isGone(error) || tries === 5) throw error
      }
    }
  }
  private copyOf(digest: Digest): string { return join(this.where.home, "copies", digest.slice(7)) }

  private own<T>(name: string): T | null { const id = this.id(); return id ? this.json<T>(`factories/${id}/${name}.json`) : null }
  private json<T>(name: string): T | null {
    const path = join(this.where.home, name)
    if (!existsSync(path)) return null
    try { return JSON.parse(textOf(readPlain(path, name)) ?? "") as T } catch (error) {
      if (error instanceof SyntaxError || error instanceof FilesFault) return null
      throw error
    }
  }
  private broken(name: string, line: number | null, what: string, fix: string): "broken" {
    const problem: Problem = { level: "refused", file: name, line, what: `${name} in the state folder ${what}`, fix, spec: null }
    if (!this.problems.some(item => item.what === problem.what)) this.problems.push(problem)
    return "broken"
  }
  private yaml<T>(name: string, form: string): T | null | "broken" {
    const path = join(this.where.home, name), broken = (line: number | null, what: string, fix: string): "broken" => this.broken(name, line, what, fix)
    if (!existsSync(path)) return null
    try {
      const bytes = readPlain(path, name), text = bytes.length > TEXT_BYTES ? null : textOf(bytes)
      if (text === null) return broken(null, "is not a text file of at most 64 KB", "Correct it, or remove it if nobody needs it.")
      const { value } = readYaml(text), [fault] = check(`daychain#/$defs/${form}`, value)
      return fault ? broken(null, `is not right: ${fault.at.join(".") || "it"} ${fault.what}`, "Correct it, or remove it if nobody needs it.") : (value as T)
    } catch (error) {
      if (error instanceof YamlFault) return broken(error.line, `is not right: ${error.message}`, "Correct that line.")
      if (error instanceof FilesFault) return broken(null, error.message, error.fix)
      if ((error as NodeJS.ErrnoException).code === "EACCES") return broken(null, "cannot be read", "Give the factory's account the right to read it.")
      throw error
    }
  }

  savePlaces(places: Places): void { this.save("places.yaml", places) }
  saveModels(models: MachineModels): void { this.save("models.yaml", models) }
  /** `once` leaves a file that is there already as it is. */
  private save(name: string, value: unknown, once = false): void {
    const path = join(this.where.home, name), fresh = `${path}.${randomUUID()}`
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    writeFileSync(fresh, name.endsWith(".yaml") ? `${Bun.YAML.stringify(value, null, 2)}\n` : `${JSON.stringify(value, null, 1)}\n`, { mode: 0o600, flag: "wx" })
    if (!once) return renameSync(fresh, path)
    try { linkSync(fresh, path) } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error } finally { rmSync(fresh, { force: true }) }
  }
}

const recordOf = ({ source, path, commit, digest }: Source & { digest: Digest }): string => `sources/${valueDigest([source, path, commit, digest]).slice(7)}.json`
export const approvalDigest = ({ values, sources, daychain }: Pick<Approval, "values" | "sources" | "daychain">): Digest => valueDigest({ values, sources, daychain })

const isGone = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT"
