// Why nothing new starts. Every reason stands by itself: one side can end it,
// and ending one never ends another. A person's pause is only ended by a person.
//
// Some come from outside, as files in one folder. A file also holds while the
// engine is stopped, broken or of another version, and when its database is put
// back. Whatever cannot be read or is not known counts as a hold.

import { readdirSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import type { EngineHold, HoldReason, Lifter, Millis } from "../contract"

export const LIFTED_BY = {
  moved: "nobody", integrity: "owner", restored: "owner", update: "server:update", person: "owner", credentials: "itself", environment: "itself", limit: "itself",
} as const satisfies Record<HoldReason, Lifter>
/** The most important first. */
const ORDER = Object.keys(LIFTED_BY) as HoldReason[]
export const isReason = (name: unknown): name is HoldReason => typeof name === "string" && Object.hasOwn(LIFTED_BY, name)

export const hold = (reason: HoldReason, why: string, since: Millis | null): EngineHold => ({ reason, why, since, lifts: LIFTED_BY[reason] })
export const inOrder = (holds: EngineHold[]): EngineHold[] => holds.toSorted((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason))

const WHY = {
  update: "This factory is being updated.",
  restored: "This factory was put back from a backup, so what happened after that copy is not in its record.",
  moved: "This factory was moved to another place and goes on there.",
} as const

export type Outside = {
  /** Reads the folder now. Ask in the same moment in which work is taken. */
  look(): EngineHold[]
  /** A person has looked at what was put back. The others are not lifted from here. */
  lift(reason: "restored"): void
}

export const nothingOutside: Outside = { look: () => [], lift: () => {} }

export function outsideHolds(folder: string): Outside {
  const since = (name: string): Millis | null => { try { return Math.round(statSync(join(folder, name)).mtimeMs) } catch { return null } }
  return {
    look() {
      let names: string[]
      try { names = readdirSync(folder) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
        return [hold("update", `The folder with what holds this factory back cannot be read, so nothing starts: ${(error as Error).message}`, null)]
      }
      const known = names.filter((name): name is keyof typeof WHY => Object.hasOwn(WHY, name)), others = names.filter(name => !Object.hasOwn(WHY, name))
      const found = known.map(name => hold(name, WHY[name], since(name)))
      // One of an unknown name was put there by something newer. Only that can know when it is over.
      if (others.length && !known.includes("update")) found.push(hold("update", `Something outside this factory holds it back: ${others.sort().join(", ")}.`, since(others[0]!)))
      return inOrder(found)
    },
    lift: reason => rmSync(join(folder, reason), { force: true }),
  }
}
