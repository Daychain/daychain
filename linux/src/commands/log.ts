// The service's log as systemd keeps it, with times in the factory's zone. The service takes secrets out before it writes a line. This is a second net,
// because people send these lines to others: also what a model program or systemd wrote goes through it.

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Places } from "../contract"
import { withoutSecrets } from "./clean"
import { clockIn } from "./clock"
import type { Machine } from "./machine"
import { zoneOf } from "./settings"

export type LogLine = { at: string; text: string; fromSystemd: boolean }

export async function readLog(server: Machine, where: Places, lines: number): Promise<LogLine[]> {
  const settle = where.service.replace("daychaind@", "daychain-settle@")
  const { code, out, err } = await server.look(["journalctl", "--unit", where.service, "--unit", settle, "--lines", String(lines), "--output", "json", "--output-fields", "MESSAGE,_PID,__REALTIME_TIMESTAMP", "--no-pager", "--quiet"])
  if (code) throw new Error(`The log of this server cannot be read: ${err || `journalctl ended with ${code}`}.`)
  const { line: clock } = clockIn(await zoneOf(server, where)), found = out.split("\n").flatMap(one => { try { return [JSON.parse(one) as Record<string, unknown>] } catch { return [] } })
  // Bytes that are no text come as a list of numbers.
  const texts = found.map(({ MESSAGE: raw }) => (typeof raw === "string" ? raw : Array.isArray(raw) ? Buffer.from(raw).toString("utf8") : "").trimEnd()), clean = withoutSecrets(secretsOf(where), texts)
  return found.map((entry, i) => ({ at: clock(Number(entry["__REALTIME_TIMESTAMP"]) / 1000), text: clean[i]!, fromSystemd: entry["_PID"] === "1" }))
}

function secretsOf(where: Places): string[] {
  const folder = join(where.settings, "secrets")
  try { return readdirSync(folder).map(name => readFileSync(join(folder, name), "utf8")) } catch { return [] }
}
