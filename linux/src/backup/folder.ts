// Putting the files of a parcel into a new folder.

import { createHash } from "node:crypto"
import { closeSync, constants, mkdirSync, openSync } from "node:fs"
import { dirname, join } from "node:path"
import { type Put, type Take, writeAll } from "./parcel"

/** Writes only new files, and only into `folder`. Whoever calls makes sure that nobody changes that folder meanwhile, or, on a server where the factory's user owns it, runs as that user, so that a link put into the way leads nowhere they could not write themselves. `put` gets what was really written. */
export function into(folder: string, put: (name: string, what: Put) => void): Take {
  return (name, bytes) => {
    const path = join(folder, name), hash = createHash("sha256")
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    const file = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    return {
      write(part) { hash.update(part); writeAll(file, part) },
      end() { closeSync(file); put(name, { bytes, sha256: hash.digest("hex") }) },
    }
  }
}
