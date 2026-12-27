// Holds that count for the whole factory: files in `holds/` of the state folder, so that they can be set while the service is down. "update" belongs to
// whoever updates and is never touched here. "restored" ends when an owner says Go on. "moved" never ends.

import { readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { type HoldReason, LIFTED_BY } from "../../../shell/connect/contract/client-contract"
import type { Work, WorkMore } from "../parts"
import type { Workstream } from "../protocol"

export const isReason = (name: string): name is HoldReason => name in LIFTED_BY

export function factoryHolds(home: string | undefined): HoldReason[] {
  if (!home) return []
  try {
    return readdirSync(join(home, "holds")).filter(isReason).sort()
  } catch {
    return []
  }
}
/** Every reason that holds back one project. An engine that only says "paused" was paused by a person. */
export function holdsOf(o: { home?: string; work?: Work & WorkMore }, project: Pick<Workstream, "id" | "state">): HoldReason[] {
  const own = o.work?.holdsOf?.(project.id) ?? (project.state === "paused" ? (["person"] as const) : [])
  return [...new Set([...own, ...factoryHolds(o.home)])]
}
/** Only this one, and only after an owner said Go on. */
export const liftRestored = (home: string): void => rmSync(join(home, "holds", "restored"), { force: true })
