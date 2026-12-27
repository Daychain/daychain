// The files of a project at a terminal: a folder, a file, and where words stand.

import type { WayContext } from "../../api/contract"
import type { Output } from "../../api/operations"
import { bold, dim } from "../../cli/src/terminal"

type Terminal = Pick<WayContext["terminal"], "say">
const short = (commit: string): string => commit.slice(0, 10)
const more = (next: string | null, terminal: Terminal): void => { if (next) { terminal.say(); terminal.say(dim(`There is more: add --after ${next}`)) } }

export function printFolder(terminal: Terminal, { items, next, commit }: Output<"projects.files">, size: (bytes: number) => string): void {
  if (!items.length) terminal.say("There is nothing in it.")
  const nameOf = ({ path, kind }: (typeof items)[number]): string => `${path.split("/").at(-1)}${kind === "folder" ? "/" : ""}`, wide = Math.min(48, Math.max(0, ...items.map(item => nameOf(item).length)))
  for (const item of items) {
    const about = item.kept ?? (item.kind === "link" ? `leads to ${item.to ?? "a place outside of the project"}` : item.kind === "repository" ? "another repository" : item.bytes === null ? "" : size(item.bytes))
    terminal.say(`${(item.kind === "folder" ? bold : String)(nameOf(item).padEnd(about ? wide : 0))}${about ? `  ${dim(about)}` : ""}`)
  }
  more(next, terminal)
  terminal.say(); terminal.say(dim(`At commit ${short(commit)}.`))
}
/** The lines as they are, so that they can be copied. What is said about them stands below. */
export function printFile(terminal: Terminal, { path, commit, text, from, next, lines }: Output<"projects.read">): void {
  for (const line of text.replace(/\n$/, "").split("\n")) terminal.say(line, 0)
  terminal.say(); terminal.say(dim(`${path} at commit ${short(commit)}, ${lines === 0 ? "with nothing in it" : from === 1 && next === null ? `${lines === 1 ? "one line" : `${lines} lines`}` : `lines ${from} to ${next === null ? lines : next - 1} of ${lines}`}.${next === null ? "" : ` The rest: add --from ${next}`}`))
}
export function printPlaces(terminal: Terminal, { items, next, commit, note }: Output<"projects.search">): void {
  if (!items.length) terminal.say("These words stand in no file that can be read here.")
  let file = ""
  for (const { path, line, text } of items) {
    if (path !== file) { if (file) terminal.say(); terminal.say(bold(path)); file = path }
    terminal.say(line === null ? dim("in its name") : `${dim(String(line).padStart(5))}  ${text}`, line === null ? 2 : 0)
  }
  if (note !== null) { terminal.say(); terminal.say(note) }
  more(next, terminal)
  terminal.say(); terminal.say(dim(`At commit ${short(commit)}.`))
}
