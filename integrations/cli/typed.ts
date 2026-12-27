// What a person types at the terminal itself, and not on standard input: that can be a pipe from another program. An agent that runs commands has
// mostly no terminal at all, and one that made itself a terminal does not know the word.

import { closeSync, openSync, readSync, writeSync } from "node:fs"
import { isatty, ReadStream } from "node:tty"
import { visible } from "../../cli/src/terminal"
import { Stopped } from "../../cli/src/ask"

export type Typed = {
  /** What was typed, or null when the terminal was closed. `hidden`: nothing of it is shown, not even how long it is. */
  line(prompt: string, o?: { hidden?: boolean }): Promise<string | null>
  close(): void
}

/** Null when there is no terminal. */
export function openTyped(path = "/dev/tty"): Typed | null {
  let at: number
  try { at = openSync(path, "r+") } catch { return null }
  if (!isatty(at)) { closeSync(at); return null }
  // Only for the way in which the keys arrive. It is never read from: a stream goes on reading when the question is over, takes the first key of
  // the next one, and keeps the program from ending.
  const mode = new ReadStream(at), letters = Buffer.alloc(4_096), restore = (): void => { try { mode.setRawMode(false) } catch {} }
  process.on("exit", restore)
  /** Waits for keys and for nothing else. Null when the window was closed. */
  const read = (): Buffer | null => { try { const got = readSync(at, letters, 0, letters.length, null); return got ? Buffer.from(letters.subarray(0, got)) : null } catch { return null } }
  return {
    async line(prompt, { hidden = false } = {}) {
      const decoder = new TextDecoder(), typed: string[] = []
      let escape = false
      // First hidden, then asked: whoever pastes the moment the question is there would see it otherwise.
      mode.setRawMode(true)
      try {
        writeSync(at, visible(prompt))
        for (;;) {
          const bytes = read()
          if (!bytes) return null
          for (const letter of decoder.decode(bytes, { stream: true })) {
            // Arrow keys and the like: everything up to the letter that ends them.
            if (escape) { if (/[A-Za-z~]/.test(letter)) escape = false; continue }
            if (letter === "\r" || letter === "\n") return typed.join("")
            if (letter === "\x03") throw new Stopped("Stopped. Nothing was decided.")
            if (letter === "\x04") { if (!typed.length) return null; continue }
            if (letter === "\x1b") { escape = true; continue }
            if (letter === "\x15") { if (!hidden) writeSync(at, "\b \b".repeat(typed.length)); typed.length = 0; continue }
            if (letter === "\x7f" || letter === "\b") { if (typed.pop() !== undefined && !hidden) writeSync(at, "\b \b"); continue }
            if (letter < " ") continue
            typed.push(letter)
            if (!hidden) writeSync(at, letter)
          }
        }
      } finally { restore(); try { writeSync(at, "\r\n") } catch {} }
    },
    close() { process.off("exit", restore); restore(); mode.destroy() },
  }
}
