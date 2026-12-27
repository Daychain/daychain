// Changes one value in a settings file and leaves every other line as a person
// wrote it, notes and order included. The result is read again before it is given
// back: when anything else would be different, nothing is changed and the reason
// is said.

import { canonical, same } from "../../../factory/src/files"
import { block, flow, word } from "../../../factory/src/text"
import { type Place, readYaml, YamlFault } from "../../../factory/src/yaml"
import type { Value } from "../../contract"
import { type Fields, isMap } from "../../plugins/text"

export { YamlFault }
/** Where a value is: names of a map, and numbers of a list as text. */
export type Path = readonly string[]

const at = (from: unknown, path: Path): unknown => path.reduce<unknown>((here, key) => (Array.isArray(here) ? here[Number(key)] : isMap(here) && Object.hasOwn(here, key) ? here[key] : undefined), from)
export const valueAt = (text: string, path: Path): unknown => at(readYaml(text).value, path)

/** The same, with the new value in it. Without a value the name goes, and so does a group that is empty then. */
function put(from: unknown, [key, ...rest]: Path, value: unknown): unknown {
  if (key === undefined) return value
  if (Array.isArray(from)) return from.map((item, index) => (String(index) === key ? put(item, rest, value) : item))
  const map: Fields = isMap(from) ? { ...from } : {}, next = put(map[key], rest, value)
  if (next === undefined) delete map[key]; else map[key] = next
  return value === undefined && !Object.keys(map).length ? undefined : map
}

/** The note at the end of a line, with the space before it. */
const noteOf = (line: string): string => /(\s+#.*)$/.exec(line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, found => "x".repeat(found.length)))?.[1] ?? (/^\s*#/.test(line) ? line : "")
const noted = (line: string): string => { const note = noteOf(line); return note && line.slice(line.length - note.length) }

/** Throws a YamlFault when it cannot be done without touching what a person wrote for others. */
export function withValue(text: string, path: Path, value: Value | undefined): string {
  const { value: before, place } = readYaml(text), wanted = put(before ?? {}, path, value) ?? {}
  if (same(before ?? {}, wanted)) return text
  const lines = text.split("\n"), good = (made: string): boolean => { try { return same(readYaml(made).value ?? {}, wanted) } catch { return false } }
  const lost = (made: string): boolean => { const kept = made.split("\n"); return lines.some(line => noted(line).trim() && !kept.some(other => other.includes(noted(line).trim()))) }

  // From the value itself up to the whole group it is in: the smallest part that can be written again.
  const chain: Place[] = [place]
  for (const key of path) { const next = chain.at(-1)!.parts.get(key); if (!next) break; chain.push(next) }
  let note = false
  for (let depth = chain.length - 1; depth >= 0; depth--) {
    const here = path.slice(0, depth), now = at(wanted, here)
    for (const made of [grown(lines, chain[depth]!, path, depth, now), ...(depth ? [rewritten(lines, chain[depth]!, chain[depth - 1]!, here.at(-1)!, now)] : [])]) {
      if (made === null || !good(made)) continue
      if (lost(made)) { note = true; continue }
      return made
    }
  }
  throw new YamlFault(chain.at(-1)!.line, note ? "has a note between the parts of this value, which would be lost. Change this line with an editor" : "is written in a way in which this value cannot be changed by itself. Change this line with an editor")
}

/** One more name under a group that has its names on lines of their own. */
function grown(lines: string[], group: Place, path: Path, depth: number, now: unknown): string | null {
  const key = path[depth]
  if (key === undefined || group.kind !== "map" || group.parts.has(key) || !isMap(now) || !(key in now)) return depth === 0 && !lines.some(line => line.trim()) && isMap(now) ? `${block(key!, now[key!]).join("\n")}\n` : null
  const parts = [...group.parts.values()], first = parts[0]
  if (!first || new Set(parts.map(part => part.line)).size !== parts.length) return null
  const indent = " ".repeat(/^(?:\s|- )*/.exec(lines[first.line - 1]!)![0].length), end = Math.max(...parts.map(part => part.end))
  return [...lines.slice(0, end), ...written(key, now[key], indent), ...lines.slice(end)].join("\n")
}

/** The lines of one name, written again. Null when it does not begin on a line of its own. */
function rewritten(lines: string[], own: Place, group: Place, key: string, now: unknown): string | null {
  const first = lines[own.line - 1]!, lead = /^(?:\s|- )*/.exec(first)![0], after = lines.slice(own.end), others = [...group.parts.values()].filter(part => part !== own)
  if (others.some(part => part.line <= own.end && part.end >= own.line)) return null
  if (now === undefined) return lead.includes("-") && group.kind === "map" ? null : [...lines.slice(0, own.line - 1), ...after].join("\n")
  if (group.kind === "list") return /^\s*- /.test(first) ? [...lines.slice(0, own.line - 1), `${/^\s*- /.exec(first)![0]}${flow(now)}`, ...after].join("\n") : null
  const fresh = written(key, now, " ".repeat(lead.length)), note = noted(first)
  return [...lines.slice(0, own.line - 1), `${lead}${fresh[0]!.trimStart()}${note}`, ...fresh.slice(1), ...after].join("\n")
}

/** As a person would write it. A long text gets lines of its own. */
function written(key: string, value: unknown, indent: string): string[] {
  if (typeof value === "string" && value.includes("\n") && !/[\t\r]|^\s|[ \n]\n|\n{3,}/.test(value) && !value.endsWith("\n")) return [`${indent}${word(key)}: |-`, ...value.split("\n").map(line => (line ? `${indent}  ${line}` : ""))]
  return block(key, value, indent)
}

// ── A file with a header and a text under it ─────────────────────────────────

const HEAD = /^---[ \t]*\n((?:[\s\S]*?\n)?)---[ \t]*(?:\n|$)/
export function inHead(text: string, change: (head: string) => string): string {
  const found = HEAD.exec(text)
  if (!found) return `---\n${change("").trimEnd()}\n---\n${text}`
  const head = change(found[1]!)
  return `---\n${head.trim() ? `${head.trimEnd()}\n` : ""}---\n${text.slice(found[0].length)}`
}
export const headIn = (text: string): string => HEAD.exec(text)?.[1] ?? ""
export const bodyIn = (text: string): string => text.slice(HEAD.exec(text)?.[0].length ?? 0).trim()
export const withBody = (text: string, body: string): string => { const found = HEAD.exec(text); return `${found ? `---\n${found[1]!}---\n` : ""}${body.trim() ? `${body.trim()}\n` : ""}` }
export const alike = (a: unknown, b: unknown): boolean => canonical(a ?? null) === canonical(b ?? null)
