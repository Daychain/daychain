// Shared memory. The truth is one Markdown file per record in a git repository
// that people can open and edit; the search index is rebuilt from the files
// whenever needed. Memory informs work. It never grants anything.

import type { Database } from "bun:sqlite"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Principal, Id, Memory, MemoryDoc, MemoryKind, MemoryRefusal, MemoryStatus, MemoryWrite, Millis } from "../contract"
import { git } from "../git/plain"
import { matches, overlaps } from "../core/globs"
import { isPerson } from "../core/rules"
import { matchAny, oneLine, sha256, terms } from "../text"
import { parseFrontmatter, writeFrontmatter } from "./frontmatter"
import type { Guard } from "./guard"

export type MemoryEntry = MemoryDoc & {
  /** Why the file cannot be used as a record. It is still listed and found. */
  problem: string | null
  /** An objection to a record. A person's record stays in force until a person decides. */
  dispute: { by: Principal; why: string } | null
  /** Set when a draft was accepted. */
  adopted: { by: Principal; at: Millis } | null
  /** Who took it out of use, and why. */
  retired: { by: Principal; why: string } | null
}

export interface MemoryStore extends Memory {
  search(text: string, options: { scope: string[]; limit: number; kind?: MemoryKind | undefined }): MemoryEntry[]
  read(id: Id): MemoryEntry | null
  /** Every file, records with a problem included, newest first. */
  all(): MemoryEntry[]
  /** An earlier version of a file, read as the file itself would be: what may not be shown of it stays hidden. */
  parse(path: string, content: Uint8Array): MemoryEntry
  /** Why `write` would refuse this now, or null. */
  would(doc: MemoryWrite, actor: Principal): Promise<{ reason: MemoryRefusal; detail: string } | null>
  /** Records an objection. The only thing an agent can do to a person's record. */
  dispute(id: Id, why: string, actor: Principal): Promise<void>
  /** Turns a draft into a current record. Lessons go through `learn.ts`, which decides who may. */
  adopt(id: Id, actor: Principal): Promise<MemoryEntry>
  /** Writes an earlier version again, as the newest one. `content` is the file as it was then: see `versions.ts`. */
  restore(id: Id, content: Uint8Array, actor: Principal): Promise<MemoryEntry>
  /** Those that count instead of this one, because one of them took the place of another. */
  insteadOf(entry: MemoryEntry): MemoryEntry[]
  /** Commits what people changed on disk. Runs before every write; call it on a timer to commit sooner. */
  sync(): Promise<string[]>
}

export type MemoryOptions = {
  /** The folder, inside the engine's state directory. Created when missing. */
  dir: string
  db: Database
  guard: Guard
  /** Whether a piece of evidence such as `attempt:12` or `commit:ab12cd` really exists. */
  evidenceExists: (ref: string) => boolean
  now: () => Millis
}

const VERSION = 2
const DAY = 86_400_000
const KEEPS_FOR: Partial<Record<MemoryKind, Millis>> = { finding: 30 * DAY, lesson: 90 * DAY }
const KINDS: MemoryKind[] = ["plan", "decision", "finding", "lesson", "note", "skill"]
const STATUSES: MemoryStatus[] = ["draft", "current", "superseded", "retired", "disputed"]
/** These change how others work, so an agent's version starts as a draft that someone else accepts. */
const NEEDS_ADOPTION = new Set<MemoryKind>(["lesson", "skill"])
const ACTOR = /^(agent:[\w.-]+|service:[\w.-]+|(?:person|program):[\w.@-]+|system)$/
const isActor = (value: unknown): value is Principal => typeof value === "string" && ACTOR.test(value)
/** Follows from who wrote it, so a record cannot claim another way in. */
const viaOf = (by: Principal): MemoryDoc["via"] => (isPerson(by) ? "person" : /^(agent|person|program):/.test(by) ? "tool" : "learning")
/** Who an edit on disk is by: the store cannot know the name, only that it was a person. */
const ON_DISK = "person:local"
const MAX_FILE_BYTES = 256 * 1024
/** Share of words two records of one kind and place have in common before they count as the same thing. */
const NEARLY_THE_SAME = 0.7

/** Written or accepted by a person. One agent alone never replaces, withdraws or silences such a record. */
export const isPersons = (entry: Pick<MemoryEntry, "by" | "adopted">) => isPerson(entry.by) || (entry.adopted !== null && isPerson(entry.adopted.by))

type Row = { path: string; id: string; stamp: string; digest: string; changed: number; json: string }
type Change = { path: string; before: string | null; after: string }

export async function createMemory(options: MemoryOptions): Promise<MemoryStore> {
  const { dir, db, guard, evidenceExists, now } = options
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(dir, ".git"))) await git(dir)(["init", "-q", "-b", "main"])
  // This process is the only writer, so a lock found at start is left over from a crash.
  rmSync(join(dir, ".git", "index.lock"), { force: true })
  prepareTables(db)
  const pending = join(dir, ".git", "daychain-pending.json")
  if (existsSync(pending)) {
    undo(JSON.parse(readFileSync(pending, "utf8")))
    await unstage()
  }
  const uncommitted = await dirty()
  db.run("UPDATE mem_doc SET changed = 1 WHERE path IN (SELECT value FROM json_each(?))", [JSON.stringify(uncommitted)])
  scan(new Set(uncommitted))

  // ── Files and index ────────────────────────────────────────────────────────

  function write(path: string, text: string) {
    const full = join(dir, path)
    mkdirSync(dirname(full), { recursive: true })
    const temporary = join(dir, ".git", "daychain-write.tmp")
    writeFileSync(temporary, text, { mode: 0o600 })
    renameSync(temporary, full)
  }

  /** Puts back every file of a write that never got its commit, unless someone changed it since. */
  function undo(changes: Change[]) {
    for (const { path, before, after } of changes) {
      const full = join(dir, path)
      if (!existsSync(full) || sha256(readFileSync(full)) !== sha256(after)) continue
      if (before === null) {
        rmSync(full)
        forget(path)
      } else {
        write(path, before)
        index(path, readFileSync(full), stampOf(path), false)
      }
    }
    rmSync(pending, { force: true })
  }

  async function dirty(): Promise<string[]> {
    const raw = new TextDecoder().decode(await git(dir)(["status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"]))
    return raw.split("\0").filter(Boolean).map(line => line.slice(3))
  }

  /** Makes git's staging area equal to the last commit, so the next one does not carry half of a failed one. */
  async function unstage() {
    await git(dir)(["read-tree", "HEAD"]).catch(() => git(dir)(["read-tree", "--empty"]))
  }

  function stampOf(path: string) {
    const file = lstatSync(join(dir, path), { bigint: true })
    return `${file.ino}:${file.size}:${file.mtimeNs}:${file.ctimeNs}`
  }

  function paths(): string[] {
    const found: string[] = []
    const walk = (folder: string, depth: number) => {
      for (const item of readdirSync(join(dir, folder), { withFileTypes: true })) {
        const path = folder ? `${folder}/${item.name}` : item.name
        if (item.isDirectory() && depth < 4 && !item.name.startsWith(".")) walk(path, depth + 1)
        else if (item.isFile() && item.name.endsWith(".md") && !item.name.startsWith(".")) found.push(path)
      }
    }
    walk("", 0)
    return found.sort()
  }

  function forget(path: string) {
    db.run("DELETE FROM mem_fts WHERE rowid IN (SELECT rowid FROM mem_doc WHERE path = ?)", [path])
    db.run("DELETE FROM mem_doc WHERE path = ?", [path])
  }

  /** `changed` marks an edit made on disk that has no commit yet. */
  function index(path: string, content: Uint8Array, stamp: string, changed: boolean) {
    forget(path)
    let entry = parseRecord(path, content, guard)
    if (changed && !entry.problem && !isPerson(entry.by)) entry = { ...entry, by: ON_DISK, via: "person" }
    const taken = db.query<{ path: string }, [string]>("SELECT path FROM mem_doc WHERE id = ?").get(entry.id)
    if (taken) entry = { ...entry, id: fileId(path), status: "draft", problem: `It has the same id as ${taken.path}.` }
    const added = db
      .query("INSERT INTO mem_doc (path, id, stamp, digest, changed, json) VALUES (?, ?, ?, ?, ?, ?)")
      .run(path, entry.id, stamp, sha256(content), changed ? 1 : 0, JSON.stringify(entry))
    db.query("INSERT INTO mem_fts (rowid, title, body, scope) VALUES (?, ?, ?, ?)").run(added.lastInsertRowid, entry.title, entry.body, entry.scope.join(" "))
  }

  /**
   * Brings the index up to date with the folder. Cheap when nothing changed: one look at each file's stamp.
   * A rebuilt index cannot know which files a person changed, so the start passes what git says.
   */
  function scan(uncommitted: Set<string> | null = null) {
    const known = new Map(db.query<Row, []>("SELECT path, id, stamp, digest, changed, json FROM mem_doc").all().map(row => [row.path, row]))
    const rebuilt = uncommitted !== null && known.size === 0
    db.transaction(() => {
      const found = paths()
      const present = new Set(found)
      for (const path of known.keys()) if (!present.has(path)) forget(path)
      for (const path of found) {
        const stamp = stampOf(path)
        const row = known.get(path)
        if (row?.stamp === stamp) continue
        const content = readFileSync(join(dir, path))
        if (row && row.digest === sha256(content)) db.run("UPDATE mem_doc SET stamp = ? WHERE path = ?", [stamp, path])
        else index(path, content, stamp, !rebuilt || uncommitted.has(path))
      }
    })()
  }

  const entries = (): MemoryEntry[] => {
    scan()
    return db.query<{ json: string }, []>("SELECT json FROM mem_doc").all().map(row => JSON.parse(row.json) as MemoryEntry)
  }
  const read = (id: Id): MemoryEntry | null => {
    scan()
    const row = db.query<{ json: string }, [string]>("SELECT json FROM mem_doc WHERE id = ?").get(id)
    return row ? (JSON.parse(row.json) as MemoryEntry) : null
  }

  // ── Writing ────────────────────────────────────────────────────────────────

  /** Writes happen one after the other, each with its own commit. */
  let last: Promise<unknown> = Promise.resolve()
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = last.then(work, work)
    last = next.catch(() => {})
    return next
  }

  async function commit(message: string, actor: Principal, changed: string[]) {
    const run = git(dir, { name: actor, email: `${actor.replace(/[^\w.-]/g, "-")}@daychain.invalid` })
    await run(["add", "--force", "--all", "--", ...changed])
    const staged = await run(["diff", "--cached", "--name-only", "-z"])
    if (staged.length) await run(["commit", "--quiet", "--no-verify", "--message", message])
  }

  /** All files change together with one commit, or none does. */
  async function apply(files: { path: string; text: string }[], message: string, actor: Principal) {
    const changes = files.map(({ path, text }): Change => {
      const full = join(dir, path)
      return { path, before: existsSync(full) ? readFileSync(full, "utf8") : null, after: text }
    })
    // Written whole or not at all, like the files, so it can always be read back after a crash.
    write(join(".git", "daychain-pending.json"), JSON.stringify(changes))
    try {
      db.transaction(() => {
        for (const { path, after } of changes) {
          write(path, after)
          index(path, new TextEncoder().encode(after), stampOf(path), false)
        }
      })()
      await commit(message, actor, files.map(file => file.path))
    } catch (error) {
      undo(changes)
      await unstage().catch(() => {})
      throw new Error(`I could not save this to memory, and put everything back as it was. ${error instanceof Error ? error.message : String(error)}`)
    }
    rmSync(pending, { force: true })
  }

  async function takeOver(): Promise<string[]> {
    const gone = await dirty()
    scan()
    const rows = db.query<Row, []>("SELECT path, id, stamp, digest, changed, json FROM mem_doc WHERE changed = 1").all()
    const ready: string[] = gone.filter(path => path.endsWith(".md") && !existsSync(join(dir, path)))
    for (const row of rows) {
      const entry = JSON.parse(row.json) as MemoryEntry
      // Something private that got into a file by hand stays out of git's history until it is removed.
      const text = readFileSync(join(dir, row.path), "utf8")
      if (guard(text)?.reason === "secret") continue
      // The record now says what a person wants it to say, so it is theirs.
      const parsed = parseFrontmatter(text)
      if (!entry.problem && parsed.ok && parsed.meta.by !== entry.by) write(row.path, writeFrontmatter({ ...parsed.meta, by: entry.by }, parsed.body))
      index(row.path, readFileSync(join(dir, row.path)), stampOf(row.path), false)
      ready.push(row.path)
    }
    if (!ready.length) return []
    try {
      await commit("Edited outside the engine", ON_DISK, ready)
    } catch (error) {
      for (const path of ready) db.run("UPDATE mem_doc SET changed = 1 WHERE path = ?", [path])
      throw error
    }
    return ready
  }

  const file = (entry: MemoryEntry, changes: Record<string, unknown>) => {
    const parsed = parseFrontmatter(readFileSync(join(dir, entry.path), "utf8"))
    if (!parsed.ok) throw new Error(`${entry.path} cannot be changed until its details are repaired. ${parsed.problem}`)
    return { path: entry.path, text: writeFrontmatter({ ...parsed.meta, ...changes }, parsed.body) }
  }

  /** The record, or a plain error. Used by everything that changes one that exists. */
  function existing(id: Id, actor: Principal): MemoryEntry {
    if (!ACTOR.test(actor)) throw new Error("This change names nobody who may make it.")
    const entry = read(id)
    if (!entry) throw new Error(`There is no record ${oneLine(id, 80)}.`)
    if (entry.problem) throw new Error(`${entry.path} cannot be changed until it is repaired. ${entry.problem}`)
    return entry
  }

  /** Reasons go into files too, so they pass the same check. */
  function reason(why: string): string {
    const line = oneLine(why, 400)
    if (!line) throw new Error("Say why.")
    const refused = guard(why)
    if (refused) throw new Error(refused.detail)
    return line
  }

  function near(doc: MemoryWrite): MemoryEntry | null {
    const words = terms(`${doc.title} ${doc.body}`, 400)
    const rows = db
      .query<{ json: string }, [string]>("SELECT d.json FROM mem_fts JOIN mem_doc d ON d.rowid = mem_fts.rowid WHERE mem_fts MATCH ? ORDER BY bm25(mem_fts, 4.0, 1.0, 1.0) LIMIT 20")
      .all(matchAny(words.slice(0, 60)))
    for (const row of rows) {
      const other = JSON.parse(row.json) as MemoryEntry
      if (other.problem || other.kind !== doc.kind || other.id === doc.supersedes) continue
      if (other.status === "superseded" || other.status === "retired" || !sharesScope(other.scope, doc.scope)) continue
      const theirs = new Set(terms(`${other.title} ${other.body}`, 400))
      const shared = words.filter(word => theirs.has(word)).length
      const sameTitle = oneLine(other.title, 200).toLowerCase() === oneLine(doc.title, 200).toLowerCase()
      if (sameTitle || shared / (words.length + theirs.size - shared) >= NEARLY_THE_SAME) return other
    }
    return null
  }

  type WriteResult = { ok: true; doc: MemoryEntry } | { ok: false; reason: MemoryRefusal; detail: string }

  /** What stands in the way of this note, and otherwise the record that it replaces. */
  async function look(doc: MemoryWrite, actor: Principal): Promise<{ ok: true; old: MemoryEntry | null; evidence: string[] } | Extract<WriteResult, { ok: false }>> {
    const refuse = (reason: MemoryRefusal, detail: string) => ({ ok: false as const, reason, detail }), fault = faultIn(doc, actor)
    if (fault) return refuse("invalid", fault)
    const refused = guard(doc.body) ?? guard([doc.title, ...doc.scope, ...doc.evidence].join("\n"))
    if (refused) return refuse(refused.reason, refused.detail)
    const evidence = doc.evidence.map(ref => ref.trim())
    if ((doc.kind === "finding" || doc.kind === "lesson") && !evidence.length) return refuse("no_evidence", `A ${doc.kind} has to point at what shows it, for example "attempt:12" or "commit:3f9a2b1".`)
    // A model can make up a reference. A person and the engine itself are taken at their word.
    const unknown = actor.startsWith("agent:") ? evidence.find(ref => !evidenceExists(ref)) : undefined
    if (unknown !== undefined) return refuse("no_evidence", `I cannot find "${oneLine(unknown, 80)}", so it does not count as evidence.`)
    await takeOver()

    const old = doc.supersedes === null ? null : read(doc.supersedes)
    if (doc.supersedes !== null) {
      if (!old || old.problem) return refuse("invalid", `There is no record ${oneLine(doc.supersedes, 80)} to replace.`)
      if (old.kind !== doc.kind) return refuse("invalid", `${old.id} is a ${old.kind}, so a ${doc.kind} cannot replace it.`)
      if (isPersons(old) && !isPerson(actor)) return refuse("person_owned", `"${old.title}" (${old.id}) was written or accepted by a person. You can dispute it and say why; a person decides.`)
      if (old.status === "superseded" || old.status === "retired") return refuse("invalid", `${old.id} is already ${old.status}. Replace the record that is in force now.`)
    }
    const twin = near(doc)
    return twin ? refuse("duplicate", `This is nearly the same as "${twin.title}" (${twin.id}, by ${twin.by}). Replace that record with "supersedes" if yours is better, or leave it.`) : { ok: true, old, evidence }
  }

  async function add(doc: MemoryWrite, actor: Principal): Promise<WriteResult> {
    const found = await look(doc, actor)
    if (!found.ok) return found
    const { old, evidence } = found, at = now()
    const title = oneLine(doc.title, 200)
    const id = freeId(doc.kind, `${title}\n${actor}\n${at}`)
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50).replace(/-$/, "")
    const path = `${doc.kind}s/${new Date(at).toISOString().slice(0, 10)}-${slug ? slug + "-" : ""}${id.slice(-8)}.md`
    const keeps = KEEPS_FOR[doc.kind]
    const draft = NEEDS_ADOPTION.has(doc.kind) && !isPerson(actor)
    const text = writeFrontmatter(
      {
        id,
        kind: doc.kind,
        title,
        status: draft ? "draft" : "current",
        scope: doc.scope,
        by: actor,
        at: new Date(at).toISOString(),
        evidence,
        supersedes: old?.id,
        reviewBy: keeps ? new Date(at + keeps).toISOString() : null,
      },
      doc.body,
    )
    // A draft replaces nothing until it is accepted.
    const files = [{ path, text }, ...(old && !draft ? [file(old, { status: "superseded" })] : [])]
    await apply(files, `${old ? "Replace" : "Add"} ${doc.kind} ${id}\n\n${title}`, actor)
    return { ok: true, doc: read(id)! }
  }

  function freeId(kind: MemoryKind, seed: string): Id {
    for (let n = 0; ; n++) {
      const id = `${kind}-${sha256(`${seed}\n${n}`).slice(0, 8)}`
      if (!read(id)) return id
    }
  }

  const change = (id: Id, actor: Principal, message: string, decide: (entry: MemoryEntry) => Record<string, unknown>, others: (entry: MemoryEntry) => ReturnType<typeof file>[] = () => []) =>
    inTurn(async () => {
      await takeOver()
      const entry = existing(id, actor)
      await apply([file(entry, decide(entry)), ...others(entry)], `${message} ${id}\n\n${entry.title}`, actor)
      return read(id)!
    })

  /** All that replaced one another, whichever way round. One of them counts at a time. */
  function insteadOf(entry: MemoryEntry): MemoryEntry[] {
    const all = entries().filter(other => !other.problem), chain = new Set([entry.id])
    for (let before = 0; before < chain.size;) {
      before = chain.size
      for (const { id, supersedes } of all) if (supersedes !== null && (chain.has(id) || chain.has(supersedes))) { chain.add(id); chain.add(supersedes) }
    }
    return all.filter(other => other.id !== entry.id && chain.has(other.id) && (other.status === "current" || other.status === "disputed"))
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  return {
    read,
    all: () => entries().sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)),

    parse: (path, content) => parseRecord(path, content, guard),

    search(text, { scope, limit, kind }) {
      scan()
      const words = terms(text)
      const rows = words.length
        ? db.query<{ json: string }, [string]>("SELECT d.json FROM mem_fts JOIN mem_doc d ON d.rowid = mem_fts.rowid WHERE mem_fts MATCH ? ORDER BY bm25(mem_fts, 4.0, 1.0, 2.0), d.id").all(matchAny(words))
        : []
      const found = rows.map(row => JSON.parse(row.json) as MemoryEntry).filter(entry => (kind === undefined || entry.kind === kind) && (!scope.length || sharesScope(entry.scope, scope)))
      // What was replaced or withdrawn can still be looked up, but never ahead of what holds now.
      const over = (entry: MemoryEntry) => (entry.status === "superseded" || entry.status === "retired" ? 1 : 0)
      return found.sort((a, b) => over(a) - over(b)).slice(0, Math.max(0, Math.min(limit, 100)))
    },

    recall(task) {
      const at = now()
      const words = new Set(terms([task.title, task.goal, ...task.accept].join(" "), 200))
      const places = [...task.paths, ...task.testPaths, ...task.read]
      const ranked = entries()
        .filter(entry => entry.status === "current" && !entry.problem && entry.kind !== "skill" && (entry.reviewBy === null || entry.reviewBy > at))
        .map(entry => {
          const shared = terms(`${entry.title} ${entry.body}`, 200).filter(word => words.has(word)).length
          const wide = entry.scope.some(scope => /^\*{1,2}(\/\*{1,2})?$/.test(scope))
          const here = !wide && entry.scope.some(scope => (isTag(scope) ? words.has(scope.toLowerCase()) || scope === task.kind : places.some(place => overlaps(scope, place))))
          // Without a place it must be about the same thing. With another place it is about something else.
          // One agent's note about "everything" has to earn its place in every brief; an agreed rule has.
          const agreed = isPerson(entry.by) || entry.adopted !== null
          const relevant = here || (wide && agreed) || ((wide || entry.scope.length === 0) && shared >= 3)
          return { entry, score: relevant ? (here ? 100 : 0) + (agreed ? 20 : 0) + Math.min(shared, 50) + 1 : 0 }
        })
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score || b.entry.at - a.entry.at || (a.entry.id < b.entry.id ? -1 : 1))
        .slice(0, 5)
        .map(item => item.entry)
      return {
        lines: ranked.map(entry => `${entry.id}: ${oneLine(entry.title, 100)}. ${oneLine(entry.body.replace(/^[#>\s]+/, ""), 160)}${entry.kind === "decision" && !isPerson(entry.by) && !entry.adopted ? ` (${entry.by} chose this alone)` : ""}${entry.dispute ? ` (${entry.dispute.by} disagrees)` : ""}`),
        ids: ranked.map(entry => entry.id),
      }
    },

    write: (doc, actor) => inTurn(() => add(doc, actor)),
    would: (doc, actor) => inTurn(async () => { const found = await look(doc, actor); return found.ok ? null : { reason: found.reason, detail: found.detail } }),

    async retire(id, why, actor) {
      const line = reason(why)
      await change(id, actor, "Retire", entry => {
        if (isPersons(entry) && !isPerson(actor)) throw new Error(`"${entry.title}" was written or accepted by a person, so only a person can retire it. You can dispute it.`)
        return { status: "retired", retiredBy: actor, retiredWhy: line }
      })
    },

    async dispute(id, why, actor) {
      const line = reason(why)
      await change(id, actor, "Dispute", entry => {
        if (entry.status !== "current" && entry.status !== "draft") throw new Error(`${entry.id} is ${entry.status}, so there is nothing to dispute.`)
        // Otherwise one agent could silence a person's decision for every other agent.
        const stays = isPersons(entry) && !isPerson(actor)
        return { ...(stays ? {} : { status: "disputed" }), disputedBy: actor, disputedWhy: line }
      })
    },

    adopt: (id, actor) =>
      change(
        id,
        actor,
        "Adopt",
        entry => {
          if (entry.status !== "draft") throw new Error(`${entry.id} is ${entry.status}, not a draft.`)
          if (entry.by === actor && !isPerson(actor)) throw new Error("An agent cannot accept its own proposal. Another one has to agree.")
          return { status: "current", adoptedBy: actor, adoptedAt: new Date(now()).toISOString() }
        },
        entry => {
          const old = entry.supersedes === null ? null : read(entry.supersedes)
          if (!old || old.problem || old.status === "superseded" || old.status === "retired") return []
          if (isPersons(old) && !isPerson(actor)) throw new Error(`"${old.title}" was written or accepted by a person, so only a person can replace it.`)
          return [file(old, { status: "superseded" })]
        },
      ),

    insteadOf,
    restore: (id, content, actor) =>
      inTurn(async () => {
        await takeOver()
        const entry = existing(id, actor), then = parseFrontmatter(new TextDecoder().decode(content)), old = parseRecord(entry.path, content, guard)
        if (!then.ok || old.problem || old.id !== id || old.kind !== entry.kind) throw new Error(`That version of ${id} cannot be used. ${old.problem ?? "It is another kind of record."}`)
        const others = insteadOf(entry), theirs = isPerson(actor) ? undefined : [entry, ...others].find(isPersons), at = now()
        if (theirs) throw new Error(`"${theirs.title}" was written or accepted by a person, so only a person can bring another version back.`)
        const twin = near({ ...old, supersedes: id })
        if (twin && !others.some(other => other.id === twin.id)) throw new Error(`This is nearly the same as "${twin.title}" (${twin.id}), which counts now. Take that one out of use first.`)
        const keeps = KEEPS_FOR[entry.kind], draft = NEEDS_ADOPTION.has(entry.kind) && !isPerson(actor)
        const meta = {
          ...then.meta, status: draft ? "draft" : "current", disputedBy: null, disputedWhy: null, retiredBy: null, retiredWhy: null,
          ...(isPerson(actor) ? { adoptedBy: actor, adoptedAt: new Date(at).toISOString() } : {}),
          // Its time may have run out since, and then nobody would be told although it counts.
          ...(keeps && old.reviewBy !== null && old.reviewBy <= at ? { reviewBy: new Date(at + keeps).toISOString() } : {}),
        }
        await apply([{ path: entry.path, text: writeFrontmatter(meta, then.body) }, ...(draft ? [] : others.map(other => file(other, { status: "superseded" })))], `Restore ${id}\n\n${old.title}`, actor)
        return read(id)!
      }),

    sync: () => inTurn(takeOver),
  }
}

function prepareTables(db: Database) {
  db.run("CREATE TABLE IF NOT EXISTS mem_meta (version INTEGER NOT NULL)")
  if (db.query<{ version: number }, []>("SELECT version FROM mem_meta").get()?.version === VERSION) return
  db.transaction(() => {
    for (const table of ["mem_meta", "mem_doc", "mem_fts"]) db.run(`DROP TABLE IF EXISTS ${table}`)
    db.run("CREATE TABLE mem_meta (version INTEGER NOT NULL)")
    db.run(`INSERT INTO mem_meta VALUES (${VERSION})`)
    db.run("CREATE TABLE mem_doc (path TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, stamp TEXT NOT NULL, digest TEXT NOT NULL, changed INTEGER NOT NULL, json TEXT NOT NULL)")
    db.run("CREATE VIRTUAL TABLE mem_fts USING fts5 (title, body, scope, content='', contentless_delete=1, tokenize='porter unicode61')")
  })()
}

/** A scope without wildcards, folders or an extension is a tag, for example `billing`. */
const isTag = (scope: string) => !/[*/.?{]/.test(scope)

/** No scope at all means the record is not tied to a place, so it can meet any other. */
const sharesScope = (a: string[], b: string[]) =>
  !a.length || !b.length || a.some(x => b.some(y => (isTag(x) || isTag(y) ? x.toLowerCase() === y.toLowerCase() || matches(x, [y]) || matches(y, [x]) : overlaps(x, y))))

const fileId = (path: string) => `file-${sha256(path).slice(0, 8)}`

function faultIn(doc: MemoryWrite, actor: Principal): string | null {
  const texts = (value: unknown, most: number) => Array.isArray(value) && value.length <= most && value.every(item => typeof item === "string" && item.trim() !== "" && item.length <= 300 && !/[\p{Cc}]/u.test(item))
  if (!ACTOR.test(actor)) return "This record names nobody who may write it."
  if (!KINDS.includes(doc.kind)) return `The kind has to be one of ${KINDS.join(", ")}.`
  if (typeof doc.title !== "string" || !oneLine(doc.title, 200) || doc.title.length > 200) return "Give it a title of at most 200 characters."
  if (typeof doc.body !== "string" || !doc.body.trim()) return "The record is empty."
  if (!texts(doc.scope, 20)) return "The scope is a list of at most 20 path patterns or tags."
  if (!texts(doc.evidence, 50)) return "The evidence is a list of at most 50 references."
  if (doc.supersedes !== null && typeof doc.supersedes !== "string") return "Name the record this replaces by its id, or null."
  return null
}

function parseRecord(path: string, content: Uint8Array, guard: Guard): MemoryEntry {
  let raw: string
  const folder = KINDS.find(kind => path.startsWith(`${kind}s/`)) ?? "note"
  const broken = (problem: string, meta: Record<string, unknown>, text: string, id?: string): MemoryEntry => ({
    id: id && /^[\w-]{1,80}$/.test(id) ? id : fileId(path),
    kind: folder,
    title: typeof meta.title === "string" && meta.title.trim() ? oneLine(meta.title, 200) : path,
    status: "draft",
    scope: [],
    by: ON_DISK,
    via: "person",
    at: 0,
    evidence: [],
    supersedes: null,
    reviewBy: null,
    path,
    body: text,
    problem,
    dispute: null,
    adopted: null,
    retired: null,
  })
  if (content.length > MAX_FILE_BYTES) return broken(`It is larger than ${MAX_FILE_BYTES / 1024} KB, so it is not searched.`, {}, "")
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(content)
  } catch {
    return broken("It is not readable as text.", {}, "")
  }
  const named = /^id:\s*["']?([\w-]+)/m.exec(raw)?.[1]
  const refused = guard(raw)
  // The file stays where it is; only its text is kept away from readers. A person may write a longer text than an agent.
  if (refused?.reason === "secret") return broken(refused.detail, {}, "", named)
  const parsed = parseFrontmatter(raw)
  if (!parsed.ok) return broken(parsed.problem, {}, raw, named)
  const { meta, body } = parsed
  const list = (value: unknown): string[] | null => (value === undefined || value === null ? [] : Array.isArray(value) && value.every(item => typeof item === "string") ? (value as string[]) : null)
  const time = (value: unknown): Millis | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : null)
  const scope = list(meta.scope)
  const evidence = list(meta.evidence)
  const at = time(meta.at)
  const fault =
    typeof meta.id !== "string" || !/^[\w-]{1,80}$/.test(meta.id) ? "It has no id."
    : typeof meta.title !== "string" || !meta.title.trim() ? "It has no title."
    : !KINDS.includes(meta.kind as MemoryKind) ? `Its kind has to be one of ${KINDS.join(", ")}.`
    : !STATUSES.includes(meta.status as MemoryStatus) ? `Its status has to be one of ${STATUSES.join(", ")}.`
    : !isActor(meta.by) ? "It does not say who wrote it."
    : at === null ? "It has no readable date."
    : meta.reviewBy != null && time(meta.reviewBy) === null ? "Its review date cannot be read."
    : !scope || !evidence ? "Its scope and evidence have to be lists of text."
    : null
  if (fault) return broken(fault, meta, body, named)
  return {
    id: meta.id as string,
    kind: meta.kind as MemoryKind,
    title: oneLine(meta.title as string, 200),
    status: meta.status as MemoryStatus,
    scope: scope!,
    by: meta.by as Principal,
    via: viaOf(meta.by as Principal),
    at: at!,
    evidence: evidence!,
    supersedes: typeof meta.supersedes === "string" ? meta.supersedes : null,
    reviewBy: time(meta.reviewBy),
    path,
    body,
    problem: null,
    dispute: isActor(meta.disputedBy) ? { by: meta.disputedBy, why: String(meta.disputedWhy ?? "") } : null,
    adopted: isActor(meta.adoptedBy) && time(meta.adoptedAt) !== null ? { by: meta.adoptedBy, at: time(meta.adoptedAt)! } : null,
    retired: isActor(meta.retiredBy) ? { by: meta.retiredBy, why: String(meta.retiredWhy ?? "") } : null,
  }
}
