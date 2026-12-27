// What a colleague wrote and did, as steps that somebody can follow who does not program. A step begins with a sentence of
// the colleague, and what was done until the next sentence belongs to it. Nothing is said here that the record does not hold.

import { inWords } from "../words"
import { shown } from "./plain"

/** One line of the story. The live view, the kept story and the record of tools all come as these. */
export type Line = {
  /** Its place. A higher one came later. */
  place: number
  kind: "text" | "tool"
  text: string
  /** Of a tool: whether it worked. */
  ok?: boolean
  /** When, where the factory says it. */
  at?: number
  /** Which tool, where the factory says it. */
  tool?: string
  /** It was not allowed, and so it was not done. */
  denied?: boolean
}

export type Step = {
  key: number
  title: string
  /** What was written after the first sentence. */
  more: string
  did: readonly Line[]
  is: "working" | "done" | "wrong"
  at?: number
  /** The title is the colleague's own sentence. Otherwise it only says what was done. */
  own: boolean
}

const small = (count: number): string => inWords(count).toLowerCase()
/** What was done with a tool, for one and for several things. */
const DID: Record<string, (count: number) => string> = {
  read: (n) => (n > 1 ? `Read ${small(n)} files` : "Read a file"),
  search: (n) => (n > 1 ? `Looked for ${small(n)} things` : "Looked for something"),
  edit: (n) => (n > 1 ? `Changed ${small(n)} files` : "Changed a file"),
  run: (n) => (n > 1 ? `Ran ${small(n)} commands` : "Ran a command"),
  say: (n) => (n > 1 ? `Told others something, ${small(n)} times` : "Told others something"),
  ask: (n) => (n > 1 ? `Asked ${small(n)} questions` : "Asked a question"),
  finish: () => "Handed it over",
}
const SAME: Record<string, string> = { write: "edit" }
const kindOf = (tool: string): string => SAME[tool] ?? tool

/** So long can a title be. More of a sentence stands below it. */
const TITLE = 150

/** Words of a colleague without the signs of a page: they are read as a sentence here. */
const unmarked = (text: string): string =>
  text
    .replace(/^```.*$/gm, "")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.|>)[ \t]+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

/** The first sentence, and what comes after it. */
export function firstOf(text: string): { title: string; more: string } {
  const plain = unmarked(text)
  const end = /[.!?:](?=\s)|\n/.exec(plain)
  const first = (end ? plain.slice(0, end.index + (end[0] === "\n" ? 0 : 1)) : plain).trim()
  if (first.length > TITLE) {
    const cut = first.lastIndexOf(" ", TITLE)
    return { title: `${first.slice(0, cut > TITLE / 2 ? cut : TITLE)}…`, more: plain }
  }
  // A sentence as a title has no full stop.
  return { title: first.replace(/[.:]$/, ""), more: plain.slice(first.length).trim() }
}

/** The last thing somebody said, short enough to stand below a face. */
export function lastSaid(lines: readonly Line[], most = 160): string {
  const said = lines.findLast((line) => line.kind === "text" && line.text.trim())
  if (!said) return ""
  const plain = unmarked(clean(said)).replace(/\s+/g, " ")
  if (plain.length <= most) return plain
  const tail = plain.slice(-most)
  const start = /[.!?] (?=\S)/.exec(tail)
  return start && start.index < most * 0.7 ? tail.slice(start.index + 2) : `…${tail.slice(tail.indexOf(" ") + 1)}`
}

// Looking for keys costs a little, and a line that stands does not change any more.
const seen = new WeakMap<Line, string>()
/** The text of a line without keys. */
export function clean(line: Line): string {
  let text = seen.get(line)
  if (text === undefined) seen.set(line, (text = shown(line.text)))
  return text
}

/** What was done without a word, by the kind of tool. Without its name only the number is known. */
function namedBy(did: readonly Line[]): string {
  const kind = did[0]?.tool && kindOf(did[0].tool)
  if (!kind) return did.length > 1 ? `Did ${small(did.length)} things without a word` : "Did something without a word"
  const say = Object.hasOwn(DID, kind) ? DID[kind] : undefined
  // The same file twice is one file.
  const count = kind === "run" || kind === "say" || kind === "ask" ? did.length : new Set(did.map((line) => line.text)).size
  return say ? say(count) : did.length > 1 ? `Used other tools, ${small(did.length)} times` : "Used another tool"
}

/** The steps of one try, the first at the top. `running`: the last one is not over yet. */
export function stepsOf(lines: readonly Line[], running: boolean): Step[] {
  const groups: { said: Line | null; did: Line[] }[] = []
  for (const line of lines) {
    const last = groups.at(-1)
    if (line.kind === "text") {
      if (line.text.trim()) groups.push({ said: line, did: [] })
    } else if (last && (last.said || kindOf(last.did[0]?.tool ?? "") === kindOf(line.tool ?? ""))) last.did.push(line)
    else groups.push({ said: null, did: [line] })
  }
  return groups.map(({ said, did }, i) => {
    const { title, more } = said ? firstOf(clean(said)) : { title: namedBy(did), more: "" }
    const at = (said ?? did[0])?.at
    const is = running && i === groups.length - 1 ? "working" : did.at(-1)?.ok === false ? "wrong" : "done"
    return { key: (said ?? did[0]!).place, title, more, did, is, own: !!said, ...(at === undefined ? {} : { at }) }
  })
}
