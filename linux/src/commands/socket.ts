// The administrator's socket of a factory, and no other one. Its folder belongs to the factory's user, who could put a link there that leads to the
// socket of another factory, and root would be let in.

import { closeSync, constants, fstatSync, lstatSync, openSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"

/** Linux: opens the thing itself and nothing of what is in it. Node has no name for it. */
const O_PATH = 0o10000000

/** Calls `use` with a path that leads to the socket that was looked at, also when somebody puts another one in its place meanwhile. */
export async function withAdminSocket<T>(where: Places, use: (path: string) => Promise<T>): Promise<T> {
  const path = join(where.run, "admin.sock"), owner = lstatSync(where.run).uid
  // Only Linux can hold it. Elsewhere there are only the tests.
  const held = process.platform === "linux" ? openSync(path, O_PATH | constants.O_NOFOLLOW) : null
  try {
    const found = held === null ? lstatSync(path) : fstatSync(held)
    if (!found.isSocket() || found.uid !== owner) throw new Error(`${path} is not the socket that this factory made, so nothing was asked there.`)
    return await use(held === null ? path : `/proc/self/fd/${held}`)
  } finally { if (held !== null) closeSync(held) }
}
