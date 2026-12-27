// Reads YAML so that every value has one line where it is written. Bun.YAML gives
// the values, but keeps the last of two equal names without a word and says
// nothing about lines. So the text is read a second time here for its structure
// alone. When the two readings differ, the file is refused: a file that two
// readers understand differently is not one a person can approve.

/** Where something is written. Lines count from 1. */
export type Place = { kind: "map" | "list" | "leaf"; line: number; end: number; parts: Map<string, Place> }
type Yaml = { value: unknown; place: Place }

export class YamlFault extends Error {
  constructor(readonly line: number | null, message: string) { super(message) }
}

const DEEPEST = 60

export function readYaml(text: string): Yaml {
  const place = structure(text)
  let value: unknown
  try { value = Bun.YAML.parse(text) } catch (error) { throw new YamlFault(null, `is not valid YAML: ${(error as Error).message.replace(/^YAML Parse error: /, "")}`) }
  const odd = difference(place, value)
  if (odd !== null) throw new YamlFault(odd, "is written in a way that can be read as two different things. Put the text in quotes, or write it more simply")
  return { value: value ?? null, place }
}

/** The line of the deepest part of `path` that exists. */
export function lineAt(place: Place, path: readonly (string | number)[]): number {
  let here = place
  for (const key of path) { const next = here.parts.get(String(key)); if (!next) break; here = next }
  return here.line
}

/** The first line at which the two readings differ, or null. */
function difference(place: Place, value: unknown): number | null {
  if (place.kind === "leaf") return typeof value === "object" && value !== null ? place.line : null
  if (typeof value !== "object" || value === null || Array.isArray(value) !== (place.kind === "list")) return place.line
  if (Object.keys(value).length !== place.parts.size) return place.line
  for (const [key, part] of place.parts) {
    if (!Object.hasOwn(value, key)) return part.line
    const odd = difference(part, (value as Record<string, unknown>)[key])
    if (odd !== null) return odd
  }
  return null
}

function structure(text: string): Place {
  const starts = [0]
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1)
  let at = 0, depth = 0

  const lineOf = (offset: number): number => {
    let low = 0, high = starts.length - 1
    while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle]! <= offset) low = middle; else high = middle - 1 }
    return low + 1
  }
  const fail = (message: string, offset = at): never => { throw new YamlFault(lineOf(offset), message) }
  const column = (): number => at - starts[lineOf(at) - 1]!
  const blank = (offset: number): boolean => offset >= text.length || text[offset] === " " || text[offset] === "\t" || text[offset] === "\n"
  const leaf = (from: number, to = at): Place => ({ kind: "leaf", line: lineOf(from), end: lineOf(Math.max(from, to - 1)), parts: new Map() })
  const spaces = (): void => { while (text[at] === " " || text[at] === "\t") at++ }
  const restOfLine = (): void => { const end = text.indexOf("\n", at); at = end < 0 ? text.length : end }
  /** Goes to the next text. A "#" begins a comment only after a space or at the start of a line. */
  const skip = (): void => {
    for (;;) {
      while (at < text.length && (text[at] === " " || text[at] === "\t" || text[at] === "\n")) at++
      if (text[at] !== "#" || (at > 0 && !blank(at - 1))) return
      restOfLine()
    }
  }
  const marker = (): boolean => column() === 0 && /^(---|\.\.\.)$/.test(text.slice(at, at + 3)) && blank(at + 3)
  const dash = (): boolean => text[at] === "-" && blank(at + 1)
  const within = <T>(read: () => T): T => {
    if (++depth > DEEPEST) fail("has too many levels inside each other")
    const result = read()
    depth--
    return result
  }

  function quoted(): string {
    const from = at, mark = text[at]!
    for (at++; at < text.length; at++) {
      if (mark === '"' && text[at] === "\\") at++
      else if (text[at] === mark) {
        if (mark === "'" && text[at + 1] === "'") at++
        else return text.slice(from, ++at)
      }
    }
    return fail("has a quote that is never closed", from)
  }
  /** Forms that the spec allows and Daychain does not, and signs that need quotes. */
  const plainStart = (): void => {
    const sign = text[at]!
    if (sign === "&" || sign === "*") fail(`begins with "${sign}". Put the text in quotes. If it was meant as a YAML ${sign === "&" ? "anchor" : "reference"}: Daychain does not read those, so that every value has one line where it is written`)
    if ("!%@`".includes(sign)) fail(`begins with "${sign}". Put the text in quotes`)
    if (sign === "?" && blank(at + 1)) fail("uses a form of YAML that Daychain does not read")
  }

  // ── Inside [ ] and { } ─────────────────────────────────────────────────────

  const ends = (offset: number): boolean => blank(offset) || ",[]{}".includes(text[offset]!)
  function flowText(): string {
    plainStart()
    const from = at
    while (at < text.length && !",[]{}\n".includes(text[at]!) && !(text[at] === ":" && ends(at + 1)) && !(text[at] === "#" && blank(at - 1))) at++
    if (at === from) fail("has something here that cannot be read")
    return text.slice(from, at).trim()
  }
  function flow(): Place {
    const from = at, open = text[at]
    if (open === '"' || open === "'") { quoted(); return leaf(from) }
    if (open !== "[" && open !== "{") {
      flowText()
      // Text may go on in the next line.
      for (;;) { const end = at; skip(); if (at >= text.length || ",[]{}:#".includes(text[at]!)) { at = end; break } flowText() }
      return leaf(from)
    }
    return within(() => {
      const parts = new Map<string, Place>(), close = open === "[" ? "]" : "}"
      for (at++; ; ) {
        skip()
        if (at >= text.length) fail(`has a "${open}" that is never closed`, from)
        if (text[at] === close) { at++; break }
        const start = at
        if (open === "[") {
          parts.set(String(parts.size), flow())
          skip()
          if (text[at] === ":") fail("has a name with a value directly inside a list. Put { } around it")
        } else {
          const name = text[at] === '"' || text[at] === "'" ? String(Bun.YAML.parse(quoted())) : flowText()
          known(parts, name, start)
          skip()
          if (text[at] !== ":") parts.set(name, leaf(start))
          else { at++; skip(); parts.set(name, text[at] === "," || text[at] === close ? leaf(start) : { ...flow(), line: lineOf(start) }) }
        }
        skip()
        if (text[at] === ",") at++
        else if (text[at] !== close) fail(at >= text.length ? `has a "${open}" that is never closed` : `needs a comma or "${close}" here`, at >= text.length ? from : at)
      }
      return { kind: open === "[" ? "list" : "map", line: lineOf(from), end: lineOf(at - 1), parts }
    })
  }

  // ── Lines and indentation ──────────────────────────────────────────────────

  const known = (parts: Map<string, Place>, name: string, offset: number): void => {
    if (parts.has(name)) fail(`has "${name}" twice. The first one is on line ${parts.get(name)!.line}`, offset)
    if (name === "__proto__") fail("has a name that cannot be used", offset)
  }
  /** The name that begins here, when this line is "name: ...". */
  function name(): { text: string; after: number } | null {
    const from = at
    try {
      if (text[at] === '"' || text[at] === "'") {
        const raw = quoted()
        spaces()
        return text[at] === ":" && blank(at + 1) ? { text: String(Bun.YAML.parse(raw)), after: at + 1 } : null
      }
      if ("[{".includes(text[at]!)) return null
      for (; at < text.length && text[at] !== "\n"; at++) {
        if (text[at] === "#" && at > from && blank(at - 1)) return null
        if (text[at] === ":" && blank(at + 1)) return { text: text.slice(from, at).trimEnd(), after: at + 1 }
      }
      return null
    } finally { at = from }
  }
  /** What follows "name:" or "-". `outer` is the column of that name or dash. */
  function value(outer: number, list: boolean): Place {
    const from = at
    spaces()
    if (at < text.length && text[at] !== "\n" && text[at] !== "#") return list ? block(outer) : scalar(outer)
    skip()
    if (at < text.length && !marker() && (column() > outer || (!list && column() === outer && dash()))) return block(outer)
    return leaf(from, from)
  }
  function block(outer: number): Place {
    return within(() => {
      const own = column(), from = at, parts = new Map<string, Place>(), list = dash()
      if (!list && name() === null) return scalar(outer)
      let end = from
      for (;;) {
        const start = at
        if (list) { at++; parts.set(String(parts.size), { ...value(own, true), line: lineOf(start) }) }
        else {
          plainStart()
          const found = name() ?? fail('needs a name followed by ": "')
          known(parts, found.text, start)
          at = found.after
          parts.set(found.text, { ...value(own, false), line: lineOf(start) })
        }
        end = starts[[...parts.values()].at(-1)!.end - 1]!
        skip()
        if (at >= text.length || marker() || column() < own) break
        if (column() > own || dash() !== list) { if (column() === own && list) break; fail("is not lined up with the lines around it") }
      }
      return { kind: list ? "list" : "map", line: lineOf(from), end: lineOf(end), parts }
    })
  }
  function scalar(outer: number): Place {
    const from = at, sign = text[at]!
    if (sign === "[" || sign === "{" || sign === '"' || sign === "'") {
      const place = sign === "[" || sign === "{" ? flow() : (quoted(), leaf(from))
      spaces()
      if (at < text.length && text[at] !== "\n" && text[at] !== "#") fail(sign === '"' || sign === "'" ? "has more text after the closing quote" : `has more text after the closing "${sign === "[" ? "]" : "}"}"`)
      return place
    }
    if (sign === "|" || sign === ">") {
      let last = at
      restOfLine()
      while (at < text.length) {
        const start = at + 1, end = text.indexOf("\n", start) < 0 ? text.length : text.indexOf("\n", start), line = text.slice(start, end)
        if (line.trim() && /^ */.exec(line)![0].length <= outer) break
        if (line.trim()) last = start
        at = end
      }
      return { ...leaf(from), end: lineOf(last) }
    }
    plainStart()
    let last = at
    for (;;) {
      for (; at < text.length && text[at] !== "\n"; at++) {
        if (text[at] === "#" && blank(at - 1)) { last = at; restOfLine(); return leaf(from, last) }
        if (text[at] === ":" && blank(at + 1)) fail('has a colon followed by a space inside a text. Put the text in quotes')
      }
      last = at
      skip()
      if (at >= text.length || marker() || column() <= outer) return leaf(from, last)
    }
  }

  if (text.includes("\t") && /^ *\t+ *[^\s#]/m.test(text)) fail("uses a tab to indent. YAML wants spaces", text.search(/^ *\t+ *[^\s#]/m))
  skip()
  if (text[at] === "%" && column() === 0) fail("begins with a YAML directive, which Daychain does not read")
  if (marker()) { at += 3; skip() }
  if (at >= text.length) return leaf(0, 0)
  const root = block(-1)
  skip()
  if (at < text.length) fail(marker() ? "holds more than one document" : "cannot be read from here on")
  return root
}
