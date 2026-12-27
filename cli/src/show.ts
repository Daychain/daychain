// How problems, changes and settings read on the screen.

import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { plainly } from "../../factory/src/guard"
import { lineOf } from "../../factory/src/text"
import type { Ask, Change, FileChange, Origin, Problem, Protections, Resolution, Value, Where } from "../../factory/src/contract"
import { bold, dim, green, red, type Terminal, yellow } from "./terminal"

const levels: Record<Problem["level"], { word: (text: string) => string; one: string; many: string }> = {
  error: { word: red, one: "error", many: "errors" },
  refused: { word: red, one: "part Daychain cannot run", many: "parts Daychain cannot run" },
  warning: { word: yellow, one: "warning", many: "warnings" },
  shown: { word: dim, one: "part not followed yet", many: "parts not followed yet" },
}
const labels: Record<Problem["level"], string> = { error: "error", refused: "cannot run", warning: "warning", shown: "not followed yet" }
const order = Object.keys(levels) as Problem["level"][]

export const count = (number: number, one: string, many = `${one}s`): string => `${number} ${number === 1 ? one : many}`
/** As a sentence. A name at the start, such as acme/shop, stays as it is written. */
export const stop = (text: string): string => `${/^[a-z]+[ ,]/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text}${/[.!?]$/.test(text) ? "" : "."}`
export const place = (origin: { file: string | null; line: number | null }): string => (origin.file === null ? "" : origin.line === null ? origin.file : `${origin.file}:${origin.line}`)

export function showProblems(terminal: Terminal, problems: Problem[]): void {
  for (const level of order) for (const problem of problems.filter(item => item.level === level)) {
    const at = place(problem)
    terminal.say(`${levels[level].word(labels[level])}  ${at ? `${bold(at)}  ` : ""}${stop(problem.what)}`)
    terminal.say(`${stop(problem.fix)}${problem.spec ? dim(` (Open Factory Spec ${problem.spec})`) : ""}`, 4)
  }
}
export function summary(problems: Problem[]): string {
  const parts = order.flatMap(level => {
    const number = problems.filter(problem => problem.level === level).length
    return number ? [count(number, levels[level].one, levels[level].many)] : []
  })
  return parts.length ? `${parts.join(", ")}.` : "No problems."
}

export const kindOf = (file: FileChange): "new" | "changed" | "removed" => (file.content === null ? "removed" : file.before === null ? "new" : "changed")
const linesOf = (content: string): string[] => content.replace(/\n$/, "").split("\n")

export function listFiles(terminal: Terminal, change: Change): string[] {
  const wide = Math.max(...change.files.map(file => file.path.length)), sizes = wide + 24 <= terminal.width()
  return change.files.map(file => {
    const kind = kindOf(file), size = sizes && typeof file.content === "string" && kind === "new" ? dim(`  ${count(linesOf(file.content).length, "line")}`) : ""
    return `${{ new: green, changed: yellow, removed: red }[kind](kind.padEnd(7))}  ${size ? file.path.padEnd(wide) : file.path}${size}`
  })
}

/** Every new file whole, and of a changed one the lines that differ. */
export function showFiles(terminal: Terminal, where: Where, change: Change): void {
  const root = parentOf(where)
  for (const file of change.files) {
    terminal.say()
    terminal.say(bold(file.path) + dim(`  ${kindOf(file)}`))
    if (file.content instanceof Uint8Array) { terminal.say(dim(`${file.content.length} bytes that are not text`), 4); continue }
    const after = file.content === null ? [] : linesOf(file.content)
    if (file.before === null) { terminal.say(after.join("\n"), 4); continue }
    const before = linesOf(readFileSync(join(root, file.path), "utf8"))
    let top = 0, end = 0
    while (top < Math.min(before.length, after.length) && before[top] === after[top]) top++
    while (end < Math.min(before.length, after.length) - top && before.at(-1 - end) === after.at(-1 - end)) end++
    for (const line of before.slice(top, before.length - end)) terminal.say(red(`- ${line}`), 4)
    for (const line of after.slice(top, after.length - end)) terminal.say(green(`+ ${line}`), 4)
  }
}

/** A value on one line. A list in a list is a command. */
export function brief(value: Value): string {
  if (value === null || value === "") return "none"
  if (Array.isArray(value)) return value.length ? value.map(item => (Array.isArray(item) ? lineOf(item as string[]) : brief(item))).join(", ") : "none"
  if (typeof value === "object") return Object.keys(value).length ? Object.entries(value).map(([name, item]) => `${name}: ${brief(item)}`).join(", ") : "none"
  return String(value)
}

export function originOf(origin: Origin): string {
  if (origin.chosen) return "chosen in the app"
  const at = place(origin)
  if (origin.layer === "daychain") return "Daychain itself"
  if (origin.layer === "import") return `${origin.alias}${at ? `, ${at}` : ""}`
  return origin.layer === "machine" ? `this machine${at ? `, ${at}` : ""}` : at || "this factory"
}

/** The protected values that wait for the owner. With `whole`, also what Daychain itself says in full. */
export function showAsks(terminal: Terminal, { asks }: Resolution, protections: Protections, whole: boolean): void {
  const several = new Set(asks.map(ask => ask.project).filter(Boolean)).size > 1, name = (ask: Ask): string => `${bold(protections[ask.key].label)}${ask.project && several ? dim(`  ${ask.project}`) : ""}`
  const empty = whole ? [] : asks.filter(ask => ask.why === "first" && ask.says.length === 1 && ask.says[0] === "none")
  for (const ask of asks) {
    if (empty.includes(ask)) continue
    const lines = whole && ask.why === "first" ? plainly(ask.after, "") : ask.says, title = name(ask), end = ask.followed ? "" : dim("  not followed yet")
    if (lines.length === 1 && Bun.stringWidth(`${title}: ${lines[0]}${end}`) + 2 <= terminal.width()) terminal.say(`${title}: ${lines[0]}${end}`)
    else {
      terminal.say(`${title}${end}`)
      for (const line of lines) terminal.say(line, 4)
    }
    if (ask.why !== "first") terminal.say(yellow(protections[ask.key].risk), 4)
  }
  if (!empty.length) return
  terminal.say("Nothing is set for these:")
  for (const ask of empty) terminal.say(name(ask), 4)
}
/** The repository that the tree is in. */
export const parentOf = (where: Where): string => (where.tree.endsWith("/.daychain") ? dirname(where.tree) : where.tree)
