// A change of the factory's own files, shown the way people read one: which files, and which lines go and come.

import { readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import type { Output } from "../../../api/operations"
import type { Change, Where } from "../../../factory/src/contract"

type Edit = Output<"parts.eject">
const LONGEST = 100_000, AROUND = 3

/** The one place that is different, with some lines around it. The files of a factory are short, so one place is enough. */
export function linesOf(path: string, before: string | null, after: string | null): string {
  const split = (text: string | null): string[] => (text === null || text === "" ? [] : text.replace(/\n$/, "").split("\n")), a = split(before), b = split(after)
  let top = 0, end = 0
  while (top < Math.min(a.length, b.length) && a[top] === b[top]) top++
  while (end < Math.min(a.length, b.length) - top && a.at(-1 - end) === b.at(-1 - end)) end++
  const from = Math.max(0, top - AROUND), tail = Math.min(end, AROUND), out = a.slice(top, a.length - end), come = b.slice(top, b.length - end)
  if (!out.length && !come.length) return ""
  const size = (lines: string[]): string => `${lines.length ? from + 1 : 0},${top - from + (lines === a ? out : come).length + tail}`
  const text = [`--- ${before === null ? "/dev/null" : `a/${path}`}`, `+++ ${after === null ? "/dev/null" : `b/${path}`}`, `@@ -${size(a)} +${size(b)} @@`,
    ...a.slice(from, top).map(line => ` ${line}`), ...out.map(line => `-${line}`), ...come.map(line => `+${line}`), ...a.slice(a.length - end, a.length - end + tail).map(line => ` ${line}`)].join("\n")
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 40)}\n… and more` : text
}

/** What an earlier version kept is bytes, and mostly they are a text as before. */
function textIn(bytes: Uint8Array): string | undefined { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) } catch { return undefined } }

export function editOf(where: Where, { files, says }: Change, { needsYes, written }: { needsYes: boolean; written: boolean }): Edit {
  const root = basename(where.tree) === ".daychain" ? dirname(where.tree) : where.tree
  return {
    says, needsYes, written,
    files: files.map(({ path, content, before }) => {
      let old: string | null = null
      if (before !== null) try { old = readFileSync(join(root, path), "utf8") } catch {}
      const after = content instanceof Uint8Array ? textIn(content) : content
      return { path, what: content === null ? "removed" : before === null ? "made" : "changed", diff: after === undefined ? `${content!.length} bytes that are not text` : linesOf(path, old, after) }
    }),
  }
}
