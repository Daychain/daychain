// The way back from an update that was accepted. A new version can come up well and still fall over the first real work, so its predecessor and the
// databases of that moment stay for a while. They go after a week, with the next update, and when a backup is put back.

import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"
import { VERSION } from "../program/release"
import { flush, writeWhole } from "./files"
import { programOf, versionNow } from "./programs"

export type WayBack = { v: 1; /** The name of the copy of the databases. */ id: string; from: string; to: string; /** When `to` was accepted. */ at: number }

const WEEK = 7 * 24 * 60 * 60_000
const file = (where: Places): string => join(where.admin, "way-back.json")

export const NO_WAY_BACK = "There is no version to go back to. It is kept for a week after an update, and goes when a copy is put back."

/** Null when there is none, when it does not belong to the version that runs now, and on a computer when the week is over. On a server its administrator may still take an older one while the factory does not answer: `tidy` in exchange.ts. */
export function wayBack(where: Places): WayBack | null {
  try {
    const back = JSON.parse(readFileSync(file(where), "utf8")) as WayBack
    return back.v === 1 && back.to === versionNow(where) && VERSION.test(back.from) && existsSync(programOf(where, back.from)) && !(onComputer(where) && isOld(back)) ? back : null
  } catch { return null }
}
export const isOld = ({ at }: Pick<WayBack, "at">): boolean => Date.now() - at > WEEK

export const keepWayBack = (where: Places, back: WayBack): void => writeWhole(file(where), JSON.stringify(back))
export function dropWayBack(where: Places): void {
  if (!existsSync(file(where))) return
  rmSync(file(where), { force: true })
  flush(where.admin)
}

/** The name of the factory of a computer, in the place of the short name of a server. No server can have it. */
export const COMPUTER = "This computer"
/** A computer has no administrator and none of the commands of a server. */
export const onComputer = (where: Places): boolean => where.user.endsWith(COMPUTER)
export const goBackWith = (short: string): string => (short === COMPUTER ? "daychain updates:go_back" : `sudo daychain server:update --back --factory ${short}`)
export const lookWith = (where: Places): string => (onComputer(where) ? "daychain doctor" : "sudo daychain server:status")
