// The product's own commands, used from a terminal. The contract names them;
// the tester chooses arguments, never the program. Around them it has what a
// person has there: a folder of its own, files it writes and reads, and a few
// programs to join a command to. None of it is a shell, and none of it can open
// a file of the product.

import type { Computer } from "../../computer/contract.ts"
import { s } from "../../tools/schema.ts"
import { no, openFiles, pathFault, plain } from "./files.ts"
import { endsOf, factsOf, partLength, readable, type Text, visible } from "./output.ts"
import { commandSeconds, openPlace, type Order, outputs, type Program, type Ran } from "./place.ts"
import type { Keep, Quote, Surface, Tool } from "./surface.ts"

const shownErrors = 3000

/** For example { todo: ["node", "todo.js"] }: a tester runs "todo" and sees only that name. */
export type Commands = Record<string, string[]>

/** What a command may be joined to. They only change text, and here they cannot name a file. */
const filters: Record<string, RegExp> = {
  head: /^(-[nc] ?-?\d+|-\d+)?$/,
  tail: /^(-[nc] ?[+-]?\d+|-\d+)?$/,
  cat: /^(-[AbeEnstTv]+)?$/,
  wc: /^(-[clLmw]+)?$/,
  sort: /^(-[bdfghnru]+)? ?(-k ?\d+(,\d+)?)?$/,
  grep: /^(-[cEFhinovwx]+ ?)*$/,
}

/** These decide which program really runs, or have one read code. With them the tester would no longer be using the product. */
const switches =
  /^(PATH|SHELL|SHELLOPTS|BASH_\w+|ENV|IFS|(\w+_)?(EDITOR|VISUAL|PAGER|BROWSER|ASKPASS)|(LD|DYLD|GIT|NPM_CONFIG|BUN)_\w+|NODE_(OPTIONS|PATH|REPL_EXTERNAL_MODULE)|PYTHON(STARTUP|PATH|HOME|INSPECT|BREAKPOINT)|PERL5(LIB|OPT|DB)|RUBY(OPT|LIB)|_?JAVA(_TOOL)?_OPTIONS|JDK_JAVA_OPTIONS|RUSTC\w*|CARGO_BUILD_\w+|GOFLAGS|MAKEFLAGS)$/i
/** What people set in a terminal, whatever the product. */
const common = /^(HOME|LANG|LANGUAGE|LC_[A-Z]+|TZ|TERM|COLORTERM|COLUMNS|LINES|NO_COLOR|FORCE_COLOR|CLICOLOR|CLICOLOR_FORCE|CI|DEBUG|USER|TMPDIR|XDG_[A-Z]+_(HOME|DIR)|NODE_ENV)$/
const folders = /^(HOME|TMPDIR|XDG_\w+)$/

/** `about` is the behaviour as it was agreed. A setting it names may be set. */
export function openCli(computer: Computer, keep: Keep, quote: Quote, commands: Commands, about = ""): Surface {
  const names = Object.keys(commands)
  const place = openPlace(computer)
  const files = openFiles(place, keep, quote)

  const program = ([name = "", ...words]: string[]): Program | string => {
    if (Object.hasOwn(commands, name)) return { words: [...commands[name]!, ...words], own: commands[name]!.length }
    const allowed = Object.hasOwn(filters, name) ? filters[name] : undefined
    if (allowed === undefined) return `A command can only be joined to ${[...Object.keys(filters), ...names].join(", ")}.`
    if (name === "grep") {
      const wanted = words.at(-1)
      if (wanted === undefined || !allowed.test(words.slice(0, -1).join(" "))) return 'grep takes options such as "-i", "-c" or "-v" and then one pattern, last. It reads what the command before it prints, so it takes no file.'
      return { words: [name, ...words.slice(0, -1), "-e", wanted], own: 0 }
    }
    if (!allowed.test(words.join(" "))) return `${name} takes no ${JSON.stringify(words.join(" "))} here. It takes a few plain options, such as ["head", "-n", "5"], ["wc", "-l"] or ["sort", "-r"], and no file, because it reads what the command before it prints.`
    return { words: [name, ...words.join(" ").split(" ").filter(Boolean)], own: 0 }
  }

  const prefixes = names.map((name) => `${name.toUpperCase().replaceAll("-", "_")}_`)
  const given = new Set([...Object.keys(computer.recipe.env), ...computer.recipe.secrets])
  /** `line` is how the tester wrote it, because a real path has names in it that the product may have chosen. */
  async function setting(text: string): Promise<{ text: string; line: string } | { fault: string }> {
    const [, name = "", value] = /^([A-Za-z_]\w{0,99})(?:=([^]*))?$/.exec(text) ?? []
    if (name === "") return { fault: `${JSON.stringify(text.slice(0, 80))} is no setting. Write NAME=value, or NAME alone to take it away.` }
    const known = common.test(name) || prefixes.some((prefix) => name.startsWith(prefix)) || given.has(name) || new RegExp(`\\b${name}\\b`).test(about)
    if (!known || switches.test(name)) return { fault: `${name} cannot be set here. What can be: the usual ones such as HOME, LANG, LC_ALL, TZ, TERM, COLUMNS or NO_COLOR, those that begin with ${prefixes.join(" or ")}, and those that the behaviour names.` }
    const line = value === undefined ? name : `${name}=${value === "" ? "" : plain(value)}`
    if (!value || !folders.test(name)) return { text, line }
    const seen = await place.look(value)
    return seen.kind === "folder" ? { text: `${name}=${seen.path}`, line } : { fault: `${name} must be a folder in your place that is already there. Writing a file into it makes it.` }
  }

  const run: Tool = {
    name: "run_command",
    description: `Runs one of the product's commands to its end and shows what it printed. It runs in your own empty folder. There is no shell: every argument is passed exactly as given, and what a shell would do with >, | or $ has fields of its own here. After ${commandSeconds} seconds it is stopped. What a command leaves running in the background goes on until this check is over, also while you run the next one.`,
    acts: true,
    schema: s.object(
      {
        command: s.one(names),
        arguments: s.list(s.text(undefined, 8000, 0), 64, 'One item per argument, for example ["add", "two words"].'),
        input: s.text("Typed into the command, when it asks for something. Without it there is nothing to read. Only with the output terminal does it come from a terminal, one line at a time. Otherwise it is there from the start, as from a file.", 100_000, 0),
        folder: s.text('A folder in your place to run it in, for example "shop". Left out: your place itself.', 1000),
        in_product: s.flag("Runs it in the folder the product itself lies in. Only when the behaviour is about that folder, or the command says that it works nowhere else."),
        settings: s.list(s.text(undefined, 4000), 20, 'Environment settings for this one run, for example ["LANG=C", "NO_COLOR=1"]. A name alone takes a setting away.'),
        then: s.list(s.list(s.text(undefined, 1000, 0), 20, undefined, 1), 4, `Joined to it with a pipe, one after the other, each as a list of words: ${Object.keys(filters).join(", ")} or a command of the product. For example [["head", "-n", "5"]].`),
        output: s.one(outputs, "Where the output goes. terminal: to a terminal window, as when a person sits there and looks, with the errors among it. The others are never a terminal, so a product may ask nothing and show no colours there. shown: to a reader that takes its time, as when a script runs it. full_disk: to a file on a disk without room. closed_reader: to a reader that has gone already. slow_reader: to one that waits two seconds before it reads. not_writable: to something that cannot be written to. Left out: shown."),
        output_file: s.text("Writes the output to this file in your place instead, as > does.", 1000),
        press_ctrl_c_after: s.whole(1, commandSeconds - 10, "Seconds after which Ctrl-C is pressed, for a command that runs until it is stopped."),
      },
      ["command", "arguments"],
    ),
    async run(args) {
      const command = args["command"] as string
      const joined = (args["then"] ?? []) as string[][]
      const file = args["output_file"] as string | undefined
      const input = args["input"] as string | undefined
      const interrupt = (args["press_ctrl_c_after"] ?? null) as number | null
      if (args["in_product"] === true && args["folder"] !== undefined) return no("Give a folder or in_product, not both.")
      if (file !== undefined && args["output"] !== undefined) return no("Give output or output_file, not both.")
      if (file !== undefined && pathFault(file) !== null) return no(pathFault(file)!)
      const chain = [[command, ...(args["arguments"] as string[])], ...joined]
      const programs: Program[] = []
      for (const words of chain) {
        const one = program(words)
        if (typeof one === "string") return no(one)
        programs.push(one)
      }
      const settings: { text: string; line: string }[] = []
      for (const text of (args["settings"] ?? []) as string[]) {
        const one = await setting(text)
        if ("fault" in one) return no(one.fault)
        settings.push(one)
      }
      const output: Order["output"] = file === undefined ? ((args["output"] ?? "shown") as (typeof outputs)[number]) : { file }

      const line = [...settings.map((one) => one.line), chain.map((words) => words.map(plain).join(" ")).join(" | "), ...(file === undefined ? [] : [`> ${plain(file)}`])].join(" ")
      const folder = args["in_product"] === true ? null : ((args["folder"] as string | undefined) ?? ".")
      const outcome = await place.run({ programs, folder, settings: settings.map(({ text }) => text), input, output, interrupt })
      if ("refused" in outcome) return no(`It was not run. ${outcome.refused}`)

      const wrote = files.written()
      files.touched()
      const proof = (more: object) => JSON.stringify({ command: line, settings: settings.map(({ text }) => text), input: input ?? null, output: typeof output === "string" ? output : output.file, interrupt, wrote, ...more }, null, 2)
      if ("lost" in outcome) {
        const ended = outcome.timedOut ? `did not end within ${commandSeconds} seconds and was stopped` : outcome.lost === "" ? "was stopped" : `cannot be judged. ${outcome.lost.slice(0, -1)}`
        await keep("command", "json", `${line.slice(0, 200)} ${ended}`, proof({ exitCode: null, stdout: "", stderr: outcome.notes, truncated: false, timedOut: outcome.timedOut, ms: outcome.ms }), false)
        return { ok: false, text: `${line} ${ended}.${outcome.notes === "" ? "" : `\n${quote("output", outcome.notes, shownErrors)}`}` }
      }

      const { ran } = outcome
      const stdout = ran.out === null ? "" : readable(ran.out)
      const stderr = readable(ran.err)
      const went = file !== undefined ? `went to the file ${plain(file)}` : { shown: "", slow_reader: "", terminal: "", full_disk: "went to a full disk", closed_reader: "went to a reader that had gone", not_writable: "went to something that cannot be written to" }[output as (typeof outputs)[number]]
      const number = files.printed({ output: ran.out, went, errors: ran.err })
      const missing = ran.ends.some((end) => end.startsWith("missing"))
      const remarks = [
        endings(chain.map(([name]) => name!), ran),
        ran.late ? `It did not end ${ran.pressed ? "after Ctrl-C" : `within ${commandSeconds} seconds`} and was stopped.` : ran.pressed ? "Ctrl-C was pressed." : null,
        ran.closed ? "It went on waiting for something to be typed, so Ctrl-D was pressed." : null,
        ran.busy ? "Something it had started was still printing after that, and only the beginning of this was read." : null,
        ran.anew ? "Whatever earlier commands had left running was ended before this one, and not by the product." : null,
      ]
      const ended = remarks.filter((remark) => remark !== null).join(" ")
      const about = (text: Text) => ({ bytes: text.bytes, lines: text.lines, sha256: text.sha256 })
      await keep(
        "command", "json", `${line.slice(0, 200)}: ${ended.slice(0, 200)}`,
        proof({ folder: ran.folder, exitCode: codeOf(ran.ends[0]!), ends: ran.ends, stdout, stderr, all: { stdout: ran.out && about(ran.out), stderr: about(ran.err) }, stillPrinting: ran.busy, truncated: ran.out?.whole === false || !ran.err.whole, timedOut: ran.late, ms: ran.ms, ...(ran.notes === "" ? {} : { computer: ran.notes }) }),
        !ran.late && !missing,
      )

      const facts = [
        `Run ${number}: ${line}`,
        `In ${folder === null ? "the product's own folder" : folder === "." ? "your place" : plain(folder)}. ${ended}`,
        ran.out === null ? `Its output ${went}.` : `Output ${number}: ${factsOf(ran.out)}${ran.out.whole ? "" : " Run it with output_file to read more of it."}`,
        output === "terminal" ? "Its errors are among the output, as in every terminal." : `Errors ${number}: ${factsOf(ran.err)}`,
      ]
      const more = (what: string) => (from: number) => `read shows it: {"what": "${what} ${number}", "from": ${from}}`
      const shown = [
        `Folder: ${JSON.stringify(ran.folder)}`,
        `Output:\n${ran.out === null ? "(see above)" : endsOf(visible(stdout), partLength, more("output"))}`,
        ...(output === "terminal" ? [] : [`Error output:\n${endsOf(visible(stderr), shownErrors, more("errors"))}`]),
        ...(ran.notes === "" ? [] : [`From the computer it ran in:\n${ran.notes}`]),
      ].join("\n\n")
      const does = JSON.stringify([line, folder, input ?? "", output, interrupt])
      return { ok: !ran.late && !missing, does, refused: ran.ends[0]!.startsWith("exit") && ran.ends[0] !== "exit 0", text: `${facts.join("\n")}\n${quote("output", shown, shown.length * 4)}` }
    },
  }

  return {
    broken: () => null,
    troubles: () => [],
    restarted: async () => {},
    unsettled: async () => null,
    close: () => place.remove(),
    tools: [run, ...files.tools],
  }
}

/** As a shell shows it, which says 127 when there was nothing to start. */
const codeOf = (end: string): number => (end.startsWith("missing") ? 127 : Number(end.split(" ")[1]) + (end.startsWith("signal") ? 128 : 0))

const signals: Record<string, string> = { "2": "Ctrl-C", "6": "an abort", "9": "a kill", "11": "a crash", "13": "a reader that had gone", "15": "a request to stop" }

/** In a pipe each program ends for itself, and a shell shows only the last one unless it is told otherwise. */
function endings(names: string[], { ends }: Ran): string {
  const one = (end: string): string => (end.startsWith("missing") ? `could not be started, so it did nothing: ${end.slice(8)}` : end.startsWith("exit") ? `ended with exit code ${codeOf(end)}` : `was ended by ${signals[end.split(" ")[1]!] ?? `signal ${end.split(" ")[1]}`}, which a shell shows as exit code ${codeOf(end)}`)
  return ends.length === 1 ? `It ${one(ends[0]!)}.` : `${ends.map((end, index) => `${names[index]} ${one(end)}`).join("; ")}.`
}
