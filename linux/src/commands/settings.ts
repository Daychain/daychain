// config.json of one factory: what the service runs with. The setup writes it, and so does the service when somebody changes a setting in the app.
// It lies in a folder of the factory's user, who could put a link or a pipe there. So root never opens it: that user does.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { adminSocket, type Places, type ServerCard, serverDoor } from "../contract"
import { asFactory } from "../update/hands"
import type { Machine } from "./machine"

export type Chosen = { name: string; zone: string; computersMb: number }

const file = (where: Places): string => join(where.data, "live/config.json")
const NOT_A_FILE = 3

/** Null when there are no settings yet. Throws when somebody made a mistake in them. */
export async function readSettings(server: Machine, where: Places): Promise<Record<string, unknown> | null> {
  if (!existsSync(where.data)) return null
  const { code, out, err } = await server.look([...asFactory(where), "sh", "-c", `[ -e "$1" ] || exit 0; [ -f "$1" ] || exit ${NOT_A_FILE}; exec cat "$1"`, "sh", file(where)])
  if (code) throw new Error(`${file(where)} cannot be read: ${code === NOT_A_FILE ? "it is not a file" : err || `it ended with ${code}`}.`)
  if (!out) return null
  let settings: unknown
  try { settings = JSON.parse(out) } catch { throw new Error(`${file(where)} is not written correctly: it is not JSON.`) }
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new Error(`${file(where)} is not written correctly: it holds no settings.`)
  return settings as Record<string, unknown>
}

/** A server has no port and no standing sign-in: the only ways in are the two sockets. */
export const settingsFor = (short: string, { name, zone, computersMb }: Chosen): Record<string, unknown> =>
  ({ name, door: serverDoor(short), admin: adminSocket(short), port: null, localSignIn: false, zone, computersMb })

export const holds = (now: Record<string, unknown> | null, wanted: Record<string, unknown>): boolean => now !== null && Object.entries(wanted).every(([key, value]) => key in now && now[key] === value)

/** What the service or a person added stays. */
export async function writeSettings(server: Machine, where: Places, wanted: Record<string, unknown>): Promise<void> {
  await asUser(server, where, 'umask 077; cat > "$1.next" && mv "$1.next" "$1"', [file(where)], `${JSON.stringify({ ...await readSettings(server, where), ...wanted }, null, 2)}\n`)
}

export const asUser = (server: Machine, where: Places, script: string, words: string[], input?: string): Promise<string> =>
  server.change([...asFactory(where), "sh", "-c", script, "sh", ...words], input)

/** The app shows the name on the card before it is connected. It may have been changed there, or have come with a backup. */
export async function renewCard(server: Machine, where: Places): Promise<void> {
  try {
    const name = (await readSettings(server, where))?.["name"], card = JSON.parse(readFileSync(where.card, "utf8")) as ServerCard
    if (typeof name === "string" && name !== card.name && name.trim() && name.length <= 120 && !/\p{C}/u.test(name)) server.write(where.card, `${JSON.stringify({ ...card, name })}\n`, 0o644)
  } catch { /* It is only a name. The setup writes it too. */ }
}

/** The same names as in the factory's files (factory/src/extras.ts). */
export const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
/** What server:secret stored for this factory: the names. */
export const secretNames = (where: Places): string[] => { try { return readdirSync(join(where.settings, "secrets")).filter(name => SECRET_NAME.test(name)).sort() } catch { return [] } }

/** The time zone of this factory. UTC when its settings do not say. */
export const zoneOf = async (server: Machine, where: Places): Promise<string> => {
  const { zone } = (await readSettings(server, where).catch(() => null)) ?? {}
  return typeof zone === "string" ? zone : "UTC"
}
