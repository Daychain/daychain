// How the lines of one file are laid out for reading: which new line took the place of which old one, which words of it are
// other ones, and what is only white space. The same rows are drawn in one column or as old and new beside each other.

import { hunkOf, type DiffLine } from "../diff"

/** Which letters of a line are others than in the line it stands against. */
export type Mark = readonly [from: number, to: number]
/** `against` is the text of the line it stands against, for the words that are others. They are only looked for when the line is drawn. */
export type Cell = { line: DiffLine; is: "add" | "del" | "ctx"; against: string | null }
export type Row =
  /** What stays the same between two places, and what the place belongs to. */
  | { is: "gap"; at: string; hidden: number; from: number; oldFrom: number; says: string }
  | { is: "said"; at: string; text: string }
  /** One cell in one column. Two, old and new, when they stand beside each other: null where a side has no such line. */
  | { is: "line"; at: string; cells: readonly (Cell | null)[] }

/** The name of a line inside its file: "n12" is line 12 as it is now, "o9" is line 9 that was taken away. */
export const spotOf = (line: Pick<DiffLine, "old" | "new">): string => (line.new !== null ? `n${line.new}` : `o${line.old}`)

const NONE: readonly Mark[] = []
const bare = (text: string): string => text.replace(/\s+/g, "")
const WORD = /[\p{L}\p{N}_$]+|\s+|./gu
/** Above this many words two lines are only compared at their ends: it would take too long, and nobody reads it word by word. */
const WORDS_MOST = 160
/** Lines that have less than this in common are simply other lines. */
const ALIKE = 0.35

/** How long the longest common row of two lists is from each place on. */
function common<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): Uint32Array {
  const wide = b.length + 1
  const table = new Uint32Array((a.length + 1) * wide)
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i * wide + j] = same(a[i]!, b[j]!) ? table[(i + 1) * wide + j + 1]! + 1 : Math.max(table[(i + 1) * wide + j]!, table[i * wide + j + 1]!)
  return table
}

/** Which words of two lines are not in the other. Nothing when they have too little in common to say so. */
export function otherWords(old: string, now: string): { old: readonly Mark[]; now: readonly Mark[] } {
  const a = old.match(WORD) ?? []
  const b = now.match(WORD) ?? []
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const left = a.slice(start, a.length - end)
  const right = b.slice(start, b.length - end)
  const keptA = new Set<number>()
  const keptB = new Set<number>()
  if (left.length <= WORDS_MOST && right.length <= WORDS_MOST) {
    const table = common(left, right, (x, y) => x === y)
    for (let i = 0, j = 0; i < left.length && j < right.length; ) {
      if (left[i] === right[j]) keptA.add(i++), keptB.add(j++)
      else if (table[(i + 1) * (right.length + 1) + j]! >= table[i * (right.length + 1) + j + 1]!) i++
      else j++
    }
  }
  const marks = (all: readonly string[], middle: readonly string[], kept: ReadonlySet<number>): Mark[] => {
    let at = all.slice(0, start).join("").length
    const found: [number, number][] = []
    middle.forEach((word, i) => {
      const last = found.at(-1)
      // White space between two other words belongs to them, or a line is full of small holes.
      if (!kept.has(i) || (word.trim() === "" && last?.[1] === at && i + 1 < middle.length && !kept.has(i + 1))) {
        if (last?.[1] === at) last[1] = at + word.length
        else found.push([at, at + word.length])
      }
      at += word.length
    })
    return found
  }
  const same = (all: readonly string[], middle: readonly string[], kept: ReadonlySet<number>) => bare(all.join("")).length - bare(middle.filter((_, i) => !kept.has(i)).join("")).length
  const most = Math.max(bare(old).length, bare(now).length)
  if (!most || same(a, left, keptA) / most < ALIKE) return { old: NONE, now: NONE }
  return { old: marks(a, left, keptA), now: marks(b, right, keptB) }
}

type Two = { old: DiffLine | null; now: DiffLine | null; space: boolean }
/** So many lines against so many are laid beside each other by what is in them. More than that go by their order. */
const RUN_MOST = 250_000

/** Which of the lines that went and those that came belong together: first those that only moved, then the rest in order. */
function matched(gone: readonly DiffLine[], came: readonly DiffLine[]): Two[] {
  const two: Two[] = []
  const rest = (a: readonly DiffLine[], b: readonly DiffLine[]) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) two.push({ old: a[i] ?? null, now: b[i] ?? null, space: false })
  }
  if (!gone.length || !came.length || gone.length * came.length > RUN_MOST) {
    rest(gone, came)
    return two
  }
  const left = gone.map((line) => bare(line.text))
  const right = came.map((line) => bare(line.text))
  const table = common(left, right, (x, y) => x !== "" && x === y)
  let i = 0
  let j = 0
  let a = 0
  let b = 0
  while (i < gone.length && j < came.length) {
    if (left[i] && left[i] === right[j]) {
      rest(gone.slice(a, i), came.slice(b, j))
      two.push({ old: gone[i]!, now: came[j]!, space: true })
      a = ++i
      b = ++j
    } else if (table[(i + 1) * (came.length + 1) + j]! >= table[i * (came.length + 1) + j + 1]!) i++
    else j++
  }
  rest(gone.slice(a), came.slice(b))
  return two
}

export type Way = { /** Old and new beside each other. */ beside: boolean; /** Lines of which only the white space is another. */ space: boolean }

/** All rows of one file. `lines` are its hunks as `parseDiff` gives them. */
export function rowsOf(lines: readonly DiffLine[], { beside, space }: Way): Row[] {
  const rows: Row[] = []
  let gone: DiffLine[] = []
  let came: DiffLine[] = []
  /** The next line of each side that nobody has seen yet. */
  let next = { old: 1, now: 1 }

  const same = (old: DiffLine, now: DiffLine) => {
    const cell: Cell = { line: now, is: "ctx", against: null }
    rows.push({ is: "line", at: spotOf(now), cells: beside ? [old === now ? cell : { line: old, is: "ctx", against: null }, cell] : [cell] })
  }
  const flush = () => {
    if (!gone.length && !came.length) return
    let dels: Cell[] = []
    let adds: Cell[] = []
    const out = () => {
      for (const cell of [...dels, ...adds]) rows.push({ is: "line", at: spotOf(cell.line), cells: [cell] })
      dels = []
      adds = []
    }
    for (const { old, now, space: only } of matched(gone, came)) {
      if (only && !space) {
        out()
        same(old!, now!)
        continue
      }
      const left: Cell | null = old && { line: old, is: "del", against: now?.text ?? null }
      const right: Cell | null = now && { line: now, is: "add", against: old?.text ?? null }
      if (beside) rows.push({ is: "line", at: spotOf((right ?? left)!.line), cells: [left, right] })
      else {
        if (left) dels.push(left)
        if (right) adds.push(right)
      }
    }
    out()
    gone = []
    came = []
  }

  const gap = (at: string, hidden: number, says: string) => {
    // The top of a file needs no line that says that nothing is above it.
    if (hidden > 0 || (says && rows.length)) rows.push({ is: "gap", at, hidden: Math.max(0, hidden), from: next.now, oldFrom: next.old, says })
  }

  lines.forEach((line, i) => {
    if (line.kind === "del") {
      // A line that went after others came begins a new pair of runs.
      if (came.length) flush()
      gone.push(line)
      next.old = line.old! + 1
    } else if (line.kind === "add") {
      came.push(line)
      next.now = line.new! + 1
    } else {
      flush()
      if (line.kind === "ctx") {
        // Lines that somebody asked to see can begin in the middle of what stays the same.
        if (line.new! > next.now) gap(`g${i}`, line.new! - next.now, "")
        same(line, line)
        next = { old: line.old! + 1, now: line.new! + 1 }
      } else if (line.kind === "note") rows.push({ is: "said", at: `s${i}`, text: line.text })
      else {
        const hunk = hunkOf(line.text)
        if (!hunk) return
        // A side without a line says after which one the place is.
        const to = { old: hunk.old + (hunk.oldCount ? 0 : 1), now: hunk.new + (hunk.newCount ? 0 : 1) }
        gap(`g${i}`, to.now - next.now, hunk.says)
        next = to
      }
    }
  })
  flush()
  return rows
}

/** The lines with what stands around them, once somebody asked to see that. `more` are lines that did not change. */
export function withAround(lines: readonly DiffLine[], more: readonly DiffLine[]): readonly DiffLine[] {
  if (!more.length) return lines
  const out: DiffLine[] = []
  const rest = [...more].sort((a, b) => a.new! - b.new!)
  for (const line of lines) {
    const hunk = line.kind === "hunk" ? hunkOf(line.text) : null
    // Everything before this place that was asked for stands above its head, and a gap that is closed has no head.
    if (hunk) while (rest.length && rest[0]!.new! < hunk.new) out.push(rest.shift()!)
    out.push(line)
  }
  return [...out, ...rest]
}
