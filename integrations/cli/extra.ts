// Commands that are no operation of a factory: they join other programs to it. They stand here because each of them is
// started by another program and not by a person, except `connect` and `watch`.

import { Readable } from "node:stream"
import type { WayCommand, WayContext } from "../../api/contract"
import { mcp } from "../src/mcp"
import { version } from "../src/package"
import { glance, look, sessionStart, watch, type Session } from "../src/session"
import { usage } from "../src/trouble"
import { word } from "./calls"
import { connectCommand } from "./connect"

const who = { as: { takes: "<program>", about: "The name under which this program was let in" }, at: { takes: "<factory>", about: "Which factory of your list" } }
const sessionOf = (c: WayContext): Session => ({ env: c.env, folder: c.folder, as: word(c, "as") ?? null, at: word(c, "at") ?? null })

/** Ends when the program that started this one is gone, or does not listen any more. */
function untilGone(c: WayContext): { signal: AbortSignal; end(): void } {
  const stop = new AbortController(), parent = process.ppid, end = (): void => stop.abort()
  const look = setInterval(() => { if (process.ppid !== parent) end() }, 5_000)
  look.unref()
  process.on("SIGTERM", end).on("SIGINT", end).on("SIGHUP", end)
  c.terminal.stdout.on("error", end)
  return { signal: stop.signal, end() { clearInterval(look); process.off("SIGTERM", end).off("SIGINT", end).off("SIGHUP", end); c.terminal.stdout.off("error", end) } }
}

export const extraCommands: WayCommand[] = [
  connectCommand,
  {
    name: "mcp", takes: "", about: "The tools for agents, over standard input and output", more: "Agent programs start this by themselves. daychain connect puts it into their settings.", options: who, examples: ["daychain mcp --as my-agent"],
    async run(c) {
      if (c.terminal.stdin.isTTY) throw usage("This command is started by an agent program, which talks to it over standard input.", "daychain connect sets that up for the programs on this computer.")
      const { signal, end } = untilGone(c), s = sessionOf(c)
      try { await mcp({ ...s, version }, { input: Readable.toWeb(c.terminal.stdin) as unknown as ReadableStream<Uint8Array>, write: line => void c.terminal.stdout.write(`${line}\n`), signal }) } finally { end() }
      return { data: {} }
    },
  },
  {
    name: "watch", takes: "", about: "Say when the factory needs you or has finished something", more: "One line for each thing, until you stop it. It says what it is and its number, and no text of anybody.", options: { ...who, lines: { about: "For other programs: end together with the one that started it" } }, examples: ["daychain watch"],
    async run(c) {
      const { signal, end } = untilGone(c)
      try { await watch(sessionOf(c), { signal, tell(line, event) { if (c.flags.json) c.terminal.stdout.write(`${JSON.stringify(event)}\n`); else if (c.options["lines"]) c.terminal.stdout.write(`${line}\n`); else c.terminal.say(line) } }) } finally { end() }
      return { data: {} }
    },
  },
  {
    name: "hook", takes: "<event>", about: "One line for the beginning of an agent's session, when something waits", more: "Agent programs start this by themselves. It takes at most two seconds, says nothing when nothing waits, and never ends with an error.", options: who, examples: ["daychain hook session-start --as claude-code"],
    async run(c) {
      const line = c.args[0] === "session-start" ? await sessionStart(sessionOf(c)) : null
      if (line && !c.flags.json) c.terminal.stdout.write(`${line}\n`)
      return { data: { line } }
    },
  },
  {
    name: "statusline", takes: "", about: "One line with what runs, what waits and what it cost today", more: "For the line at the bottom of a terminal or an agent program. It shows what was last known and asks the factory in the background.", options: { ...who, refresh: { about: "Ask the factory now and keep the answer" } }, examples: ["daychain statusline"],
    async run(c) {
      const s = sessionOf(c)
      if (c.options["refresh"]) { await look(s).catch(() => {}); return { data: {} } }
      const { line, old } = await glance(s).catch(() => ({ line: "", old: false }))
      if (!c.flags.json) c.terminal.stdout.write(`${line}\n`)
      // Its own process, so that the line is there at once.
      if (old) Bun.spawn([process.execPath, ...(/\.[cm]?[jt]s$/.test(process.argv[1] ?? "") && !process.argv[1]!.startsWith("/$bunfs") ? [process.argv[1]!] : []), "statusline", "--refresh", ...(s.as ? ["--as", s.as] : []), ...(s.at ? ["--at", s.at] : [])], { cwd: c.folder, env: c.env as Record<string, string>, stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true }).unref()
      return { data: { line, old } }
    },
  },
]
