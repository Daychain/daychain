// What the service wants done to the factory as a whole, and what it hears back. It cannot do it itself: on a server that takes the administrator's
// rights, and on a computer the service is what is taken out and put back. So it writes down what it wants, as a file in the folder `asks` of the data
// folder. Whoever does it (asked/command.ts on a server, server/src/update/ on a computer) writes beside it how far it is, and how it ended. Both sides
// can be of different versions, because the program changes in between, so nothing here may change its meaning.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Copy } from "../backup/copies"
import { writeWhole } from "../update/files"

export type Word = "backup" | "open" | "remove" | "restore" | "update" | "back"
export type Ask = {
  v: 1
  id: string
  word: Word
  at: number
  /** Which copy. */
  backup?: string
  /** How many copies stay. */
  keep?: number
  /** Which version. Its program lies in the same folder under the name of the request with ".program". */
  version?: string
  /** What was in place when it was asked: with it the end is known, also when nobody was there to say it. */
  was?: { version: string; data: string | null }
  /** For the service alone, handed back as it was. */
  own?: unknown
}
/** `ended`: nobody works on it any more. `went`: it was begun and is as it was before. */
export type Said = { v: 1; says: string; part: number | null; ended: number | null; result: Record<string, unknown> | null; error: string | null; went?: "back" }

/** What the service of a server cannot see itself, because the copies and the way back are the administrator's. */
export type Known = { v: 1; backups: string; copies: Copy[]; wayBack: { version: string; at: number } | null }

export const ASK = /^[a-z0-9-]{1,40}$/
export const asksIn = (data: string): string => join(data, "asks")
const askFile = (data: string, id: string): string => join(asksIn(data), `${id}.json`)
const saidFile = (data: string, id: string): string => join(asksIn(data), `${id}.said`)
export const programFile = (data: string, id: string): string => join(asksIn(data), `${id}.program`)

export function readAsk(text: string): Ask | null {
  try {
    const ask = JSON.parse(text) as Ask
    return ask.v === 1 && ASK.test(ask.id) && ["backup", "open", "remove", "restore", "update", "back"].includes(ask.word) ? ask : null
  } catch { return null }
}
const textOf = (file: string): string | null => { try { return readFileSync(file, "utf8") } catch { return null } }

/** The oldest first. */
export function readAsks(data: string): Ask[] {
  const folder = asksIn(data)
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter(name => name.endsWith(".json")).flatMap(name => { const ask = readAsk(textOf(join(folder, name)) ?? ""); return ask && `${ask.id}.json` === name ? [ask] : [] }).sort((a, b) => a.at - b.at)
}
export const said = (data: string, id: string): Said | null => { try { const found = JSON.parse(textOf(saidFile(data, id)) ?? "null") as Said | null; return found?.v === 1 ? found : null } catch { return null } }
const knownFile = (data: string): string => join(asksIn(data), "known")
export const known = (data: string): Known | null => { try { const found = JSON.parse(textOf(knownFile(data)) ?? "null") as Known | null; return found?.v === 1 ? found : null } catch { return null } }
export const writeKnown = (data: string, known: Known): void => writeWhole(knownFile(data), JSON.stringify(known))
export function writeAsk(data: string, ask: Ask): Ask {
  mkdirSync(asksIn(data), { recursive: true, mode: 0o700 })
  writeWhole(askFile(data, ask.id), JSON.stringify(ask))
  return ask
}
export const writeSaid = (data: string, id: string, said: Said): void => writeWhole(saidFile(data, id), JSON.stringify(said))
export function dropAsk(data: string, id: string): void { for (const file of [askFile(data, id), saidFile(data, id), programFile(data, id)]) rmSync(file, { force: true }) }
/** Whether it changes the program or the data that the service runs with. */
export const changes = (word: Word): boolean => word === "restore" || word === "update" || word === "back"
