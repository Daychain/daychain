// When a copy is made without anybody asking, and whether there is room for the next one.

import { existsSync, statfsSync } from "node:fs"
import type { Copy } from "../../../linux/src/backup/copies"
import { mb } from "../../../linux/src/backup/run"
import type { Millis } from "../protocol"

const HOUR = 3_600_000
const NIGHT = [2, 3, 4, 5]

/** `last`: when the newest good one was made. Every day, and at night when the computer is on then. */
export const due = (last: Millis | null, now: Millis, hour: number): boolean => last === null || now - last >= 24 * HOUR || (now - last >= 16 * HOUR && NIGHT.includes(hour))

/** Null when another copy like the last one fits, and is not the last that does. */
export function room(folder: string, last: Pick<Copy, "bytes"> | null): string | null {
  if (!last || !existsSync(folder)) return null
  const { bavail, bsize } = statfsSync(folder), free = bavail * bsize, needed = last.bytes * 2.5
  return free >= needed ? null : `There is hardly any room left for copies of this factory in ${folder}: ${mb(free)} are free, and a copy takes ${mb(last.bytes)} and as much again while it is tried out.`
}
