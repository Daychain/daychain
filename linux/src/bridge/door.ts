// Whether this login can reach a factory. The bridge runs as the person's login: it reads the public card and tries the door, nothing else.

import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs"
import { connect } from "node:net"
import { dirname, join } from "node:path"
import { type BridgeDoor, type BridgeHello, FACTORY_NAME, places, type ServerCard } from "../contract"

type Known = Extract<BridgeHello, { factories: unknown }>["factories"][number]

/** Null when there is no card, or something that is not one. */
export function readCard(short: string, root: string): ServerCard | null {
  try {
    const card = JSON.parse(readFileSync(places(short, root).card, "utf8")) as ServerCard
    return card.v === 1 && card.short === short && typeof card.name === "string" ? { v: 1, short, name: card.name, updating: card.updating === true } : null
  } catch { return null }
}

export function factoriesHere(root: string): ServerCard[] {
  let names: string[]
  try { names = readdirSync(dirname(places("a", root).settings)) } catch { return [] }
  return names.filter((name) => FACTORY_NAME.test(name)).sort().flatMap((name) => readCard(name, root) ?? [])
}

export async function lookAt(short: string, root: string): Promise<BridgeDoor> {
  const card = readCard(short, root)
  if (!card) return "not-running"
  return card.updating ? "updating" : tryDoor(places(short, root).run)
}

/**
 * What --list may tell this login. A factory it may not reach is left out: whose factories are here is nobody else's business. When it may reach none
 * of them, it hears that there is one and not which, because "there is no Daychain here" would send a person looking for the wrong mistake.
 */
export async function listFor(root: string, mayReach = isAllowed): Promise<Known[]> {
  const cards = factoriesHere(root), own = cards.filter(({ short }) => mayReach(places(short, root).settings)), [first] = cards
  if (first && !own.length) return [{ short: first.short, name: first.short, can: "not-allowed" }]
  return Promise.all(own.map(async ({ short, name }) => ({ short, name, can: await lookAt(short, root) })))
}

/** The folder with the settings has the factory's group. This also holds while the factory is stopped and there is no door to try. */
function isAllowed(settings: string): boolean {
  if (process.getuid!() === 0) return true
  const { gid } = statSync(settings)
  return process.getgid!() === gid || process.getgroups!().includes(gid)
}

/** Whoever can write in the folder of the door could have put another door there. */
const othersCanWrite = (folder: string): boolean => {
  const found = lstatSync(folder)
  return !found.isDirectory() || (found.mode & 0o022) !== 0
}

function tryDoor(run: string): Promise<BridgeDoor> | BridgeDoor {
  const door = join(run, "door.sock")
  try {
    if (othersCanWrite(dirname(run)) || othersCanWrite(run)) return "not-allowed"
    if (!lstatSync(door).isSocket()) return "not-running"
  } catch (error) { return doorFor(error) }
  return new Promise((done) => {
    const socket = connect(door), end = (can: BridgeDoor) => { clearTimeout(slow); socket.destroy(); done(can) }
    const slow = setTimeout(() => end("not-running"), 3_000)
    socket.on("connect", () => end("open")).on("error", (error) => end(doorFor(error)))
  })
}
const doorFor = (error: unknown): BridgeDoor => (["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "") ? "not-allowed" : "not-running")
