// Changes one entry in somebody's settings file and leaves everything else as it is: comments, order, line ends, commas at the end. The file is
// read as text and only the place of the entry is written anew.

import { accessSync, closeSync, constants, existsSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeSync } from "node:fs"
import { dirname, sep } from "node:path"
import type { Json } from "../../../api/operations"
import { code, replace } from "../files"
import { Trouble } from "../trouble"

// ── JSON as settings files have it ───────────────────────────────────────────

type Node = { start: number; end: number; value: Json; entries?: Entry[] }
type Entry = { key: string; start: number; value: Node }
class NotJson extends Error { constructor(readonly at: number, says: string) { super(says) } }

/** Reads JSON with comments and with commas at the end, and remembers where everything stands. */
function read(text: string): Node {
  let at = text.startsWith("\uFEFF") ? 1 : 0
  const wrong = (says: string): never => { throw new NotJson(at, says) }
  const skip = (): void => {
    for (;;) {
      while (/\s/.test(text[at] ?? "")) at++
      if (text.startsWith("//", at)) { while (at < text.length && text[at] !== "\n") at++; continue }
      if (text.startsWith("/*", at)) { const end = text.indexOf("*/", at + 2); if (end < 0) wrong("A comment does not end."); at = end + 2; continue }
      return
    }
  }
  const string = (): string => {
    const start = at++
    while (at < text.length && text[at] !== '"' && text[at] !== "\n") at += text[at] === "\\" ? 2 : 1
    if (text[at] !== '"') wrong("A text does not end.")
    at++
    try { return JSON.parse(text.slice(start, at)) as string } catch { at = start; return wrong("A text is not written correctly.") }
  }
  const value = (deep: number): Node => {
    if (deep > 100) wrong("It is nested too deeply.")
    skip()
    const start = at, sign = text[at]
    if (sign === '"') { const it = string(); return { start, end: at, value: it } }
    if (sign === "{" || sign === "[") {
      const object = sign === "{", close = object ? "}" : "]", entries: Entry[] = [], items: Json[] = [], made: Record<string, Json> = {}
      at++
      for (;;) {
        skip()
        if (text[at] === close) { at++; break }
        if (object) {
          const from = at
          if (text[at] !== '"') wrong("A name in quotes was expected.")
          const key = string()
          skip()
          if (text[at] !== ":") wrong("A colon was expected.")
          at++
          const it = value(deep + 1)
          entries.push({ key, start: from, value: it })
          Object.defineProperty(made, key, { value: it.value, enumerable: true, configurable: true, writable: true })
        } else items.push(value(deep + 1).value)
        skip()
        if (text[at] === ",") at++
        else if (text[at] !== close) wrong(`A comma or ${close} was expected.`)
      }
      return { start, end: at, value: object ? made : items, ...(object ? { entries } : {}) }
    }
    const word = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])/.exec(text.slice(at, at + 400))?.[0]
    if (!word) return wrong("A value was expected.")
    at += word.length
    return { start, end: at, value: JSON.parse(word) as Json }
  }
  const root = value(0)
  skip()
  if (at < text.length) wrong("Something stands after the end.")
  return root
}
const empty = (text: string): boolean => text.replace(/^\uFEFF/, "").trim() === ""
function rootOf(text: string, file: string): Node {
  let root
  try { root = read(text) } catch (error) {
    if (!(error instanceof NotJson)) throw error
    const line = text.slice(0, error.at).split("\n").length
    throw new Trouble(`${file} is not valid: ${error.message} Line ${line}.`, "It was not changed. Correct it, then run the command again.")
  }
  if (!root.entries) throw new Trouble(`${file} does not hold settings: it is not an object.`, "It was not changed. Correct it, then run the command again.")
  return root
}
const last = (node: Node, key: string): Entry | undefined => node.entries?.findLast(entry => entry.key === key)

/** What stands at this place, or undefined. */
export function jsonAt(text: string, path: string[], file: string): Json | undefined {
  if (empty(text)) return undefined
  let node: Node | undefined = rootOf(text, file)
  for (const key of path) node = node && last(node, key)?.value
  return node?.value
}

const lineBefore = (text: string, at: number): string => text.slice(text.lastIndexOf("\n", at - 1) + 1, at)
const spaceOf = (line: string): string => /^[ \t]*/.exec(line)![0]
/** How far one step goes in: as in the file, otherwise two spaces. */
function stepOf(root: Node, text: string): string {
  const [first] = root.entries ?? [], line = first && lineBefore(text, first.start)
  return line && line.trim() === "" && line !== "" ? line : "  "
}

/** The whole file with this entry in it. */
export function putJson(text: string | null, path: string[], value: Json, file: string): string {
  const given = text === null || empty(text) ? `${text?.startsWith("\uFEFF") ? "\uFEFF" : ""}{}\n` : text, eol = /\r\n/.test(given) ? "\r\n" : "\n", root = rootOf(given, file), step = stepOf(root, given)
  const written = (it: Json, lead: string): string => JSON.stringify(it, null, step).replaceAll("\n", `${eol}${lead}`)
  let node = root, depth = 0
  for (; depth < path.length; depth++) {
    const found = last(node, path[depth]!)
    if (!found) break
    if (depth === path.length - 1) {
      if (JSON.stringify(found.value.value) === JSON.stringify(value)) return given
      return given.slice(0, found.value.start) + written(value, spaceOf(lineBefore(given, found.start))) + given.slice(found.value.end)
    }
    if (!found.value.entries) throw new Trouble(`${path.slice(0, depth + 1).join(".")} in ${file} is not an object.`, "It was not changed. Correct it, then run the command again.")
    node = found.value
  }
  // Everything below the first missing name is made in one piece.
  const inner = path.slice(depth + 1).reduceRight<Json>((made, key) => ({ [key]: made }), value), name = JSON.stringify(path[depth]), entries = node.entries!, end = entries.at(-1)
  const own = spaceOf(lineBefore(given, node.start)), lead = end && lineBefore(given, end.start).trim() === "" ? lineBefore(given, end.start) : own + step
  if (!end) {
    const inside = given.slice(node.start + 1, node.end - 1)
    // Only comments are in it: they stay in front of the new entry.
    const kept = inside.trim() ? inside.trimEnd() : ""
    return `${given.slice(0, node.start + 1)}${kept}${eol}${lead}${name}: ${written(inner, lead)}${eol}${own}${given.slice(node.end - 1)}`
  }
  const line = !/\n/.test(given.slice(node.start, node.end))
  if (line) return `${given.slice(0, end.value.end)}, ${name}: ${JSON.stringify(inner)}${given.slice(end.value.end)}`
  const { comma, rest } = afterEntry(given, end.value.end), stop = rest
  return `${given.slice(0, end.value.end)}${comma ? "" : ","}${given.slice(end.value.end, stop)}${eol}${lead}${name}: ${written(inner, lead)}${comma ? "," : ""}${given.slice(stop)}`
}
/** Whether a comma follows, and where the line of the entry ends with what belongs to it: the comma and a comment behind it. */
function afterEntry(text: string, end: number): { comma: number | null; rest: number } {
  let at = end, comma: number | null = null, rest = end
  for (;;) {
    while (text[at] === " " || text[at] === "\t") at++
    if (text[at] === "," && comma === null) { comma = at++; rest = at; continue }
    if (text.startsWith("//", at)) { const stop = text.indexOf("\n", at); at = stop < 0 ? text.length : stop; rest = text[at - 1] === "\r" ? at - 1 : at; break }
    if (text.startsWith("/*", at)) { const stop = text.indexOf("*/", at); if (stop < 0 || text.slice(at, stop).includes("\n")) break; at = rest = stop + 2; continue }
    break
  }
  // A comma can also stand on a later line.
  if (comma === null) { const later = /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*,/.exec(text.slice(end)); if (later) { comma = end + later[0].length - 1; rest = comma + 1 } }
  return { comma, rest }
}

/** The whole file without this entry. Objects that hold nothing else afterwards stay: they may have been there before. */
export function takeJson(text: string, path: string[], file: string): string {
  if (empty(text)) return text
  let node = rootOf(text, file)
  for (const key of path.slice(0, -1)) { const found = last(node, key); if (!found?.value.entries) return text; node = found.value }
  const entries = node.entries!, place = entries.findLastIndex(entry => entry.key === path.at(-1))
  if (place < 0) return text
  const entry = entries[place]!, { comma, rest } = afterEntry(text, entry.value.end), before = entries[place - 1]
  let from = entry.start, to = rest
  const lead = lineBefore(text, from), alone = lead.trim() === "" && /^[ \t]*\r?(?:\n|$)/.test(text.slice(to))
  if (alone) { from -= lead.length; if (from > 0) { from--; if (text[from - 1] === "\r") from-- } } else if (comma !== null) while (text[to] === " ") to++
  // The last one goes: the comma in front of it goes as well, unless the file has commas at the end anyway.
  if (comma === null && before) { const mark = afterEntry(text, before.value.end).comma; if (mark !== null) return text.slice(0, mark) + (alone ? text.slice(mark + 1, from) : "") + text.slice(to) }
  return text.slice(0, from) + text.slice(to)
}

// ── A block of its own at the end of a file ──────────────────────────────────

/** For formats where a whole block can stand at the end: TOML, and YAML with a list. The block is found again by its first and its last line. */
export const FIRST = "# daychain: written by `daychain connect`, taken out by `daychain connect --remove`", LAST = "# daychain: end"
const byHand = `Look at the lines from "${FIRST.slice(0, 30)}…" to "${LAST}" and take out by hand what should go.`
export function putBlock(text: string | null, lines: string[], file = "The file"): string {
  const given = text ?? "", eol = given.includes("\r\n") ? "\r\n" : "\n", found = blockIn(given)
  if (found) {
    // Only what we wrote is written anew. What somebody added behind it, inside the block, stays there.
    if (!begins(found.inside, lines, line => line.replace(/([:=])\s.*$/, "$1"))) throw new Trouble(`Somebody changed the part of ${file} that Daychain wrote.`, `It was not changed. ${byHand}`)
    return given.slice(0, found.start) + [FIRST, ...lines, ...found.inside.slice(lines.length), LAST].join(eol) + given.slice(found.end)
  }
  return `${given}${given && !given.endsWith("\n") ? eol : ""}${given.trim() ? eol : ""}${[FIRST, ...lines, LAST].join(eol)}${eol}`
}
/** The whole file without the lines that we wrote. Throws when they are not there any more as they were, because then somebody meant something with it. */
export function takeBlock(text: string, lines: string[], file = "The file"): string {
  const found = blockIn(text), changed = (): never => { throw new Trouble(`Somebody changed the part of ${file} that Daychain wrote, so it stays.`, byHand) }
  if (!found) return text
  if (!begins(found.inside, lines)) changed()
  const eol = text.includes("\r\n") ? "\r\n" : "\n", theirs = found.inside.slice(lines.length), next = theirs.find(line => line.trim() && !line.trim().startsWith("#")), end = text.slice(found.end).replace(/^\r?\n/, "")
  // A line that belongs to our entry would belong to the entry in front of it afterwards.
  if (next !== undefined && !/^(?:\[|- )/.test(next)) changed()
  const after = theirs.some(line => line.trim()) ? text.slice(0, found.start) + theirs.join(eol) + eol + end : text.slice(0, found.start).replace(/(\r?\n)\r?\n$/, "$1") + end
  if (lines[0]!.startsWith("[") && after.includes(`${lines[0]!.slice(0, -1)}.`)) changed()
  return after
}
const begins = (inside: string[], lines: string[], form = (line: string): string => line): boolean => lines.every((line, i) => inside[i] !== undefined && form(inside[i]) === form(line))
function blockIn(text: string): { start: number; end: number; inside: string[] } | null {
  const start = text.indexOf(FIRST), stop = start < 0 ? -1 : text.indexOf(LAST, start)
  return stop < 0 ? null : { start, end: stop + LAST.length, inside: text.slice(start, stop).split(/\r?\n/).slice(1, -1) }
}

// ── Reading and writing ──────────────────────────────────────────────────────

/** Null when it is not there. Settings are often a link into a folder of the person's own, so links are followed. */
export function readSettings(file: string): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file))
    return text
  } catch (error) {
    if (code(error) === "ENOENT") {
      if (dangling(file)) throw new Trouble(`${file} points to a file that is not there.`, "It was not changed. Put the file back, or delete the link.")
      return null
    }
    if (error instanceof TypeError) throw new Trouble(`${file} is not a text in UTF-8.`, "It was not changed.")
    throw error
  }
}
const dangling = (file: string): boolean => { try { return lstatSync(file).isSymbolicLink() && !existsSync(file) } catch { return false } }
/** The files of a project are written by many. A link in them can lead anywhere, also to the settings of whoever runs this, so it may not lead out. */
export function staysIn(file: string, root: string): void {
  let at = file
  while (!existsSync(at)) { if (dangling(at)) throw new Trouble(`${at} points to a file that is not there.`, "It was not changed. Put the file back, or delete the link."); at = dirname(at) }
  const real = realpathSync(at), base = realpathSync(root)
  if (real !== base && !real.startsWith(base + sep)) throw new Trouble(`${file} leads out of this project, to ${real}.`, "It was not changed. Look at that link first. For your own settings, leave out --project.")
}

/** What was changed, small enough to keep: where, what stood there, what stands there now. Nothing else of the file is kept, because it can hold keys. */
export type Splice = { at: number; took: string; put: string }
export function spliceOf(before: string, after: string): Splice {
  let start = 0, end = 0
  const most = Math.min(before.length, after.length)
  while (start < most && before[start] === after[start]) start++
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { at: start, took: before.slice(start, before.length - end), put: after.slice(start, after.length - end) }
}
/** The file as it was, when the place is still as we left it. */
export const unsplice = (now: string, it: Splice): string | null => (now.slice(it.at, it.at + it.put.length) === it.put ? now.slice(0, it.at) + it.took + now.slice(it.at + it.put.length) : null)

/** Writes `after` when the file is still `before`. `root`: the project that it may not lead out of. The folders that had to be made are given back. */
export function writeSettings(file: string, before: string | null, after: string, root?: string): string[] {
  if (root !== undefined) staysIn(file, root)
  if (readSettings(file) !== before) throw new Trouble(`${file} was changed in the meantime.`, "Nothing was written. Run the command again to see it as it is now.")
  const made: string[] = []
  for (let at = dirname(file); !existsSync(at); at = dirname(at)) made.push(at)
  mkdirSync(dirname(file), { recursive: true })
  if (before === null) { replace(file, after, root === undefined ? 0o600 : 0o644); return made }
  const real = realpathSync(file), was = statSync(real)
  try { if (!(was.mode & 0o200)) throw 0; accessSync(real, constants.W_OK) } catch { throw new Trouble(`${file} may not be written: somebody made it read-only.`, "It was not changed. Make it writable first, if this should go in.") }
  // A file with several names, or of somebody else, stays the same file. A new one in its place would not be.
  if (was.nlink > 1 || (process.getuid && was.uid !== process.getuid())) writeOver(real, before, after); else replace(real, after, was.mode & 0o777)
  return made
}
function writeOver(file: string, before: string, after: string): void {
  const held = openSync(file, "r+"), put = (text: string): void => { const bytes = Buffer.from(text); for (let at = 0; at < bytes.length; ) at += writeSync(held, bytes, at, bytes.length - at, at); ftruncateSync(held, bytes.length); fsyncSync(held) }
  try { put(after) } catch (error) { put(before); throw error } finally { closeSync(held) }
}
/** Takes away a file that we made, and the folders we made for it when they are empty. */
export function removeMade(file: string, folders: string[]): void {
  rmSync(file, { force: true })
  for (const folder of folders) try { rmdirSync(folder) } catch { return }
}
