// A small terminal for tests: it runs a program in a real pseudo-terminal, types,
// and keeps what a person would see, so that a line drawn in the wrong place is
// noticed. It knows the few movements that the command uses.

import { stripVTControlCharacters } from "node:util"

export type Screen = {
  /** Everything ever written. */
  raw(): string
  /** What is on the screen now, with what scrolled away above it. */
  text(): string
  type(keys: string): void
  /** Waits until this is on the screen and nothing more is being written. */
  see(text: string | RegExp): Promise<string>
  hangUp(): void
  /** As a terminal does for Ctrl+C, when the program has not asked for the keys themselves. */
  interrupt(): void
  resize(columns: number, rows: number): void
  exit: Promise<number>
}
export const keys = { up: "\x1b[A", down: "\x1b[B", left: "\x1b[D", enter: "\r", escape: "\x1b", interrupt: "\x03", backspace: "\x7f", lineStart: "\x01", clearLine: "\x15" }

export function open(command: string[], options: { cwd: string; env: Record<string, string>; columns?: number; rows?: number }): Screen {
  let raw = "", { columns = 80, rows = 30 } = options
  const decoder = new TextDecoder()
  const terminal = new Bun.Terminal({ cols: columns, rows, data(_terminal, bytes) { raw += decoder.decode(bytes, { stream: true }) } })
  const child = Bun.spawn(command, { cwd: options.cwd, env: { TERM: "xterm-256color", PATH: process.env["PATH"]!, ...options.env }, terminal })
  const text = (): string => paint(raw, columns).join("\n")
  return {
    raw: () => raw, text,
    type: typed => void terminal.write(typed),
    async see(wanted) {
      for (const end = performance.now() + 8_000; performance.now() < end; await Bun.sleep(5)) {
        if (!(typeof wanted === "string" ? text().includes(wanted) : wanted.test(text()))) continue
        // A question reaches the terminal in several parts. On a busy machine the first is there well before the last.
        for (let before = -1; before !== raw.length; await Bun.sleep(40)) before = raw.length
        return text()
      }
      child.kill()
      throw new Error(`This never came: ${wanted}\n${text()}`)
    },
    /** The window is closed. */
    hangUp: () => terminal.close(),
    interrupt: () => child.kill("SIGINT"),
    resize(newColumns, newRows) { columns = newColumns; rows = newRows; terminal.resize(columns, rows); child.kill("SIGWINCH") },
    // The last bytes can reach this end after the program has ended: closed at once, a busy machine loses them.
    exit: child.exited.then(async code => {
      for (let before = -1; before !== raw.length; await Bun.sleep(40)) before = raw.length
      terminal.close()
      return code
    }),
  }
}

/** The lines on a screen of this width after everything in `raw` was written to it. */
function paint(raw: string, columns: number): string[] {
  const lines: string[][] = [[]]
  let row = 0, column = 0
  const down = (): void => { row++; while (lines.length <= row) lines.push([]) }
  for (const [part, , count = "", action] of raw.matchAll(/\x1b\[(\??)([\d;]*)([A-Za-z])|[^\x1b]|\x1b/gu)) {
    if (action === undefined) {
      if (part === "\n") down()
      else if (part === "\r") column = 0
      else {
        const width = Bun.stringWidth(part), line = lines[row]!
        if (width === 0) { line[line.length - 1] += part; continue }
        if (column + width > columns) { column = 0; down() }
        for (let cell = 0; cell < width; cell++) lines[row]![column++] = cell ? "" : part
      }
      continue
    }
    const times = Number(count || 1)
    if (action === "A") row = Math.max(0, row - times)
    if (action === "B") row += times
    if (action === "C") column += times
    if (action === "J") { lines[row]!.length = Math.min(lines[row]!.length, column); lines.length = row + 1 }
    if (action === "K") lines[row]!.length = Math.min(lines[row]!.length, column)
  }
  return lines.map(line => stripVTControlCharacters(Array.from(line, character => character ?? " ").join("")).trimEnd())
}
