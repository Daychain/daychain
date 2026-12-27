import { existsSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"
import { exchangeOn } from "../update"
import { settle } from "../update/exchange"
import type { Machine } from "./machine"

/** An update that was interrupted is finished or undone before anything else is changed. */
export async function settleFirst(server: Machine, where: Places, say: (text: string) => void): Promise<void> {
  if (!existsSync(join(where.admin, "update.json"))) return
  server.changed = true
  const how = await settle(exchangeOn(server, where))
  if (how) say(how)
}
