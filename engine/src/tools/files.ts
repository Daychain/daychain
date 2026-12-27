// Reading, searching and changing files inside a Computer. Nothing here touches
// the host's files.

import { posix } from "node:path"
import type { Computer, Grant, ToolContext, ToolResult } from "../contract.ts"
import { guards, matches } from "../core/globs.ts"
import { look, type Place } from "./place.ts"
import { middleOut } from "../text.ts"
import { bad, Denied, good } from "./result.ts"
import { s } from "./schema.ts"
import type { FactoryTool } from "./server.ts"

const mostFileBytes = 2_000_000
const mostReadChars = 40_000
const mostHits = 200

/** Changes to these decide how the product is built and judged, so no session may make them. */
const alwaysLocked = [".git", ".daychain"]

const skipFolders = `\\( -name .git -o -name node_modules \\) -prune -o -type f`
export const textScript = `f=$1; shift; find "$f" ${skipFolders} -size -4096k -exec grep -nH "$@" -- {} + | LC_ALL=C cut -c1-400 | head -n 1000`
export const namesScript = `find "$1" ${skipFolders} -print 2>/dev/null | head -n 20000`

export type FileDeps = { changed(attempt: number, path: string): void }

export function fileTools(deps: FileDeps): FactoryTool[] {
  const seesSource = (grant: Grant) => grant.source
  const mayWrite = (grant: Grant) => grant.source && grant.write.length > 0
  const path = s.text("Path inside the project, for example \"src/index.ts\".", 1000)
  return [
    {
      name: "read",
      hint: "Read a text file, or part of it. Each line starts with its number and a tab, which are not part of the file.",
      schema: s.object({ path, from: s.whole(1, 10_000_000, "First line. Default 1."), lines: s.whole(1, 2000, "How many lines. Default 500.") }, ["path"]),
      effect: "read",
      shownTo: seesSource,
      run: (ctx, args) => read(files(ctx), args as { path: string; from?: number; lines?: number }),
    },
    {
      name: "search",
      hint: "Search the project. Give \"text\" to find lines in files, or \"name\" to list files. Skips node_modules and .git.",
      schema: s.object(
        {
          text: s.text("Text to find. Exact unless \"pattern\" is true.", 500),
          pattern: s.flag("Treat \"text\" as an extended regular expression."),
          anyCase: s.flag("Ignore upper and lower case in \"text\"."),
          name: s.text("Part of a path, or a glob such as \"src/**/*.ts\". With \"text\" it limits which files are shown.", 300),
          path: s.text("Folder or file to look in. Default the whole project.", 1000),
        },
        [],
      ),
      effect: "read",
      shownTo: seesSource,
      run: (ctx, args) => search(files(ctx), args as SearchArgs),
    },
    {
      name: "edit",
      hint: "Replace exact text in a file. The old text must occur exactly once, unless \"all\" is true.",
      schema: s.object({ path, old: s.text("The exact text to replace, without line numbers.", 200_000, 0), new: s.text("The text to put in its place.", 200_000, 0), all: s.flag("Replace every occurrence.") }, ["path", "old", "new"]),
      effect: "write",
      shownTo: mayWrite,
      run: (ctx, args) => edit(ctx, deps, args as { path: string; old: string; new: string; all?: boolean }),
    },
    {
      name: "write",
      hint: "Create a file or replace all of its content. For a small change use edit.",
      schema: s.object({ path, content: s.text("The whole file.", 1_000_000, 0) }),
      effect: "write",
      shownTo: mayWrite,
      run: (ctx, args) => write(ctx, deps, args as { path: string; content: string }),
    },
  ]
}

function files(ctx: ToolContext): Computer {
  if (!ctx.grant.source) throw new Denied("This session may not see the source.")
  if (ctx.computer === null) throw new Denied("This session has no computer to work in.")
  return ctx.computer
}

async function read(computer: Computer, { path, from = 1, lines = 500 }: { path: string; from?: number; lines?: number }): Promise<ToolResult> {
  const place = await look(computer, path)
  const text = await textOf(computer, place)
  if (typeof text !== "string") return text
  const all = text.split("\n")
  if (all.at(-1) === "") all.pop()
  if (all.length === 0) return good("[the file is empty]")
  if (from > all.length) return bad(`${place.path} has only ${all.length} lines.`)
  const out: string[] = []
  let size = 0
  let at = from - 1
  for (; at < Math.min(all.length, from - 1 + lines) && size < mostReadChars; at++) {
    const line = `${at + 1}\t${middleOut(all[at]!, 4000)}`
    out.push(line)
    size += line.length
  }
  return good(out.join("\n"), at < all.length ? `read ${JSON.stringify({ path: place.path, from: at + 1 })} for the rest (${all.length} lines in all)` : null)
}

type SearchArgs = { text?: string; pattern?: boolean; anyCase?: boolean; name?: string; path?: string }

async function search(computer: Computer, { text, pattern = false, anyCase = false, name, path = "." }: SearchArgs): Promise<ToolResult> {
  if (text === undefined && name === undefined) return bad("Give \"text\" to search in files or \"name\" to list files.")
  if (text?.includes("\n")) return bad("\"text\" may not span lines. Search for one of them.")
  const place = await look(computer, path)
  if (place.kind !== "folder" && place.kind !== "file") return bad(`${path} does not exist.`)
  // The project folder itself, so that results can be shown relative to it.
  const root = place.path === "" ? place.real : place.real.slice(0, place.real.length - place.path.length - 1)
  const command =
    text === undefined ? ["sh", "-c", namesScript, "search", place.real] : ["sh", "-c", textScript, "search", place.real, pattern ? "-E" : "-F", ...(anyCase ? ["-i"] : []), "-e", text]
  const found = await computer.exec(command, { timeoutMs: 30_000 })
  if (found.timedOut) return bad("The search took too long. Limit it with \"path\".")
  const wanted = name === undefined ? () => true : byName(name)
  const hits = found.stdout
    .split("\n")
    .filter((line) => line.startsWith(`${root}/`))
    .map((line) => line.slice(root.length + 1))
    // Binary files give a line without a number, which is left out here.
    .filter((line) => (text === undefined ? wanted(line) : /^[^:]+:\d+:/.test(line) && wanted(line.slice(0, line.indexOf(":")))))
    .sort((a, b) => (text === undefined ? a.localeCompare(b) : 0))
  if (hits.length === 0) return good(pattern && found.stderr !== "" ? `Nothing found. The search also said: ${middleOut(found.stderr.split("\n")[0]!, 300)}` : "Nothing found.")
  const cut = hits.length > mostHits || found.truncated
  return good(hits.slice(0, mostHits).join("\n"), cut ? "there are more results; narrow the search with \"path\" or \"name\"" : null)
}

function byName(name: string): (path: string) => boolean {
  if (!/[*?[{]/.test(name)) return (path) => path.toLowerCase().includes(name.toLowerCase())
  const glob = new Bun.Glob(name)
  return (path) => glob.match(path) || (!name.includes("/") && glob.match(posix.basename(path)))
}

async function edit(ctx: ToolContext, deps: FileDeps, { path, old, new: next, all = false }: { path: string; old: string; new: string; all?: boolean }): Promise<ToolResult> {
  const computer = files(ctx)
  const place = await writable(ctx.grant, computer, path)
  if (old === "") return bad("\"old\" is empty. Use write to create a file.")
  const zero = zeroByte(next)
  if (zero !== null) return zero
  if (old === next) return bad("\"old\" and \"new\" are the same, so nothing would change.")
  const text = await textOf(computer, place)
  if (typeof text !== "string") return text
  const parts = text.split(old)
  const count = parts.length - 1
  if (count === 0) return bad(`That text is not in ${place.path}. Read the file again and copy the text exactly, without line numbers.`)
  if (count > 1 && !all) return bad(`That text occurs ${count} times in ${place.path}. Include more of the lines around it, or set "all" to true.`)
  await computer.writeFile(place.real, parts.join(next))
  deps.changed(ctx.grant.attempt, place.path)
  return good(`Changed ${count === 1 ? "1 place" : `${count} places`} in ${place.path}, from line ${parts[0]!.split("\n").length}.`)
}

async function write(ctx: ToolContext, deps: FileDeps, { path, content }: { path: string; content: string }): Promise<ToolResult> {
  const computer = files(ctx)
  const place = await writable(ctx.grant, computer, path)
  const zero = zeroByte(content)
  if (zero !== null) return zero
  if (place.kind === "folder" || place.kind === "other") return bad(`${place.path || path} cannot be written as a file.`)
  if (place.kind === "missing") {
    const made = await computer.exec(["mkdir", "-p", "--", posix.dirname(place.real)], { timeoutMs: 20_000 })
    if (made.exitCode !== 0) return bad(`The folder for ${place.path} could not be made.`)
  }
  await computer.writeFile(place.real, content)
  deps.changed(ctx.grant.attempt, place.path)
  return good(`${place.kind === "missing" ? "Created" : "Replaced"} ${place.path}.`)
}

/** Checks the real target, so a link inside the allowed folders cannot lead out of them. */
async function writable(grant: Grant, computer: Computer, asked: string): Promise<Place> {
  const place = await look(computer, asked)
  // A denied folder covers what is in it, whether or not its glob says so, and in any spelling the file system takes for the same.
  if (guards([...alwaysLocked, ...grant.deny].flatMap((glob) => [glob, `${glob}/**`]), place.path)) throw new Denied(`${place.path || asked} may not be changed in this task.`)
  if (!matches(place.path, grant.write)) throw new Denied(`${place.path || asked} is not one of the files this task may change. Allowed: ${grant.write.join(", ") || "none"}.`)
  return place
}

/** A single zero byte makes git treat a whole file as binary, and then nobody can review it. */
const zeroByte = (text: string) => (text.includes("\0") ? bad("The text holds a zero byte, which no text file may have. Write it as an escape of the language, such as \\0.") : null)

async function textOf(computer: Computer, place: Place): Promise<string | ToolResult> {
  if (place.kind === "missing") return bad(`${place.path} does not exist.`)
  if (place.kind === "folder") return bad(`${place.path || "."} is a folder. Use search with "name" to list files.`)
  if (place.kind === "other") return bad(`${place.path} is not an ordinary file.`)
  if (place.size > mostFileBytes) return bad(`${place.path} is too large to open (${place.size} bytes). Use search to find the part you need.`)
  const bytes = await computer.readFile(place.real, mostFileBytes)
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
    if (!text.includes("\0")) return text
  } catch {
    // Not UTF-8: answered below, because editing it as text would damage it.
  }
  return bad(`${place.path} is not a text file.`)
}
