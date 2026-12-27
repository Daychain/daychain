// A searchable index of a repository at a given revision. Everything is keyed by
// git's own content hash, so a second revision only reads the files that changed
// and all worktrees share one index. It reads committed content through git and
// never opens a path that came from the repository or from a model.

import type { Database } from "bun:sqlite"
import type { Hit, RefKind } from "../contract"
import { git, type Git } from "../git/plain"
import { matches } from "../core/globs"
import { isDocument, outline, type Entry } from "./outline"
import { bytes, head, matchAny, oneLine, parts, terms } from "../text"

export type IndexedFile = { path: string; kind: "file" | "doc"; bytes: number; lines: number; /** False for binary, generated and very large files. */ readable: boolean }

export type IndexReport = { revision: string; files: number; /** Files whose content was not known from an earlier revision. */ read: number }

/** `more` is the ref of the lines that did not fit, or null. `cut` says the last line shown is not whole, because it alone is too long. */
export type Loaded = { ok: true; text: string; from: number; to: number; lines: number; more: string | null; cut: boolean } | { ok: false; reason: string }

export type SearchOptions = { kinds?: RefKind[]; limit?: number; /** Only paths that match one of these globs. */ within?: string[] }

export interface ContextIndex {
  /** Makes one revision searchable. Returns its full hash, which every other call takes. */
  build(repo: string, revision: string): Promise<IndexReport>
  files(revision: string): IndexedFile[]
  text(revision: string, path: string): string | null
  outline(revision: string, path: string): Entry[]
  search(revision: string, query: string, options?: SearchOptions): Hit[]
  /** Opens a `file:`, `doc:` or `symbol:` ref, at most `maxBytes` at a time. */
  load(revision: string, ref: string, maxBytes?: number): Loaded
  /** Forgets every revision that is not listed, and content no listed revision has. */
  prune(keep: string[]): void
}

// Raise this when the tables or the outline patterns change: the index is a cache and is rebuilt.
const VERSION = 1
const MAX_FILE_BYTES = 512 * 1024
const READ_AT_ONCE = 8 * 1024 * 1024
const GENERATED = /(^|\/)(package-lock\.json|[^/]+\.lock|bun\.lockb|pnpm-lock\.yaml|go\.sum|[^/]+\.min\.(js|css)|[^/]+\.map)$/

type TreeRow = { path: string; sha: string }
type FileRow = { path: string; blob: number; bytes: number; lines: number; readable: number }

export function createIndex(db: Database): ContextIndex {
  prepare(db)
  // Content of a revision that is still being read has no tree yet and must not be pruned.
  let building = 0

  const revisionId = (revision: string): number => {
    const row = db.query<{ id: number }, [string]>("SELECT id FROM ctx_revision WHERE sha = ?").get(revision)
    if (!row) throw new Error(`Revision ${oneLine(revision, 64)} has not been indexed yet.`)
    return row.id
  }

  const files = (revision: string): IndexedFile[] =>
    db
      .query<FileRow, [number]>("SELECT t.path, t.blob, b.bytes, b.lines, b.readable FROM ctx_tree t JOIN ctx_blob b ON b.id = t.blob WHERE t.revision = ? ORDER BY t.path")
      .all(revisionId(revision))
      .map(row => ({ path: row.path, kind: isDocument(row.path) ? "doc" : "file", bytes: row.bytes, lines: row.lines, readable: row.readable === 1 }))

  const blob = (revision: string, path: string) =>
    db
      .query<{ id: number; text: string | null }, [number, string]>("SELECT b.id, b.text FROM ctx_tree t JOIN ctx_blob b ON b.id = t.blob WHERE t.revision = ? AND t.path = ?")
      .get(revisionId(revision), path)

  const text = (revision: string, path: string) => blob(revision, path)?.text ?? null

  const entries = (id: number): Entry[] =>
    db.query<Entry, [number]>("SELECT name, kind, first AS \"from\", last AS \"to\", depth, text FROM ctx_entry WHERE blob = ? ORDER BY first").all(id)

  async function read(run: Git, sha: string): Promise<IndexReport> {
    const tree = parseTree(await run(["ls-tree", "-r", "-z", "-l", "--full-tree", sha]))
    const known = db.query<{ id: number }, [string]>("SELECT id FROM ctx_blob WHERE key = ?")
    // The outline depends on the kind of file, so the same content under another extension is another entry.
    const missing = new Map<string, TreeRow & { size: number }>()
    for (const row of tree) if (!known.get(key(row))) missing.set(key(row), row)
    let batch: (TreeRow & { size: number })[] = []
    let size = 0
    const flush = async () => {
      if (batch.length) await readBlobs(run, batch, (row, content) => store(db, row, content))
      batch = []
      size = 0
    }
    for (const row of missing.values()) {
      if (row.size > MAX_FILE_BYTES || GENERATED.test(row.path)) {
        store(db, row, null)
        continue
      }
      batch.push(row)
      size += row.size
      if (size > READ_AT_ONCE) await flush()
    }
    await flush()
    db.transaction(() => {
      const added = db.query("INSERT OR IGNORE INTO ctx_revision (sha) VALUES (?)").run(sha)
      if (!added.changes) return
      const id = revisionId(sha)
      const insert = db.query("INSERT INTO ctx_tree (revision, path, blob) VALUES (?, ?, (SELECT id FROM ctx_blob WHERE key = ?))")
      for (const row of tree) insert.run(id, row.path, key(row))
    })()
    return { revision: sha, files: tree.length, read: missing.size }
  }

  return {
    files,
    text,
    outline(revision, path) {
      const row = blob(revision, path)
      return row ? entries(row.id) : []
    },

    async build(repo, revision) {
      const run = git(repo)
      const sha = new TextDecoder().decode(await run(["rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`])).trim()
      if (db.query("SELECT 1 FROM ctx_revision WHERE sha = ?").get(sha)) return { revision: sha, files: files(sha).length, read: 0 }
      building++
      try {
        return await read(run, sha)
      } finally {
        building--
      }
    },

    search(revision, query, options = {}) {
      const id = revisionId(revision)
      const words = terms(query)
      if (!words.length) return []
      const kinds = new Set(options.kinds ?? ["file", "symbol", "doc"])
      const limit = Math.max(1, Math.min(options.limit ?? 10, 50))
      const visible = (path: string) => (kinds.has("doc") && isDocument(path)) || ((kinds.has("file") || kinds.has("symbol")) && !isDocument(path))
      const all = db
        .query<FileRow, [number]>("SELECT t.path, t.blob, b.bytes, b.lines, b.readable FROM ctx_tree t JOIN ctx_blob b ON b.id = t.blob WHERE t.revision = ?")
        .all(id)
        .filter(file => visible(file.path) && (!options.within || matches(file.path, options.within)))
      const byBlob = Map.groupBy(all, file => file.blob)
      const byPath = new Map(all.map(file => [file.path, pathScore(file.path, words, query)]))

      type Part = { blob: number; name: string; first: number; last: number; score: number }
      const matched = db
        .query<Part, [string, number]>(
          `SELECT c.blob, c.name, c.first, c.last, -bm25(ctx_fts, 6.0, 1.0) AS score FROM ctx_fts JOIN ctx_part c ON c.id = ctx_fts.rowid
           WHERE ctx_fts MATCH ? AND c.blob IN (SELECT blob FROM ctx_tree WHERE revision = ?) ORDER BY score DESC`,
        )
        .all(matchAny(words), id)
        .filter(part => byBlob.has(part.blob))
        .slice(0, 300)

      const bodies = new Map<number, string>()
      const body = (file: FileRow) => bodies.get(file.blob) ?? (bodies.set(file.blob, text(revision, file.path) ?? ""), bodies.get(file.blob)!)
      const hits: (Hit & { score: number })[] = []
      const seen = new Set<string>()
      for (const part of matched) {
        for (const file of byBlob.get(part.blob) ?? []) {
          const doc = isDocument(file.path)
          const score = part.score + byPath.get(file.path)!
          seen.add(file.path)
          const shown = lines(body(file), part.first, part.last)
          if (doc || kinds.has("file")) {
            hits.push({
              ref: doc ? `doc:${file.path}${part.name && `#${part.name}`}` : `file:${file.path}`,
              kind: doc ? "doc" : "file",
              hint: best(shown, part.first, words),
              bytes: doc ? bytes(shown) : file.bytes,
              score,
            })
          }
          if (!doc && kinds.has("symbol")) {
            for (const entry of entries(file.blob)) {
              const strength = nameScore(entry.name, words)
              if (strength) hits.push({ ref: `symbol:${file.path}#${entry.name}`, kind: "symbol", hint: oneLine(`L${entry.from}: ${entry.text}`, 180), bytes: bytes(lines(body(file), entry.from, entry.to)), score: score + strength })
            }
          }
        }
      }
      // A file can be the answer by its name alone, also when its content is not readable text.
      for (const file of all) {
        const score = byPath.get(file.path)!
        const doc = isDocument(file.path)
        if (score > 0 && !seen.has(file.path) && (doc || kinds.has("file"))) {
          hits.push({ ref: `${doc ? "doc" : "file"}:${file.path}`, kind: doc ? "doc" : "file", hint: `${file.lines} lines, found by its name`, bytes: file.bytes, score })
        }
      }
      const refs = new Set<string>()
      return hits
        .sort((a, b) => b.score - a.score || (a.ref < b.ref ? -1 : 1))
        .filter(hit => !refs.has(hit.ref) && refs.add(hit.ref))
        .slice(0, limit)
        .map(({ score: _, ...hit }) => hit)
    },

    load(revision, ref, maxBytes = 8 * 1024) {
      const kind = ref.slice(0, ref.indexOf(":"))
      const target = ref.slice(kind.length + 1)
      if (!["file", "doc", "symbol"].includes(kind)) return { ok: false, reason: `"${oneLine(ref, 80)}" is not something in the repository.` }
      let path = target
      let anchor = ""
      let row = blob(revision, path)
      if (!row && target.includes("#")) {
        path = target.slice(0, target.lastIndexOf("#"))
        anchor = target.slice(path.length + 1)
        row = blob(revision, path)
      }
      if (!row) return { ok: false, reason: `There is no ${oneLine(path, 160)} at revision ${revision.slice(0, 12)}.` }
      if (row.text === null) return { ok: false, reason: `${path} is binary, generated or larger than ${MAX_FILE_BYTES / 1024} KB, so I cannot show it as text.` }
      const total = countLines(row.text)
      const asked = range(anchor, total) ?? entries(row.id).find(entry => entry.name === anchor)
      if (anchor && !asked) return { ok: false, reason: `${path} has nothing called "${oneLine(anchor, 80)}".` }
      return page(row.text, `${kind === "doc" ? "doc" : "file"}:${path}`, asked ?? null, maxBytes)
    },

    prune(keep) {
      db.transaction(() => {
        const wanted = new Set(keep)
        for (const { id, sha } of db.query<{ id: number; sha: string }, []>("SELECT id, sha FROM ctx_revision").all()) {
          if (wanted.has(sha)) continue
          db.query("DELETE FROM ctx_tree WHERE revision = ?").run(id)
          db.query("DELETE FROM ctx_revision WHERE id = ?").run(id)
        }
        if (building) return
        db.run("DELETE FROM ctx_fts WHERE rowid IN (SELECT id FROM ctx_part WHERE blob NOT IN (SELECT blob FROM ctx_tree))")
        for (const table of ["ctx_part", "ctx_entry"]) db.run(`DELETE FROM ${table} WHERE blob NOT IN (SELECT blob FROM ctx_tree)`)
        db.run("DELETE FROM ctx_blob WHERE id NOT IN (SELECT blob FROM ctx_tree)")
      })()
    },
  }
}

/** One readable piece of a text, and the ref of the piece after it. */
export function page(text: string, ref: string, asked: { from: number; to: number } | null, maxBytes: number): Extract<Loaded, { ok: true }> {
  const total = countLines(text)
  const from = asked?.from ?? 1
  const last = asked?.to ?? total
  const wanted = lines(text, from, last)
  if (bytes(wanted) <= maxBytes) return { ok: true, text: wanted, from, to: last, lines: total, more: null, cut: false }
  // Cut at a line end where possible. One line longer than the limit is cut inside, or it would never end.
  const cut = head(wanted, maxBytes)
  const whole = cut.lastIndexOf("\n")
  const shown = whole > 0 ? cut.slice(0, whole + 1) : cut
  const to = from + Math.max(0, countLines(shown) - 1)
  return { ok: true, text: shown, from, to, lines: total, more: to < last ? `${ref}#L${to + 1}-L${last}` : null, cut: whole <= 0 }
}

function prepare(db: Database) {
  db.run("CREATE TABLE IF NOT EXISTS ctx_meta (version INTEGER NOT NULL)")
  if (db.query<{ version: number }, []>("SELECT version FROM ctx_meta").get()?.version === VERSION) return
  db.transaction(() => {
    for (const table of ["ctx_meta", "ctx_revision", "ctx_blob", "ctx_tree", "ctx_entry", "ctx_part", "ctx_fts"]) db.run(`DROP TABLE IF EXISTS ${table}`)
    db.run("CREATE TABLE ctx_meta (version INTEGER NOT NULL)")
    db.run(`INSERT INTO ctx_meta VALUES (${VERSION})`)
    db.run("CREATE TABLE ctx_revision (id INTEGER PRIMARY KEY, sha TEXT NOT NULL UNIQUE)")
    db.run("CREATE TABLE ctx_blob (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, bytes INTEGER NOT NULL, lines INTEGER NOT NULL, readable INTEGER NOT NULL, text TEXT)")
    db.run("CREATE TABLE ctx_tree (revision INTEGER NOT NULL, path TEXT NOT NULL, blob INTEGER NOT NULL, PRIMARY KEY (revision, path)) WITHOUT ROWID")
    db.run("CREATE INDEX ctx_tree_blob ON ctx_tree (blob)")
    db.run("CREATE TABLE ctx_entry (blob INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, depth INTEGER NOT NULL, text TEXT NOT NULL)")
    db.run("CREATE INDEX ctx_entry_blob ON ctx_entry (blob)")
    // What one search result stands for: a whole source file, or one section of a document.
    db.run("CREATE TABLE ctx_part (id INTEGER PRIMARY KEY, blob INTEGER NOT NULL, name TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL)")
    db.run("CREATE INDEX ctx_part_blob ON ctx_part (blob)")
    db.run("CREATE VIRTUAL TABLE ctx_fts USING fts5 (names, body, content='', contentless_delete=1, tokenize='porter unicode61')")
  })()
}

const key = (row: TreeRow) => `${row.sha}${/\.[^./]+$/.exec(row.path)?.[0]?.toLowerCase() ?? ""}`

function parseTree(raw: Uint8Array): (TreeRow & { size: number })[] {
  const rows = []
  for (const line of new TextDecoder().decode(raw).split("\0")) {
    const row = /^(\d+) (\w+) ([0-9a-f]+)\s+(\d+|-)\t([\s\S]+)$/.exec(line)
    // Links and submodules have no content of their own here.
    if (row && row[2] === "blob" && row[1] !== "120000") rows.push({ sha: row[3]!, size: Number(row[4]), path: row[5]! })
  }
  return rows
}

async function readBlobs(run: Git, rows: TreeRow[], each: (row: TreeRow, content: Uint8Array) => void) {
  const raw = await run(["cat-file", "--batch"], rows.map(row => row.sha + "\n").join(""))
  let at = 0
  for (const row of rows) {
    const end = raw.indexOf(10, at)
    const [sha, type, size] = new TextDecoder().decode(raw.subarray(at, end)).split(" ")
    if (sha !== row.sha || type !== "blob") throw new Error(`git did not return the content of ${oneLine(row.path, 160)}.`)
    each(row, raw.subarray(end + 1, end + 1 + Number(size)))
    at = end + 2 + Number(size)
  }
}

function store(db: Database, row: TreeRow & { size?: number }, content: Uint8Array | null) {
  const text = content && decode(content)
  const list = text === null ? [] : outline(row.path, text)
  db.transaction(() => {
    const added = db
      .query("INSERT OR IGNORE INTO ctx_blob (key, bytes, lines, readable, text) VALUES (?, ?, ?, ?, ?)")
      .run(key(row), content?.length ?? row.size ?? 0, text === null ? 0 : countLines(text), text === null ? 0 : 1, text)
    if (!added.changes || text === null) return
    const blob = Number(added.lastInsertRowid)
    const entry = db.query("INSERT INTO ctx_entry (blob, name, kind, first, last, depth, text) VALUES (?, ?, ?, ?, ?, ?, ?)")
    for (const item of list) entry.run(blob, item.name, item.kind, item.from, item.to, item.depth, item.text)
    const part = (name: string, first: number, last: number, names: string) => {
      const id = Number(db.query("INSERT INTO ctx_part (blob, name, first, last) VALUES (?, ?, ?, ?)").run(blob, name, first, last).lastInsertRowid)
      db.query("INSERT INTO ctx_fts (rowid, names, body) VALUES (?, ?, ?)").run(id, names, lines(text, first, last))
    }
    const total = countLines(text)
    if (!isDocument(row.path)) return part("", 1, total, list.map(item => `${item.name} ${parts(item.name).join(" ")}`).join(" "))
    // Each section holds its own text up to the next heading, so nothing is found twice.
    if (!list.length || list[0]!.from > 1) part("", 1, list.length ? list[0]!.from - 1 : total, "")
    list.forEach((item, i) => part(item.name, item.from, (list[i + 1]?.from ?? total + 1) - 1, item.text))
  })()
}

function decode(content: Uint8Array): string | null {
  if (content.subarray(0, 8000).includes(0)) return null
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content)
  } catch {
    return null
  }
}

/** A final line break ends the last line; it does not start another. */
const countLines = (text: string) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0))

const lines = (text: string, from: number, to: number) => {
  const all = text.split("\n")
  const part = all.slice(from - 1, to).join("\n")
  return to < all.length ? part + "\n" : part
}

/** Lines named by an anchor such as `L10-L40`, or null when it is not one. */
export function range(anchor: string, total: number): { from: number; to: number } | null {
  const hit = /^L(\d+)(?:-L?(\d+))?$/.exec(anchor)
  if (!hit) return null
  const from = Number(hit[1])
  const to = Math.min(total, hit[2] ? Number(hit[2]) : from)
  return from >= 1 && from <= to ? { from, to } : null
}

function pathScore(path: string, words: string[], query: string): number {
  const own = new Set(parts(path))
  const shared = words.filter(word => own.has(word)).length
  const named = query.includes(path) || query.split(/[\s,"'`()]+/).includes(path.slice(path.lastIndexOf("/") + 1))
  return (shared / words.length) * 8 + (named ? 40 : 0)
}

/** How well a declared name answers the words: the exact name, a name made only of them, or one that shares two. */
function nameScore(name: string, words: string[]): number {
  const short = name.slice(name.lastIndexOf(".") + 1)
  if (words.includes(short.toLowerCase()) && (words.length === 1 || parts(short).length > 1)) return 12
  const own = parts(name)
  const shared = own.filter(part => words.includes(part)).length
  return shared < 2 ? 0 : shared === own.length ? 4 + shared : shared
}

function best(text: string, first: number, words: string[]): string {
  let at = 0
  let most = -1
  // "budgets" should also point at a line that says "budget".
  const stems = words.map(word => (word.length > 4 ? word.replace(/(ies|ing|ed|es|s)$/, "") : word))
  const all = text.split("\n", 4000)
  all.forEach((line, i) => {
    const low = line.toLowerCase()
    const found = stems.filter(stem => low.includes(stem)).length
    if (found > most) [at, most] = [i, found]
  })
  return oneLine(`L${first + at}: ${all[at] ?? ""}`, 180)
}
