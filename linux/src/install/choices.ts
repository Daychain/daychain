// What a person can choose at setup. An answer comes from the command line, or from a setup that was interrupted, or from what the factory runs with,
// or it is the usual one.

import { readdirSync, readFileSync, readlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { memoryOf, LEAST_COMPUTERS_MB } from "../checks"
import { gigabytes } from "../commands/disk"
import { Stop, textOf } from "../commands/entry"
import { allFactories, isOff, withoutCard } from "../commands/factories"
import type { Machine } from "../commands/machine"
import { type Chosen, readSettings } from "../commands/settings"
import { FACTORY_NAME, places, type Places, type ServerContext } from "../contract"

export type Choices = Chosen & { login: string; owner: string }
/**
 * Kept in the administrator's folder. `open`: the setup is not finished, so these count and not what the factory runs with. Afterwards somebody may
 * change the settings in the app. `restart`: the settings changed, and the service has not read them yet.
 */
export type Kept = Choices & { open: boolean; restart: boolean }

const USUAL = "main"
/** All computers of all factories together. The rest is for the factories themselves, Docker and the server. */
const MOST_SHARE = 0.6, USUAL_SHARE = 0.4

export const keptIn = (where: Places): string => join(where.admin, "install.json")
export const readKept = (where: Places): Kept | null => { try { return JSON.parse(readFileSync(keptIn(where), "utf8")) as Kept } catch { return null } }

export function whichFactory(context: ServerContext, server: Machine): string {
  const { factory } = context.flags
  if (factory !== undefined) {
    if (!FACTORY_NAME.test(factory)) throw new Stop("The short name of a factory has at most 21 small letters, digits and dashes, and begins with a letter, for example --factory acme. Its full name is --name.", 2)
    return factory
  }
  // One that was taken off comes back only when there is no other.
  const here = known(server), on = here.filter(short => !isOff(server, short)), meant = on.length ? on : here, [one] = meant
  if (meant.length > 1) throw new Stop(`${on.length ? `There are ${meant.length} factories on this server` : `This server has the data of ${meant.length} factories that were taken off`}: ${meant.join(", ")}. Say which one with --factory <name>. A new name makes a new factory.`, 2)
  return one ?? USUAL
}
/** Also those of which the setup was interrupted, at whatever point. */
function known(server: Machine): string[] {
  let begun: string[] = []
  try { begun = readdirSync(dirname(places("a", server.root).admin)).filter(short => FACTORY_NAME.test(short) && readKept(places(short, server.root))) } catch { /* None yet. */ }
  return [...new Set([...allFactories(server).map(({ card }) => card.short), ...withoutCard(server), ...begun])]
}

export async function chooseAll(context: ServerContext, server: Machine, short: string): Promise<Choices> {
  const where = places(short, server.root), kept = readKept(where), first = kept?.open ? kept : null, runs = first ?? await readSettings(server, where)
  const login = textOf(context, "login") ?? kept?.login ?? context.env["SUDO_USER"] ?? "root"
  if (!/^[A-Za-z_][A-Za-z0-9._-]{0,31}$/.test(login) || (await server.look(["getent", "passwd", login])).code !== 0) throw new Stop(`There is no login ${login} on this server. Say with which login you come in over SSH: --login <name>.`, 2)
  return {
    name: oneLine("name", textOf(context, "name")) ?? text(runs?.["name"]) ?? ((await server.look(["hostname"])).out.slice(0, 40) || short),
    zone: typedZone(textOf(context, "zone")) ?? text(runs?.["zone"]) ?? serverZone(server),
    computersMb: await computers(server, short, textOf(context, "memory"), Number(runs?.["computersMb"] ?? 0), first !== null),
    login, owner: oneLine("owner", textOf(context, "owner")) ?? kept?.owner ?? login,
  }
}

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

function oneLine(option: string, given: string | undefined): string | undefined {
  const value = given?.trim()
  if (value !== undefined && (!value || value.length > 40 || /\p{C}/u.test(value))) throw new Stop(`--${option} takes 1 to 40 letters, on one line.`, 2)
  return value
}

const isZone = (name: string): boolean => { try { new Intl.DateTimeFormat("en", { timeZone: name }); return true } catch { return false } }
function typedZone(name: string | undefined): string | undefined {
  // "+02:00" is a zone for some programs. It knows no summer time, so a day would begin at the wrong hour for half of the year.
  if (name !== undefined && (!isZone(name) || /^[+-]/.test(name))) throw new Stop(`${name} is not a time zone. Write it like Europe/Amsterdam or America/New_York.`, 2)
  return name
}
/** UTC when the server does not say, or says it in a way that only its own C library knows. The plan shows it before anything is done. */
function serverZone(server: Machine): string {
  let link = ""
  try { link = readlinkSync(server.at("/etc/localtime")) } catch { /* A copy, or none. */ }
  const name = /zoneinfo\/(?:posix\/|right\/)?(.+)$/.exec(link)?.[1] ?? "UTC"
  return name === "Etc/UTC" || !isZone(name) ? "UTC" : name
}

async function computers(server: Machine, short: string, given: string | undefined, before: number, unfinished: boolean): Promise<number> {
  // A factory that has its memory keeps it, whatever the others say of themselves.
  if (given === undefined && before > 0 && !unfinished) return before
  const total = memoryOf(server), shares = await Promise.all(known(server).filter(other => other !== short && !isOff(server, other)).map(other => shareOf(server, places(other, server.root), total))), others = shares.reduce((sum, mb) => sum + mb, 0)
  const most = Math.floor(total * MOST_SHARE - others)
  // Another factory may have come since this setup was interrupted.
  if (given === undefined && before > 0) return Math.min(before, Math.max(most, LEAST_COMPUTERS_MB))
  if (given !== undefined && !/^\d{1,4}(\.\d{1,2})?$/.test(given)) throw new Stop("--memory takes the memory for all computers of this factory together, in GB, for example --memory 8.", 2)
  const wanted = given === undefined ? Math.floor(Math.min(total * USUAL_SHARE, most) / 256) * 256 : Math.round(Number(given) * 1024)
  // Without a word about too little memory in all: the checks say that.
  if (given === undefined && !others) return Math.max(wanted, LEAST_COMPUTERS_MB)
  if (most < LEAST_COMPUTERS_MB) throw new Stop(`This server has ${gigabytes(total)} of memory, and the computers of the factories that are here may use ${gigabytes(others)}. There is not enough left for another factory.`, 1)
  if (wanted > most || wanted < LEAST_COMPUTERS_MB) throw new Stop(`The computers of this factory can get ${gigabytes(LEAST_COMPUTERS_MB)} to ${gigabytes(most)} on this server. Choose with --memory <GB>.`, 2)
  return wanted
}
/** What another factory runs with. One that says something impossible still has what it was given here. */
async function shareOf(server: Machine, where: Places, total: number): Promise<number> {
  const kept = readKept(where), said = kept?.open ? null : (await readSettings(server, where).catch(() => null))?.["computersMb"]
  return typeof said === "number" && said > 0 && said <= total ? said : kept?.computersMb ?? 0
}
