// `server:status`: what is there, what it does, and for each trouble the command that fixes it. It changes nothing.

import { existsSync, readdirSync, readlinkSync } from "node:fs"
import { join } from "node:path"
import { onlyNotInstalled } from "../../engine/src/harness/program"
import { readManifest } from "./backup/manifest"
import { clockIn } from "./commands/clock"
import { diskOf, gigabytes } from "./commands/disk"
import { entry } from "./commands/entry"
import { allFactories, type Factory, mend, theFactory, withoutCard } from "./commands/factories"
import type { Machine } from "./commands/machine"
import { stateOf, unitOf, whyNot } from "./commands/service"
import { readSettings } from "./commands/settings"
import type { HoldReason, Trouble } from "../../shell/connect/contract/client-contract"
import type { ServerContext, ServerStatus } from "./contract"
import { goBackWith, wayBack } from "./update/way-back"

type Line = ServerStatus["factories"][number]

export const status = (makeServer: () => Machine) => entry({
  name: "server:status", takes: "", about: "See how the factories on this server are doing, and what to type when something is wrong",
  examples: ["sudo daychain server:status"],
}, makeServer, async (context, server) => {
  const all = context.flags.factory === undefined, found = await Promise.all((all ? allFactories(server) : [theFactory(context, server)]).map((factory) => look(server, factory))), unfinished = all ? withoutCard(server) : []
  if (!found.length && !unfinished.length) context.terminal.say("There is no factory on this server yet. Make one with: sudo daychain server:install")
  for (const { line, zone } of found) say(context.terminal, line, zone)
  for (const short of unfinished) context.terminal.say(`\n${mend(short)}`)
  return { data: { factories: found.map(({ line }) => line), unfinished } }
})

async function look(server: Machine, { card, where }: Factory): Promise<{ line: Line; zone: string }> {
  const [unit, state, disk] = await Promise.all([unitOf(server, where), stateOf(where), diskOf(server, where.data)])
  // What is wrong in them the service says in its log, and that is shown.
  const settings = await readSettings(server, where).catch(() => null), back = wayBack(where)
  const trouble: Trouble | null = state
    ? state.trouble && { ...state.trouble, next: fixFor(state.trouble.kind, card.short, state.trouble.what) }
    : { kind: unit.settings ? "other" : "engine-stopped", what: await whyNot(server, where, unit), next: unit.settings ? `Correct ${join(where.data, "live/config.json")}, then type: sudo systemctl restart ${where.service}` : fixFor(unit.is === "stopped" ? "stopped" : "engine-stopped", card.short), since: Date.now(), fixes: "operator" }
  return { zone: String(settings?.["zone"] ?? "UTC"), line: {
    short: card.short, name: card.name, version: state?.version ?? versionOf(where.program), service: unit.is, holds: state?.holds ?? [], working: state?.working ?? 0, waiting: state?.waiting ?? 0,
    trouble, unfinishedUpdate: existsSync(join(where.admin, "update.json")), wayBack: back && { version: back.from, at: back.at }, lastBackup: lastBackup(where.backups), freeDiskMb: disk?.freeMb ?? 0, computersMb: Number(settings?.["computersMb"] ?? 0),
  } }
}

const versionOf = (program: string): string => { try { return readlinkSync(join(program, "current")).replace(/^versions\//, "") } catch { return "unknown" } }

/** A folder without a list that can be read is no backup: the list is written last. */
function lastBackup(folder: string): number | null {
  let names: string[]
  try { names = readdirSync(folder) } catch { return null }
  const made = names.flatMap((name) => { try { return [readManifest(join(folder, name)).made] } catch { return [] } })
  return made.length ? Math.max(...made) : null
}

/** Always Daychain's own words. A factory only says what is wrong, never what to type. */
function fixFor(kind: Trouble["kind"] | "stopped", short: string, what = ""): string {
  const service = `daychaind@${short}.service`, log = `sudo daychain server:logs --factory ${short}`
  switch (kind) {
    case "stopped": return `Start it: sudo systemctl start ${service}`
    case "engine-silent": case "engine-stopped": case "answer-stuck": return `Start it again: sudo systemctl restart ${service}. If that does not help, see what it says: ${log}`
    case "model-key": return `Store a key that works: sudo daychain server:secret <name> --factory ${short}`
    case "model-sign-in": return onlyNotInstalled(what) ? `Install that model program on this server, where the user daychain-${short} finds it: in /usr/local/bin for everybody, or in /var/lib/daychain/${short}/home/.local/bin.` : `Whoever has the plan for this model program signs it in again on this server, as the user daychain-${short}. Or use a key: sudo daychain server:secret <name> --factory ${short}`
    case "computers": return "See whether Docker runs: sudo systemctl status docker. Start it: sudo systemctl restart docker"
    case "disk": return "See what is large: sudo du -xh --max-depth=3 /var/lib | sort -h | tail"
    case "record": return `Put a backup back: sudo daychain server:restore <folder> --factory ${short}`
    case "other": return `See what it says: ${log}`
  }
}

const HELD: Record<HoldReason, string> = {
  person: "a person paused it",
  limit: "today's limit is used up",
  credentials: "no model accepts its sign-in or key",
  integrity: "it was stopped for safety. An owner looks at it in the app",
  environment: "its computers cannot be started",
  update: "an update is not finished",
  restored: "its data is from an earlier moment. An owner presses Go on in the app",
  moved: "this factory moved to another server",
}
const SERVICE = { running: "runs", starting: "is starting", stopped: "is stopped", failed: "is stopped after a mistake" } as const

function say({ say: tell }: ServerContext["terminal"], line: Line, zone: string): void {
  tell(`\n${line.name} (${line.short}) ${SERVICE[line.service]}. Daychain ${line.version}.`)
  if (line.service === "running") tell(`${count(line.working, "step runs", "steps run")}, ${count(line.waiting, "decision waits", "decisions wait")} on a person.`, 4)
  for (const hold of line.holds) tell(`Nothing new starts: ${HELD[hold] ?? hold}.`, 4)
  if (line.trouble) { tell(`Trouble: ${line.trouble.what}`, 4); tell(line.trouble.next, 4) }
  if (line.unfinishedUpdate) tell(`An update or a restore is not finished. If nobody is doing one at this moment, the server ends it by itself. When it stays like this, type: sudo systemctl start daychain-settle@${line.short}.service`, 4)
  if (line.wayBack) tell(`Updated on ${clockIn(zone).words(line.wayBack.at)}. If it does not work well since then, go back to Daychain ${line.wayBack.version} and its data of that moment: ${goBackWith(line.short)}`, 4)
  tell(line.lastBackup === null ? `No backup yet. Make one: sudo daychain server:backup --factory ${line.short}` : `Last backup: ${ago(line.lastBackup)}.`, 4)
  tell(`${gigabytes(line.freeDiskMb)} of disk free. ${gigabytes(line.computersMb)} of memory for its computers.`, 4)
}
const count = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`
function ago(at: number): string {
  const hours = Math.floor((Date.now() - at) / 3_600_000)
  return hours < 1 ? "less than an hour ago" : hours < 48 ? `${hours} ${hours === 1 ? "hour" : "hours"} ago` : `${Math.floor(hours / 24)} days ago`
}
