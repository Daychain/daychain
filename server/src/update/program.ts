// How this very program is started again: as itself when it is one file, and with Bun when it runs from the sources.

import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Places } from "../../../linux/src/contract"
import { flush } from "../../../linux/src/update/files"
import { programOf } from "../../../linux/src/update/programs"

/** One file with everything in it. Only such a program can be replaced by a newer one. */
export const isWhole = (): boolean => import.meta.dir.startsWith("/$bunfs")
export const itself = (): string[] => (isWhole() ? [process.execPath] : [process.execPath, ...process.execArgv, Bun.main])

/** What every database here says when it holds more than this version knows. Then this version must not work with any of them. */
export const ofNewer = (error: unknown): boolean => error instanceof Error && /\bw(as|ere) written by a newer /.test(error.message)

/** The pages of the app, when this program carries them: cli/src/program.ts says how to lay them out in a folder. */
export const carried: { pages: (() => Promise<string>) | null } = { pages: null }

/** What another version is started with: its own pages, and not those that belong to this one. */
export const withoutPages = (words: string[]): string[] => { const at = words.indexOf("--app"); return at < 0 ? words : [...words.slice(0, at), ...words.slice(at + 2)] }

/** Puts this program beside the ones that updates bring, so that there is something to go back to. */
export function keepOwn(where: Places, version: string): void {
  const own = programOf(where, version), folder = dirname(own), half = join(where.program, "own.partial")
  if (existsSync(own)) return
  rmSync(half, { recursive: true, force: true })
  mkdirSync(half, { recursive: true, mode: 0o755 })
  copyFileSync(process.execPath, join(half, "daychain"))
  chmodSync(join(half, "daychain"), 0o755)
  flush(join(half, "daychain"))
  mkdirSync(dirname(folder), { recursive: true, mode: 0o755 })
  rmSync(folder, { recursive: true, force: true })
  renameSync(half, folder)
  flush(dirname(folder))
}
