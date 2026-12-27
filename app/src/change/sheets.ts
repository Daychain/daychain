// What is drawn of a change: each file with its rows, cut into pieces of which only those near the reader are on the page. A
// change of thousands of lines scrolls like a short one that way.

import type { DiffLine } from "../diff"
import { onLines, type Spot } from "./notes"
import { rowsOf, spotOf, withAround, type Row, type Way } from "./pairs"
import type { File } from "./lines"
import { newsOf, onlyNew, type Kept, type News } from "./since"

export type Sheet = {
  file: File
  rows: readonly Row[]
  /** The same rows in pieces. */
  pieces: readonly (readonly Row[])[]
  /** The names of all lines on it, for a note that has none of them. */
  spots: ReadonlySet<string>
  /** What is new since the notes, while only that is shown. */
  news: News | null
}

export const PIECE = 40

export type Around = Readonly<Record<string, readonly DiffLine[]>>

export function sheetOf(file: File, way: Way, around: Around, news: News | null): Sheet {
  const lines = news?.lines ? onlyNew(file.lines, news.lines) : file.lines
  const rows = rowsOf(withAround(lines, around[file.path] ?? []), way)
  const spots = new Set<string>()
  for (const row of rows) if (row.is === "line") for (const cell of row.cells) if (cell) spots.add(spotOf(cell.line))
  const pieces = Array.from({ length: Math.ceil(rows.length / PIECE) }, (_, i) => rows.slice(i * PIECE, (i + 1) * PIECE))
  return { file, rows, pieces, spots, news }
}

/** Only the files with something new in them since the notes. */
export const sheetsSince = (files: readonly File[], kept: Kept, way: Way, around: Around): Sheet[] =>
  files.flatMap((file) => {
    const news = newsOf(file, kept)
    return news ? [sheetOf(file, way, around, news)] : []
  })

/** While only what is new since the notes is shown, what was there before them is no place to go to. */
const changed = (row: Row | undefined, news: Sheet["news"]): boolean => row?.is === "line" && row.cells.some((cell) => cell !== null && cell.is !== "ctx" && (!news?.lines || news.lines.has(cell.line)))
/** Where in a sheet something else begins to be new or gone: the places that a reader goes to one after the other. */
export const beginsAt = ({ rows, news }: Sheet, i: number): boolean => changed(rows[i], news) && !changed(rows[i - 1], news)

/** Which of the two sides of a row is meant: the one that was pressed, or else the line as it is now. */
const lineOf = (row: Row | undefined, side: "old" | "new" | null): DiffLine | null => {
  if (row?.is !== "line") return null
  const [first, second] = [row.cells[0] ?? null, row.cells[1] ?? null]
  return (side === "old" ? (first ?? second) : (second ?? first))?.line ?? null
}

/** What a note is about that is written from one row to another. Null when there is no line. */
export function spotOn({ file, rows }: Sheet, from: number, to: number, side: "old" | "new" | null = null): Spot | null {
  const last = lineOf(rows[Math.max(from, to)], side)
  if (!last) return null
  const old = last.new === null
  // A note belongs to one side: the first line of the same side is where it begins.
  let first = last
  for (let i = Math.max(from, to); i >= Math.min(from, to); i--) {
    const line = lineOf(rows[i], side)
    if (line && (line.new === null) === old) first = line
  }
  let near = 1
  if (old)
    for (let by = 1; by < rows.length; by++) {
      const found = [rows[to + by], rows[to - by]].map((row) => (row?.is === "line" ? row.cells.find((cell) => cell && cell.line.new !== null) : null)).find((cell) => cell)
      if (!found) continue
      near = found.line.new!
      break
    }
  return onLines(file.path, first, last, near)
}

/** Files that a program wrote. Nobody has to read them, so they are folded at first. */
const MADE = /(^|\/)(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock|go\.sum)$|\.min\.(js|css)$|\.(map|snap)$|(^|\/)(dist|vendor|node_modules|__snapshots__)\//
export const isMade = (path: string): boolean => MADE.test(path)

/** Whether a file was ticked off, and is still the same one. */
export const seenAs = (file: File, seen: Readonly<Record<string, string>>): "yes" | "no" | "changed" => (!Object.hasOwn(seen, file.path) ? "no" : seen[file.path] === file.print ? "yes" : "changed")
/** A file that was seen, or that a program wrote, is folded until somebody opens it. */
export const isOpen = (file: File, seen: Readonly<Record<string, string>>, folds: Readonly<Record<string, boolean>>): boolean => (Object.hasOwn(folds, file.path) ? folds[file.path]! : seenAs(file, seen) !== "yes" && !isMade(file.path))

export type Found = { file: number; row: number }
/** Every row with these words in it, in the order of reading. Small and large letters are the same. */
export function findIn(sheets: readonly Sheet[], words: string): Found[] {
  const wanted = words.toLowerCase()
  if (!wanted) return []
  return sheets.flatMap(({ rows }, file) => rows.flatMap((row, i) => (row.is === "line" && row.cells.some((cell) => cell?.line.text.toLowerCase().includes(wanted)) ? [{ file, row: i }] : [])))
}
/** Where these words stand in a line. */
export function placesIn(text: string, words: string): (readonly [number, number])[] {
  if (!words) return []
  const lower = text.toLowerCase()
  const wanted = words.toLowerCase()
  const places: [number, number][] = []
  // Some letters get longer when they are made small. Then the places would be wrong, and none are shown.
  if (lower.length === text.length) for (let at = lower.indexOf(wanted); at !== -1; at = lower.indexOf(wanted, at + wanted.length)) places.push([at, at + wanted.length])
  return places
}

/** A change as one text, the way other programs take it. Without what a file is called on both sides nobody could use it. */
export function patchOf(files: readonly File[]): string {
  const sign = { add: "+", del: "-", ctx: " ", note: "\\ ", hunk: "" }
  return files
    .map(({ path, from, state, lines }) => {
      const old = state === "added" ? "/dev/null" : `a/${from ?? path}`
      const now = state === "deleted" ? "/dev/null" : `b/${path}`
      return [`diff --git a/${from ?? path} b/${path}`, ...(from ? [`rename from ${from}`, `rename to ${path}`] : []), ...(lines.length ? [`--- ${old}`, `+++ ${now}`] : []), ...lines.map((line) => sign[line.kind] + line.text), ""].join("\n")
    })
    .join("")
}
