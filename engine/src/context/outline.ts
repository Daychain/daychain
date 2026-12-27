// Finds the names a file declares, and the headings of a document, with small
// patterns per language. It is a map for finding the right place, not a parser:
// a declaration it misses is still found by text search.

export type Entry = {
  /** `Class.method` for a member; the anchor for a heading. */
  name: string
  kind: "symbol" | "heading"
  /** First and last line, counted from 1. A heading ends where the next one of its level starts. */
  from: number
  to: number
  depth: number
  /** The declaration as written, or the heading's text. */
  text: string
}

type Language = "script" | "python" | "rust" | "go" | "markdown"

const LANGUAGES: Record<string, Language> = {
  ts: "script", tsx: "script", mts: "script", cts: "script", js: "script", jsx: "script", mjs: "script", cjs: "script",
  py: "python", pyi: "python", rs: "rust", go: "go", md: "markdown", mdx: "markdown", markdown: "markdown",
}
const DOCUMENTS = new Set(["md", "mdx", "markdown", "txt", "rst", "adoc"])

const extension = (path: string) => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ""
export const isDocument = (path: string) => DOCUMENTS.has(extension(path))
export const language = (path: string): Language | null => LANGUAGES[extension(path)] ?? null

/** Name and whether members inside it belong to it. Null when the line declares nothing. */
type Declared = { name: string; holds: boolean } | null

const SCRIPT_TOP = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+(?=enum\b))?(function\*?|class|interface|type|enum|namespace|const|let|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)(.*)$/u
const SCRIPT_MEMBER = /^(?:(?:public|private|protected|static|override|abstract|async|get|set)\s+)*\*?(#?[\p{L}_$][\p{L}\p{N}_$]*)\s*(?:<[^>]*>)?\(.*[{,(]\s*$/u
const NOT_A_MEMBER = new Set(["if", "for", "while", "switch", "catch", "return", "function", "with", "await", "super"])
const PYTHON = /^(?:async\s+)?(def|class)\s+([\p{L}_][\p{L}\p{N}_]*)/u
const PYTHON_CONSTANT = /^([A-Z][A-Z0-9_]+)\s*(?::[^=]+)?=/
const RUST = /^(?:pub(?:\([^)]*\))?\s+)?(?:default\s+)?(?:(?:async|unsafe|const|extern(?:\s+"[^"]*")?)\s+)*(fn|struct|enum|trait|type|mod|union|const|static|macro_rules!)\s+(?:mut\s+)?([\p{L}_][\p{L}\p{N}_]*)/u
const RUST_IMPL = /^(?:unsafe\s+)?impl\b(?:\s*<.*?>)?\s+(?:.*\s+for\s+)?&?(?:[\w]+::)*([\p{L}_][\p{L}\p{N}_]*)/u
const GO_FUNC = /^func\s+(?:\(\s*(?:\w+\s+)?\*?(\w+)[^)]*\)\s*)?([\p{L}_][\p{L}\p{N}_]*)/u
const GO_OTHER = /^(?:type|var|const)\s+([\p{L}_][\p{L}\p{N}_]*)/u

function declared(kind: Language, line: string, indent: number, inside: string | null): Declared {
  if (kind === "script") {
    if (indent === 0) {
      const top = SCRIPT_TOP.exec(line)
      if (!top) return null
      const word = top[1]!
      // A plain module variable says little; an exported one or a function does.
      if (/^(const|let|var)$/.test(word) && !line.startsWith("export") && !/=>|=\s*(async\s*)?(function\b|\()/.test(top[3]!)) return null
      return { name: top[2]!, holds: word === "class" }
    }
    const member = inside === null ? null : SCRIPT_MEMBER.exec(line)
    return member && !NOT_A_MEMBER.has(member[1]!) ? { name: member[1]!, holds: false } : null
  }
  if (kind === "python") {
    const found = PYTHON.exec(line)
    if (found) return { name: found[2]!, holds: found[1] === "class" }
    const constant = indent === 0 ? PYTHON_CONSTANT.exec(line) : null
    return constant ? { name: constant[1]!, holds: false } : null
  }
  if (kind === "rust") {
    const block = RUST_IMPL.exec(line)
    if (block) return { name: block[1]!, holds: true }
    const found = RUST.exec(line)
    return found ? { name: found[2]!, holds: found[1] === "trait" || found[1] === "mod" } : null
  }
  if (kind === "go" && indent === 0) {
    const method = GO_FUNC.exec(line)
    if (method) return { name: method[1] ? `${method[1]}.${method[2]}` : method[2]!, holds: false }
    const other = GO_OTHER.exec(line)
    return other ? { name: other[1]!, holds: false } : null
  }
  return null
}

const indentation = (line: string) => line.length - line.trimStart().length
/** Lines above a declaration that describe it rather than end the one before. */
const describes = (line: string) => /^\s*(\/\/|\/\*|\*|#|@|$)/.test(line)

export function outline(path: string, text: string): Entry[] {
  const kind = language(path)
  if (!kind) return []
  // Nobody declares anything readable on a line this long, and matching patterns on it is slow.
  const lines = text.split("\n").map(line => (line.length > 1000 ? "" : line))
  return kind === "markdown" ? headings(lines) : symbols(kind, lines)
}

function symbols(kind: Exclude<Language, "markdown">, lines: string[]): Entry[] {
  const found: (Entry & { indent: number; holds: boolean })[] = []
  // The declarations the current line sits in, outermost first.
  const open: { name: string; indent: number; holds: boolean; body: number | null }[] = []
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (!line || describes(raw)) return
    const indent = indentation(raw)
    // A closing bracket belongs to what it closes.
    while (open.length && indent <= open.at(-1)!.indent && !/^[}\])]/.test(line)) open.pop()
    const parent = open.at(-1)
    if (parent && parent.body === null) parent.body = indent
    const inside = parent?.holds && indent === parent.body ? parent.name : null
    // Something declared inside a function is a detail of that function.
    if (parent && inside === null) return
    const hit = declared(kind, line, indent, inside)
    if (!hit) return
    const name = inside === null ? hit.name : `${inside}.${hit.name}`
    found.push({ name, kind: "symbol", from: i + 1, to: i + 1, depth: open.length, text: line.replace(/\s*\{$/, "").slice(0, 160), indent, holds: hit.holds })
    open.push({ name, indent, holds: hit.holds, body: null })
  })
  return found.map(({ indent, holds: _, ...entry }, i) => {
    const next = found.slice(i + 1).find(other => other.indent <= indent)
    let to = next ? next.from - 1 : lines.length
    if (kind !== "python") {
      for (let at = entry.from; at < to; at++) {
        const line = lines[at]!
        // `}: Props) {` closes the parameters, not the function.
        if (indentation(line) === indent && line[indent] === "}" && !line.trimEnd().endsWith("{")) to = at + 1
      }
    }
    while (to > entry.from && describes(lines[to - 1]!)) to--
    return { ...entry, to }
  })
}

function headings(lines: string[]): Entry[] {
  const found: Entry[] = []
  const used = new Map<string, number>()
  let fenced: string | null = null
  lines.forEach((line, i) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark) {
      if (fenced === null) fenced = mark
      else if (mark[0] === fenced[0] && mark.length >= fenced.length) fenced = null
      return
    }
    const hit = fenced === null ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null
    if (!hit) return
    const slug = hit[2]!.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-") || "section"
    const times = used.get(slug) ?? 0
    used.set(slug, times + 1)
    found.push({ name: times ? `${slug}-${times}` : slug, kind: "heading", from: i + 1, to: lines.length, depth: hit[1]!.length, text: hit[2]! })
  })
  found.forEach((entry, i) => {
    const next = found.slice(i + 1).find(other => other.depth <= entry.depth)
    if (next) entry.to = next.from - 1
  })
  return found
}
