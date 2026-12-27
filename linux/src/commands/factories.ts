// Which factories are on this server, and which one a command is about.

import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { factoriesHere, readCard } from "../bridge/door"
import { FACTORY_NAME, places, type Places, type ServerCard, type ServerContext } from "../contract"
import { Stop } from "./entry"
import type { Machine } from "./machine"

export type Factory = { card: ServerCard; where: Places }

export const allFactories = (server: Machine): Factory[] => factoriesHere(server.root).map((card) => ({ card, where: places(card.short, server.root) }))

/** A factory that was taken off the server and left its data: server:uninstall puts this note beside what was chosen at its setup. */
export const removedNote = (where: Places): string => join(where.admin, "removed")
export const isOff = (server: Machine, short: string): boolean => existsSync(removedNote(places(short, server.root))) && !readCard(short, server.root)

/** Short names of factories that have their folder and no card that can be read: the setup did not get that far, or the file is damaged. */
export function withoutCard(server: Machine): string[] {
  let names: string[]
  try { names = readdirSync(dirname(places("a", server.root).settings)) } catch { return [] }
  return names.filter(name => FACTORY_NAME.test(name) && !readCard(name, server.root) && !isOff(server, name)).sort()
}
export const mend = (short: string): string => `The setup of the factory "${short}" is not finished, or its card is damaged. This puts it right and keeps its data: sudo daychain server:install --factory ${short}`

/** The one that --factory names, or the only one there is. */
export function theFactory(context: ServerContext, server: Machine): Factory {
  const short = context.flags.factory, all = allFactories(server), unfinished = withoutCard(server)
  if (short !== undefined) {
    const card = FACTORY_NAME.test(short) ? readCard(short, server.root) : null
    if (card) return { card, where: places(short, server.root) }
    if (unfinished.includes(short)) throw new Stop(mend(short), 1)
    throw new Stop(`There is no factory "${short}" on this server.${all.length ? ` There is ${names(all)}.` : ""}`, 2)
  }
  const [one, ...more] = all
  if (!one && unfinished[0]) throw new Stop(mend(unfinished[0]), 1)
  if (!one) throw new Stop("There is no factory on this server yet. Make one with: sudo daychain server:install", 1)
  if (more.length) throw new Stop(`There are ${all.length} factories on this server: ${names(all)}. Say which one with --factory <name>.`, 2)
  return one
}
const names = (all: Factory[]): string => all.map(({ card }) => card.short).join(", ")
