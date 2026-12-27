// Reads a unified diff into files and numbered lines. Text in, data out: a diff comes
// from an engine, so nothing in it is run, followed as a path, or turned into markup.

export type DiffLineKind = "hunk" | "add" | "del" | "ctx" | "note"

export type DiffLine = {
  kind: DiffLineKind
  /** The line number on the old side, or null where the old side has no such line. */
  old: number | null
  new: number | null
  text: string
}

export type DiffFile = {
  path: string
  /** The earlier path when the file was renamed. */
  from: string | null
  state: "added" | "deleted" | "renamed" | "changed"
  binary: boolean
  added: number
  removed: number
  /** Hunk headers and their lines, in order, as one flat list. */
  lines: DiffLine[]
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/
const NOWHERE = "/dev/null"

/** Where a hunk begins and how long it is on both sides, and what git found around it: "export function refund() {". */
export type Hunk = { old: number; oldCount: number; new: number; newCount: number; says: string }
export function hunkOf(text: string): Hunk | null {
  const match = HUNK.exec(text)
  if (!match) return null
  const count = (part: string | undefined) => (part === undefined ? 1 : Number(part))
  return { old: Number(match[1]), oldCount: count(match[2]), new: Number(match[3]), newCount: count(match[4]), says: match[5]!.trim() }
}

/** git writes a path with other than plain letters in quotes, each byte as three digits: "src/\303\251t\303\251.ts". */
function unquoted(path: string): string {
  const bytes: number[] = []
  const known: Record<string, string> = { t: "\t", n: "\n", r: "\r", '"': '"', "\\": "\\" }
  for (const [, digits, sign, plain] of path.matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/gs)) {
    if (digits) bytes.push(Number.parseInt(digits, 8))
    else bytes.push(...new TextEncoder().encode(plain ?? known[sign!] ?? sign!))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** "a/src/x.ts" or "b/src/x.ts\t2026-01-01" → "src/x.ts". */
function cleanPath(raw: string): string {
  let path = raw.split("\t")[0]!.trim()
  if (path.startsWith('"') && path.endsWith('"')) path = unquoted(path.slice(1, -1))
  if (path === NOWHERE) return NOWHERE
  return /^[ab]\//.test(path) ? path.slice(2) : path
}

type Open = DiffFile & { oldPath: string; newPath: string; isNew: boolean; isGone: boolean }

function finish(file: Open): DiffFile {
  const { oldPath, newPath, isNew, isGone, ...rest } = file
  const added = isNew || oldPath === NOWHERE
  const deleted = isGone || newPath === NOWHERE
  const path = (deleted ? oldPath : newPath) || oldPath || rest.path
  const from = rest.from && rest.from !== path ? rest.from : null
  return { ...rest, path: path === NOWHERE ? rest.path : path, from, state: added ? "added" : deleted ? "deleted" : from ? "renamed" : "changed" }
}

export function parseDiff(text: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: Open | null = null
  // Lines still owed by the hunk that is open, per side. While either is above zero a
  // line is content, even when it looks like a header ("--- " can be a removed line).
  let oldLeft = 0
  let newLeft = 0
  let oldNo = 0
  let newNo = 0

  /** Closes the file that is open and hands back a new one. */
  const next = (path = ""): Open => {
    if (file) files.push(finish(file))
    return { path, from: null, state: "changed", binary: false, added: 0, removed: 0, lines: [], oldPath: "", newPath: "", isNew: false, isGone: false }
  }

  const rows = text.split("\n")
  if (rows[rows.length - 1] === "") rows.pop()

  for (const raw of rows) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw

    if (file && (oldLeft > 0 || newLeft > 0)) {
      const sign = line[0]
      if (sign === "+") {
        file.lines.push({ kind: "add", old: null, new: newNo++, text: line.slice(1) })
        file.added++
        newLeft--
      } else if (sign === "-") {
        file.lines.push({ kind: "del", old: oldNo++, new: null, text: line.slice(1) })
        file.removed++
        oldLeft--
      } else if (sign === "\\") {
        file.lines.push({ kind: "note", old: null, new: null, text: line.slice(1).trim() })
      } else {
        // A context line. Some tools drop the single space of an empty one.
        file.lines.push({ kind: "ctx", old: oldNo++, new: newNo++, text: line.slice(1) })
        oldLeft--
        newLeft--
      }
      continue
    }

    if (line.startsWith("diff --git ")) {
      const at = line.lastIndexOf(" b/")
      file = next(at === -1 ? "" : cleanPath(line.slice(at + 1)))
    } else if (line.startsWith("--- ")) {
      // A diff without a "diff --git" line starts each file here.
      if (!file || file.lines.length || file.oldPath) file = next()
      file.oldPath = cleanPath(line.slice(4))
    } else if (line.startsWith("+++ ")) {
      file ??= next()
      file.newPath = cleanPath(line.slice(4))
    } else if (line.startsWith("@@")) {
      const match = HUNK.exec(line)
      if (!match) continue
      file ??= next()
      oldNo = Number(match[1])
      newNo = Number(match[3])
      oldLeft = match[2] === undefined ? 1 : Number(match[2])
      newLeft = match[4] === undefined ? 1 : Number(match[4])
      file.lines.push({ kind: "hunk", old: null, new: null, text: line })
    } else if (file) {
      if (line.startsWith("new file mode")) file.isNew = true
      else if (line.startsWith("deleted file mode")) file.isGone = true
      else if (line.startsWith("rename from ")) file.from = line.slice(12)
      else if (line.startsWith("rename to ")) file.newPath = line.slice(10)
      else if (line.startsWith("Binary files ") || line === "GIT binary patch") file.binary = true
      else if (line.startsWith("\\") && file.lines.length) file.lines.push({ kind: "note", old: null, new: null, text: line.slice(1).trim() })
    }
  }
  if (file) files.push(finish(file))
  return files
}
