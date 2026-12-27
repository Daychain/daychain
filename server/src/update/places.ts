// A computer as linux/ sees a server: the same places, so that copies, updates and the way back are the same code there and here. All of them lie in one
// folder beside the state folder, "<home>.keep", because what puts the data back must not lie in the data.

import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { follow, keepOf } from "../../../linux/src/backup/home"
import type { Places } from "../../../linux/src/contract"
import { point, pointsAt } from "../../../linux/src/update/files"
import { use, versionNow } from "../../../linux/src/update/programs"
import { COMPUTER } from "../../../linux/src/update/way-back"

/** `copies`: where the copies go. Left out: beside everything else, on the same disk. */
export function computer(home: string, copies?: string | null): Places {
  const data = keepOf(home), admin = join(data, "admin")
  return { command: "", onPath: "", program: join(data, "program"), settings: admin, card: join(admin, "card.json"), vaultKey: "", keyDropIn: "", data, admin, backups: copies ?? join(data, "backups"), run: join(home, "run"), user: `daychain-${COMPUTER}`, service: "" }
}

/** One disk can hold the copies of several factories, and that of a factory that is gone. So each has a folder of its own there. `key`: what the factory is known by. */
export const folderOn = (disk: string, key: string): string => join(disk, `Daychain-${createHash("sha256").update(key).digest("hex").slice(0, 8)}`)
export const OF_FACTORY = /^Daychain-[0-9a-f]{8}$/

/** Makes what is missing of it, and notes which version runs now. */
export function prepare(home: string, where: Places, version: string): void {
  for (const folder of [where.data, where.admin, join(where.program, "versions"), join(where.data, "asks")]) mkdirSync(folder, { recursive: true, mode: 0o700 })
  // The link itself is asked for and not where it leads: when somebody has moved both folders, it leads nowhere and is there all the same.
  if (pointsAt(join(where.data, "live")) === null) point(join(where.data, "live"), home)
  else follow(where.data)
  if (versionNow(where) !== version) use(where, version)
}
