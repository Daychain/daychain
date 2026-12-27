// What a person at a terminal does beside running commands: write a file, take
// one away, commit, and look closely at what came out. What a command printed
// and what lies in the place are read and compared the same way.

import { s } from "../../tools/schema.ts"
import { compareTexts, factsOf, jsonPart, leftOut, linesWith, partFrom, readable, type Text, visible, weighed } from "./output.ts"
import { changes, mostBytes, mostFileBytes, type Place } from "./place.ts"
import type { Answer, Keep, Quote, Tool } from "./surface.ts"

const mostEntries = 200
const shownErrors = 3000

/** What a run printed. `went` says where its output went instead, when nobody could read it. */
export type Printed = { output: Text | null; went: string; errors: Text }

export type Files = {
  tools: Tool[]
  /** Keeps what a run printed under its number, which counts from one. */
  printed(run: Printed): number
  /** The files that the tester wrote, and so what the product may only have read. */
  written(): string[]
  /** A command of the product has run, so any file may be its work from now on. */
  touched(): void
}

export function openFiles(place: Place, keep: Keep, quote: Quote): Files {
  const runs: Printed[] = []
  /** What this tester wrote itself, by its real path. Reading it back shows nothing about the product, unless that ran since. */
  const written = new Map<string, { name: string; sum: string; touched: boolean }>()
  /** What each file held when it was last read, and when it was last kept as proof. */
  const read = new Map<string, string>()
  const proven = new Map<string, string>()

  const write: Tool = {
    name: "write_file",
    description: "Writes a file in your place, as a person would with an editor, and makes the folders for it. It replaces what was there.",
    acts: true,
    prepares: true,
    schema: s.object({ path: s.text('In your place, for example "shop/prices.json".', 1000), content: s.text(undefined, 200_000, 0) }),
    async run(args) {
      const path = args["path"] as string
      const content = args["content"] as string
      const fault = pathFault(path)
      if (fault !== null) return no(fault)
      const done = await place.write(path, content)
      if ("refused" in done) return no(done.refused)
      const text = weighed(Buffer.from(content))
      written.set(done.path, { name: path, sum: text.sha256, touched: false })
      return { ok: true, text: `${plain(path)} is written: ${factsOf(text)}` }
    },
  }

  const change: Tool = {
    name: "change_file",
    description: "Takes away a file or folder in your place, or changes who may use it, as rm and chmod do.",
    acts: true,
    prepares: true,
    schema: s.object({ path: s.text('In your place, for example "shop/prices.json".', 1000), to: s.one(changes, "gone: it is taken away. closed: nobody may read it, write it or go into it. read_only: nobody may write to it. runnable: it may be started. normal: as a new file.") }),
    async run(args) {
      const path = args["path"] as string
      const to = args["to"] as (typeof changes)[number]
      const fault = pathFault(path)
      if (fault !== null) return no(fault)
      const done = await place.change(path, to)
      return "refused" in done ? no(done.refused) : { ok: true, text: `${plain(path)} is ${{ gone: "gone", closed: "closed to everybody", read_only: "only there to read", normal: "a normal file or folder again", runnable: "there to be started" }[to]}.` }
    },
  }

  const commit: Tool = {
    name: "commit_files",
    description: "Makes a folder of your place a Git repository when it is none, and commits everything in it. For a product that works in a repository or reads from one.",
    acts: true,
    prepares: true,
    schema: s.object({ folder: s.text("Left out: your place itself.", 1000), message: s.text(undefined, 200) }, []),
    async run(args) {
      const folder = (args["folder"] ?? ".") as string
      if (folder !== "." && pathFault(folder) !== null) return no(pathFault(folder)!)
      let commit = ""
      // The folder may bring settings and hooks along, which would run something.
      const as = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "commit.gpgSign=false", "-c", "user.name=Tester", "-c", "user.email=tester@example.invalid"]
      for (const words of [["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", (args["message"] ?? "What is there now") as string], ["rev-parse", "HEAD"]]) {
        const outcome = await place.run({ programs: [{ words: ["git", ...as, ...words], own: 0 }], folder, settings: ["GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_NOSYSTEM=1", "LC_ALL=C"], input: undefined, output: "shown", interrupt: null })
        if ("refused" in outcome) return no(outcome.refused)
        if ("lost" in outcome) return no("Git did not end.")
        const { ends, out, err } = outcome.ran
        if (ends[0]!.startsWith("missing")) return no("There is no Git in this computer.")
        commit = out === null ? "" : readable(out).trim()
        if (ends[0] !== "exit 0") return no(`Git could not do it.\n${quote("output", `${commit}\n${readable(err)}`.trim(), shownErrors)}`)
      }
      return { ok: true, text: `Everything in ${folder === "." ? "your place" : plain(folder)} is committed as ${commit}.` }
    },
  }

  /** The text that "output 3", "errors 3" or a path stands for. A file is kept as proof, because it is what the product left behind. */
  async function textOf(what: string): Promise<{ text: Text; about: string } | { answer: Answer }> {
    const [, which, number] = /^(output|errors) (\d+)$/.exec(what) ?? []
    if (which !== undefined) {
      const run = runs[Number(number) - 1]
      if (run === undefined) return { answer: no(`There is no run ${number}. There have been ${runs.length}.`) }
      const text = which === "output" ? run.output : run.errors
      return text === null ? { answer: no(`The output of run ${number} ${run.went}, so it is not here to be read.`) } : { text, about: leftOut(text) ?? "" }
    }
    const seen = await place.look(what)
    if (seen.kind === "link") return { answer: { ok: true, text: `That is a link which leads to no file in your place.\n${quote("link", seen.to, 1000)}` } }
    if (seen.kind === "folder") {
      const list = seen.entries.slice(0, mostEntries).map(({ name, bytes }) => (bytes === null ? name : `${name} (${bytes} bytes)`)).join("\n")
      await keep("command", "json", `What is in the folder ${what}`.slice(0, 200), JSON.stringify({ folder: seen.path, entries: seen.entries, wrote: names() }, null, 2), true, true)
      const count = seen.entries.length
      return { answer: { ok: true, text: `${what === "." ? "Your place" : JSON.stringify(what)} is a folder with ${count === 0 ? "nothing in it" : `${count} files and folders in it, with those further down`}.${count > mostEntries ? ` These are the first ${mostEntries}.` : ""}${count === 0 ? "" : `\n${quote("folder", list, 20_000)}`}` } }
    }
    if (seen.kind === "closed") return { answer: no("Its rights do not let you read it. change_file can change them.") }
    if (seen.kind !== "file") return { answer: seen.kind === "outside" ? no("That is not in your place. You can only read what is in it.") : { ok: true, text: seen.kind === "nothing" ? `There is nothing called ${JSON.stringify(what)} in your place.` : "That is neither a file nor a folder." } }
    const text = await place.read(seen)
    const mine = written.get(seen.path)
    const own = mine?.sum === text.sha256
    const before = read.get(seen.path)
    const about = own
      ? "It holds exactly what you wrote."
      : before === text.sha256
        ? "It is the same as when you last read it."
        : mine !== undefined
          ? "You wrote this file, and it has changed since."
          : before === undefined
            ? ""
            : "It has changed since you last read it."
    // The product may have written the very same, and that can be what was promised.
    if (!(own && !mine!.touched) && proven.get(seen.path) !== text.sha256) {
      await keep("command", "json", `The file ${what}`.slice(0, 200), JSON.stringify({ file: seen.path, bytes: text.bytes, sha256: text.sha256, wrote: names(), content: readable({ ...text, content: text.content.subarray(0, mostBytes) }) }, null, 2), true, true)
      proven.set(seen.path, text.sha256)
    }
    read.set(seen.path, text.sha256)
    return { text, about: [factsOf(text), about].filter(Boolean).join(" ") }
  }

  const look: Tool = {
    name: "read",
    description: "Reads on in something a command printed, or reads a file or a folder in your place. It shows one part at a time, counts lines and looks into JSON.",
    acts: false,
    schema: s.object(
      {
        what: s.text('"output 3" or "errors 3" for what run 3 printed. Otherwise a path in your place; "." is the place itself.', 1000),
        from: s.whole(0, mostFileBytes, "The character to start at. Every part says where the next one starts."),
        with_text: s.text("Shows only the lines that hold exactly this text, and how many there are.", 1000),
        json: s.text('Shows one part of a JSON text, for example items[0].name. "." is the whole, laid out in lines.', 1000),
      },
      ["what"],
    ),
    async run(args) {
      const what = args["what"] as string
      const from = (args["from"] ?? 0) as number
      const found = await textOf(what)
      if ("answer" in found) return found.answer
      const about = [`${what}:${found.about === "" ? "" : ` ${found.about}`}`]
      const facts = () => quote("facts", about.join("\n"), 4000)
      // One that is too large to be fetched.
      if (!found.text.whole && found.text.content.length === 0) return { ok: true, text: facts() }
      let text = visible(readable(found.text))
      if (args["json"] !== undefined) {
        const part = jsonPart(found.text, args["json"] as string)
        if ("fault" in part) return no(quote("json", part.fault, 1000))
        about.push(part.about)
        text = JSON.stringify(part.value, null, 2)
      }
      const wanted = args["with_text"] as string | undefined
      const { shown, about: which } = wanted === undefined ? partFrom(text, from) : linesWith(text, visible(wanted))
      about.push(which)
      return { ok: true, text: `${facts()}${shown === "" ? "" : `\n${quote("text", shown, shown.length * 4)}`}` }
    },
  }

  const compare: Tool = {
    name: "compare",
    description: "Says whether two outputs or files are the same to the last byte, and otherwise where they first differ.",
    acts: false,
    schema: s.object({ first: s.text('As for read: "output 3", "errors 3" or a path in your place.', 1000), second: s.text(undefined, 1000), first_lines: s.whole(1, 1_000_000, "Compares only so many lines from the start.") }, ["first", "second"]),
    async run(args) {
      const [first, second] = [await textOf(args["first"] as string), await textOf(args["second"] as string)]
      if ("answer" in first) return first.answer
      if ("answer" in second) return second.answer
      return { ok: true, text: quote("comparison", compareTexts(first.text, second.text, args["first_lines"] as number | undefined), 4000) }
    },
  }

  const names = () => [...written.values()].map(({ name }) => name)
  return {
    tools: [write, change, commit, look, compare],
    printed: (run) => runs.push(run),
    written: names,
    touched: () => written.forEach((file) => (file.touched = true)),
  }
}

export const no = (text: string): Answer => ({ ok: false, text })

/** A word as it can stand in a line of text, whatever it holds. */
export const plain = (word: string): string => (/^[\w./:=@%+-]+$/.test(word) ? word : JSON.stringify(word))

/** Why a path cannot be written to, or null. What Git keeps for itself could make it run something. */
export function pathFault(path: string): string | null {
  const parts = path.split("/")
  if (path.startsWith("/") || parts.some((part) => part === "" || part === "." || part === "..") || path.includes("\0")) return 'Name a path inside your place, such as "shop/prices.json", without "/" at the start or "..".'
  return parts.some((part) => part.toLowerCase() === ".git") ? "What Git keeps in .git cannot be written by hand. commit_files makes commits." : null
}
