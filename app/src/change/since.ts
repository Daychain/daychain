// What is new since you wrote your notes. The service only gives a change as it is now, so this device keeps a short mark of
// every line that was there when the notes were sent, and says later which lines are others. No line of code is kept.

import { hash } from "../identity"
import { hunkOf, type DiffFile, type DiffLine } from "../diff"

/** The marks of the changed lines of each file: one text for each, with a space between them. */
export type Kept = Record<string, string>

const isChanged = (line: DiffLine): boolean => line.kind === "add" || line.kind === "del"
const markOf = (line: DiffLine): string => (line.kind === "add" ? "+" : "-") + hash(line.text).toString(36)
/** So many lines are remembered for one change. What comes after them counts as one mark for its file. */
const MOST = 12_000

/** One mark for all of a file: when it is another one, somebody changed something in it. */
export const printOf = (file: Pick<DiffFile, "lines" | "state" | "from">): string => hash(`${file.state} ${file.from ?? ""} ${file.lines.filter(isChanged).map(markOf).join(" ")}`).toString(36)

export function keep(files: readonly DiffFile[]): Kept {
  const kept: Kept = {}
  let room = MOST
  for (const file of files) {
    const lines = file.lines.filter(isChanged)
    kept[file.path] = lines.length <= room ? lines.map(markOf).join(" ") : `=${printOf(file)}`
    if (lines.length <= room) room -= lines.length
  }
  return kept
}

export type News = {
  /** The lines that were not there then. Null: the whole file is another one, and nobody knows which lines. */
  lines: ReadonlySet<DiffLine> | null
  /** How many changed lines of then are not there any more. */
  gone: number
}

/** What is new in a file. Null: it is as it was. */
export function newsOf(file: DiffFile, kept: Kept): News | null {
  const was = Object.hasOwn(kept, file.path) ? kept[file.path]! : ""
  if (was.startsWith("=")) return was.slice(1) === printOf(file) ? null : { lines: null, gone: 0 }
  // The same line can stand in a file more than once.
  const left = new Map<string, number>()
  for (const mark of was ? was.split(" ") : []) left.set(mark, (left.get(mark) ?? 0) + 1)
  const lines = new Set<DiffLine>()
  for (const line of file.lines) {
    if (!isChanged(line)) continue
    const mark = markOf(line)
    const count = left.get(mark) ?? 0
    if (count) left.set(mark, count - 1)
    else lines.add(line)
  }
  const gone = [...left.values()].reduce((sum, count) => sum + count, 0)
  return lines.size || gone ? { lines, gone } : null
}

/** So many lines stay above and below what is new, to see where it is. */
const BESIDE = 3

/** Only what is new in a file, with a few lines around it. A new file of thousands of lines in which two are others is two lines to read. */
export function onlyNew(lines: readonly DiffLine[], news: ReadonlySet<DiffLine>): DiffLine[] {
  const wanted = new Set<number>()
  lines.forEach((line, i) => {
    if (!news.has(line)) return
    // What stands around it ends where its place in the file ends.
    for (const by of [-1, 1]) for (let at = i; Math.abs(at - i) <= BESIDE && lines[at] && lines[at]!.kind !== "hunk"; at += by) wanted.add(at)
  })
  const out: DiffLine[] = []
  let next = { old: 1, now: 1 }
  /** Something was left out right before this line, and the head of its place with it. */
  let cut = true
  lines.forEach((line, i) => {
    const hunk = line.kind === "hunk" ? hunkOf(line.text) : null
    if (hunk) next = { old: hunk.old, now: hunk.new }
    if (hunk && wanted.has(i + 1)) (out.push(line), (cut = false))
    else if (line.kind === "hunk" || !wanted.has(i)) cut = true
    else {
      if (cut) out.push({ kind: "hunk", old: null, new: null, text: `@@ -${next.old},1 +${next.now},1 @@` })
      cut = false
      out.push(line)
    }
    if (line.old !== null) next.old = line.old + 1
    if (line.new !== null) next.now = line.new + 1
  })
  return out
}
