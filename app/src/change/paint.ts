// A little colour for code: what is a remark, a text, a word of the language, a number. It knows no grammar and is not meant
// to: it only has to be right often enough to help the eye, and it must never get slow or lose a letter. The text itself
// stays as it is, and what comes out are places in it.

import type { DiffLine } from "../diff"

export type Ink = "remark" | "text" | "word" | "number"
export type Paint = readonly [from: number, to: number, ink: Ink]

type Speech = {
  /** What begins a remark that goes to the end of the line. */
  line: readonly string[]
  /** What begins and what ends a remark over several lines. */
  block: readonly (readonly [string, string])[]
  /** The signs around a text. One in `long` may go over several lines. */
  quotes: string
  long: string
  words: ReadonlySet<string>
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(" "))
const C: Speech = {
  line: ["//"], block: [["/*", "*/"]], quotes: "\"'`", long: "`",
  words: words("abstract as async await break case catch class const continue def default do else enum export extends extern final finally fn for from func function go if impl implements import in interface let loop match mod mut namespace new null nil of package private protected public pub return self static struct super switch this throw trait try type typeof undefined union use val var void when where while with yield true false"),
}
const HASH: Speech = { ...C, line: ["#"], block: [], long: "", words: words("and as assert async await begin break case class def del do done elif else elsif end esac except export fi finally for from function if import in is lambda let local module nil None not or pass raise require return self set then true false True False unless until when while with yield") }
const SQL: Speech = { line: ["--"], block: [["/*", "*/"]], quotes: "'\"", long: "", words: words("add alter and as asc begin by case check commit constraint create default delete desc distinct drop else end exists foreign from group having if in index insert into is join key left limit not null offset on or order primary references returning select set table then union unique update values view when where with") }
const MARKUP: Speech = { line: [], block: [["<!--", "-->"]], quotes: "\"'", long: "", words: new Set() }
const STYLE: Speech = { ...C, line: [], words: new Set() }
const DATA: Speech = { ...C, words: words("true false null") }

const BY: Record<string, Speech> = {}
const give = (speech: Speech, ends: string) => ends.split(" ").forEach((end) => (BY[end] = speech))
give(C, "ts tsx js jsx mjs cjs mts cts rs go java kt kts swift c h cc cpp cxx hpp m mm cs scala dart php zig proto groovy gradle sol")
give(HASH, "py rb sh bash zsh fish yml yaml toml ini env conf tf r jl ex exs pl nim mk cmake dockerfile makefile gitignore")
give(SQL, "sql lua hs elm")
give(MARKUP, "html htm xml svg vue svelte astro")
give(STYLE, "css scss sass less")
give(DATA, "json jsonc json5")

/** Which signs a file uses, by its name. Null: it is prose, or nobody here knows it. */
export function speechOf(path: string): Speech | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
  const end = name.slice(name.lastIndexOf(".") + 1)
  return Object.hasOwn(BY, end) ? BY[end]! : null
}

const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/uy
const NUMBER = /\d[\d_]*(?:\.\d+)?(?:[a-zA-Z]+\d*)?/y
/** A line longer than this is no line that anybody wrote. */
const LONG = 2_000

/** The colours of one line, and what is still open at its end: the sign that would close it. */
function paintLine(text: string, speech: Speech, open: string | null): { paint: Paint[]; open: string | null } {
  const paint: Paint[] = []
  let at = 0
  const until = (from: number, close: string, ink: Ink): boolean => {
    let end = from
    for (;;) {
      end = text.indexOf(close, end)
      if (end === -1) break
      let back = 0
      while (ink === "text" && text[end - 1 - back] === "\\") back++
      if (back % 2 === 0) break
      end += 1
    }
    const to = end === -1 ? text.length : end + close.length
    if (to > at) paint.push([at, to, ink])
    at = to
    return end !== -1
  }
  if (open !== null && !until(0, open, speech.long.includes(open) ? "text" : "remark")) return { paint, open }
  while (at < text.length) {
    const sign = text[at]!
    if (/\s/.test(sign)) {
      at++
      continue
    }
    if (speech.line.some((mark) => text.startsWith(mark, at) && (mark !== "#" || at === 0 || /\s/.test(text[at - 1]!)))) {
      paint.push([at, text.length, "remark"])
      return { paint, open: null }
    }
    const block = speech.block.find(([begin]) => text.startsWith(begin, at))
    if (block) {
      if (!until(at + block[0].length, block[1], "remark")) return { paint, open: block[1] }
      continue
    }
    if (speech.quotes.includes(sign)) {
      // A sign that never closes on its line is an apostrophe and no text, unless it may go on in the next one.
      if (!speech.long.includes(sign) && text.indexOf(sign, at + 1) === -1) at++
      else if (!until(at + 1, sign, "text") && speech.long.includes(sign)) return { paint, open: sign }
      continue
    }
    NAME.lastIndex = NUMBER.lastIndex = at
    const name = NAME.exec(text)?.[0]
    if (name) {
      if (speech.words.has(name)) paint.push([at, at + name.length, "word"])
      at += name.length
      continue
    }
    const number = NUMBER.exec(text)?.[0]
    if (number) paint.push([at, at + number.length, "number"])
    at += number?.length ?? 1
  }
  return { paint, open: null }
}

/** The colours of every line of a file. The old and the new side go on by themselves, and each place begins afresh. */
export function paintOf(path: string, lines: readonly DiffLine[]): ReadonlyMap<DiffLine, readonly Paint[]> {
  const speech = speechOf(path)
  const all = new Map<DiffLine, readonly Paint[]>()
  if (!speech) return all
  let old: string | null = null
  let now: string | null = null
  for (const line of lines) {
    if (line.kind === "hunk") old = now = null
    if (line.kind === "hunk" || line.kind === "note" || line.text.length > LONG) continue
    const { paint, open } = paintLine(line.text, speech, line.kind === "del" ? old : now)
    all.set(line, paint)
    if (line.kind !== "add") old = open
    if (line.kind !== "del") now = open
  }
  return all
}

export type Piece = { text: string; ink: Ink | null; /** A word that is another one than before. */ other: boolean; /** It is what somebody looks for. */ found: boolean; /** The name of a sign that nobody sees. */ unseen?: string }

/**
 * Signs without a shape. Some of them turn the order of the letters around, so that a line reads other than it runs. Whoever
 * reads a change has to see that they are there.
 */
const UNSEEN = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g

/** A line cut where its colour, its other words or what is looked for begin and end. Put together again it is the line. */
export function piecesOf(text: string, paint: readonly Paint[] = [], marks: readonly (readonly [number, number])[] = [], found: readonly (readonly [number, number])[] = []): Piece[] {
  const unseen = [...text.matchAll(UNSEEN)].map(({ index }) => [index, index + 1] as const)
  if (!paint.length && !marks.length && !found.length && !unseen.length) return text ? [{ text, ink: null, other: false, found: false }] : []
  const cuts = new Set([0, text.length])
  for (const [from, to] of [...paint, ...marks, ...found, ...unseen]) cuts.add(Math.min(from, text.length)).add(Math.min(to, text.length))
  const at = [...cuts].sort((a, b) => a - b)
  const within = (spans: readonly (readonly [number, number, ...unknown[]])[], from: number) => spans.find((span) => span[0] <= from && from < span[1])
  return at.slice(0, -1).map((from, i) => ({
    text: text.slice(from, at[i + 1]),
    ink: (within(paint, from) as Paint | undefined)?.[2] ?? null,
    other: !!within(marks, from),
    found: !!within(found, from),
    ...(within(unseen, from) ? { unseen: `U+${text.charCodeAt(from).toString(16).toUpperCase().padStart(4, "0")}` } : {}),
  }))
}
