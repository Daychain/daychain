// Starts the process of the factory's user that works on its data (backup/work.ts), and speaks with it.

import { join } from "node:path"
import type { Places } from "../contract"
import type { Built } from "../restore/build"
import type { Tried } from "../restore/try"

type Write = (send: (bytes: Uint8Array) => Promise<void>) => Promise<void>
export type Hands = {
  /** Does one thing and gives what it says. Throws its sentence. */
  do<T = unknown>(word: string, ...args: string[]): Promise<T>
  /** The files of a backup as they come. `whole` rejects when the other side ended badly. */
  pack(): { parcel: AsyncIterable<Uint8Array>; whole: Promise<unknown> }
  /** Builds a new data folder from what `write` sends. */
  build(write: Write): Promise<Built & { name: string }>
  /** Puts it together the same way, opens everything, and throws it away. */
  try(write: Write): Promise<Tried>
}

/** The number of the command that a helper works for. */
export const FOR = "DAYCHAIN_FOR"

/** How this program is started again: a compiled one is itself, from the sources it is Bun with program.ts. */
export const itself = (): string[] => (import.meta.dir.startsWith("/$bunfs") ? [process.execPath] : [process.execPath, join(import.meta.dir, "..", "program.ts")])

/** `program` other than this one: some work is only right when the factory's own version does it. */
export function handsBy(where: Places, program: string[] = itself()): Hands {
  // `detached`: Ctrl+C and a closed terminal reach only this command, which decides what then happens to the factory.
  const start = <In extends "pipe" | "ignore">(word: string, args: string[], stdin: In) => Bun.spawn([...asFactory(where), ...program, "server:data", word, where.data, ...args], { cwd: "/", env: { ...environment(where), [FOR]: String(process.pid) }, stdin, stdout: "pipe", stderr: "pipe", detached: true })
  const ended = async (child: { exited: Promise<number>; stderr: ReadableStream<Uint8Array> }): Promise<void> => {
    const [code, said] = await Promise.all([child.exited, new Response(child.stderr).text()])
    if (code) throw new Error(said.replace(/\p{Cc}+/gu, " ").trim().slice(0, 2_000) || "The factory's data could not be worked on: its process was ended.")
    // Something that is no reason to stop, for whoever reads the log.
    if (said.trim()) console.error(said.trim())
  }
  async function sent<T>(word: string, write: Write): Promise<T> {
    const child = start(word, [], "pipe"), said = new Response(child.stdout).text(), whole = ended(child)
    whole.catch(() => {})
    let gone = false
    const send = async (bytes: Uint8Array): Promise<void> => { try { child.stdin.write(bytes); await child.stdin.flush() } catch (error) { gone = true; throw error } }
    try {
      await write(send)
      await child.stdin.end()
    } catch (error) {
      // Without the last line it throws everything away.
      try { await child.stdin.end() } catch { /* It is gone already. */ }
      const its = await whole.then(() => null, (reason: Error) => reason)
      throw (gone && its) || error
    }
    await whole
    return JSON.parse(await said) as T
  }
  return {
    async do<T>(word: string, ...args: string[]) {
      const child = start(word, args, "ignore"), [said] = await Promise.all([new Response(child.stdout).text(), ended(child)])
      return JSON.parse(said) as T
    },
    pack() {
      const child = start("pack", [], "ignore"), whole = ended(child)
      whole.catch(() => {})
      return { parcel: child.stdout, whole }
    },
    build: write => sent<Built & { name: string }>("build", write),
    try: write => sent<Tried>("try", write),
  }
}

/** Runs a program as the factory's user: no rights of the administrator, and gone when this command is killed. */
export const asFactory = (where: Places): string[] => (process.getuid?.() === 0 ? ["/usr/bin/setpriv", `--reuid=${where.user}`, `--regid=${where.user}`, "--init-groups", "--no-new-privs", "--pdeathsig=KILL", "--"] : [])
export const environment = (where: Places): Record<string, string> => ({ PATH: process.getuid?.() === 0 ? "/usr/local/bin:/usr/bin:/bin" : process.env["PATH"] ?? "/usr/bin:/bin", HOME: join(where.data, "home"), LC_ALL: "C" })
