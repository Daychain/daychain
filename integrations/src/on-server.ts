// On a server the factories belong to the machine and not to a login: each has a door that its logins may use, and systemd starts it. They are found
// here by themselves, with the same look that the bridge of the app has.

import { join } from "node:path"
import type { KnownFactory } from "../../api/contract"
import { listFor, lookAt } from "../../linux/src/bridge/door"
import { type BridgeDoor, FACTORY_NAME, places } from "../../linux/src/contract"
import type { Place } from "../../shell/connect/contract/client-contract"
import { Trouble } from "./trouble"

/** The folder of a factory's door is its place. Null for a factory that is somebody's own. */
export function serverPlace(place: Place): { short: string; root: string } | null {
  const [, before, short] = (place.kind === "here" && /^(.*)\/run\/daychain\/([^/]+)$/.exec(place.home)) || []
  return short && FACTORY_NAME.test(short) ? { short, root: before || "/" } : null
}
/** `root` is only another one in tests. */
export const factoriesOfServer = async (root = process.platform === "linux" ? "/" : null): Promise<Omit<KnownFactory, "app">[]> =>
  root === null ? [] : (await listFor(root)).map(({ short }) => ({ id: `c_server_${short}`, name: short, place: { kind: "here", home: places(short, root).run }, added: 0, off: false, key: null }))

const wrong: Record<Exclude<BridgeDoor, "open">, (short: string) => [what: string, next: string]> = {
  "not-running": short => [`The factory ${short} of this server does not answer.`, "The administrator sees why with: sudo daychain server:status"],
  updating: short => [`The factory ${short} is being updated.`, "Try again in a few minutes."],
  "not-allowed": () => ["This login may not use the factory of this server.", "The administrator allows it with: sudo daychain server:install --login <this login>. Then sign in at the server again."],
}
/** The door, when it is open for this login. */
export async function doorOf({ short, root }: { short: string; root: string }): Promise<string> {
  const can = await lookAt(short, root)
  if (can === "open") return join(places(short, root).run, "door.sock")
  const [what, next] = wrong[can](short)
  throw new Trouble(what, next, can === "not-allowed" ? 1 : 5)
}
