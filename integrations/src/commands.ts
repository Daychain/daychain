// Every command that works with a running factory. cli/src/all.ts puts them beside its own.

import type { WayCommand } from "../../api/contract"
import { all, isBuilt, type Operation } from "../../api/operations"
import { byHand } from "../cli/by-hand"
import { extraCommands } from "../cli/extra"
import { madeCommands } from "../cli/made"

/** In the order of the catalogue. */
export function wayCommands({ built = isBuilt }: { built?: (it: Operation) => boolean } = {}): WayCommand[] {
  const made = new Map([...madeCommands(built), ...byHand(built)])
  return [...all.flatMap(([name]) => { const command = made.get(name); return command ? [command] : [] }), ...extraCommands]
}
