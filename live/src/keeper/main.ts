// Puts the keeper together. It is a service of its own, one for each server, and
// it goes on when no factory runs.

import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { AskKeeper, Front, PlaceEvent } from "../../contract"
import { imageName } from "../../contract"
import { docker, finish, spawnDocker } from "../../../engine/src/computer/docker"
import { Later, Stop } from "../words"
import { openBook } from "./book"
import { type Box, dockerBox } from "./box"
import { createCarrier } from "./carry"
import { createStores, PRODUCT } from "./data/index"
import { openDoor } from "./door"
import { createHanded } from "./handed"
import { createLogs } from "./logs"
import { dockerFolder, lookHere, machine } from "./look"
import { type Guard } from "./net"
import { createOut } from "./out"
import { createWatch } from "./watch"

export type KeeperOptions = {
  /** Its record, copies, logs and the sealed copy of secrets. */
  home: string
  /** A folder in memory for secrets that were handed over. */
  run: string
  /** The folder of the doors, and the factories that get one. */
  doors: string
  factories: string[]
  key: Uint8Array
  front: Front
  guard: Guard
  /** Bun and the file with the helper, or this program itself when it is one file. */
  program: string
  script: string | null
  box?: Box
  now?: () => number
  at?(point: string): Promise<void> | void
  /** Between two rounds of watching, in ms. 0: only when `tick` is called. */
  every?: number
  slowly?: number
  inMemory?: boolean
}

/** Asks a product directly. What it sends back is cut off, and a place it points to is not followed. */
export async function ask(to: { address: string; port: number }, path: string, ms: number): Promise<{ status: number; body: string }> {
  const answer = await fetch(`http://${to.address}:${to.port}${path}`, { redirect: "manual", headers: { connection: "close", "user-agent": "daychain-check" }, signal: AbortSignal.timeout(ms) })
  const parts: Uint8Array[] = []
  let size = 0
  if (answer.body) for await (const part of answer.body) { parts.push(part); if ((size += part.length) > 1024 * 1024) break }
  return { status: answer.status, body: Buffer.concat(parts).toString("utf8") }
}

export async function runKeeper(o: KeeperOptions) {
  const now = o.now ?? Date.now, box = o.box ?? dockerBox()
  mkdirSync(o.home, { recursive: true, mode: 0o700 })
  chmodSync(o.home, 0o700)
  mkdirSync(join(o.run, "handed"), { recursive: true, mode: 0o700 })
  const book = openBook(join(o.home, "keeper.db"), now), handed = createHanded({ home: o.home, run: o.run, key: o.key, user: PRODUCT, inMemory: o.inMemory ?? true }), stores = createStores({ box, home: o.home, run: o.run, handed, program: o.program, script: o.script }), logs = createLogs({ box, book, home: o.home })
  const rooted = o.box ? null : await dockerFolder(), folders = [o.home, ...(rooted ? [rooted] : [])]
  const world = { book, box, front: o.front, stores, handed, out: createOut(), ask, now, machine: () => machine(folders), at: o.at ?? (() => {}), keepLog: logs.take, dropLog: logs.drop }
  const carrier = createCarrier(world), watch = createWatch({ ...world, carrier, logs, ...(o.slowly === undefined ? {} : { slowly: o.slowly }) })
  // First the wall, then the products.
  await o.guard.up()
  await carrier.settle()

  const answer = (factory: string) => async (ask: AskKeeper, more: { secrets: ReadonlyMap<string, string>; bytes: AsyncIterable<Uint8Array>; signal: AbortSignal }): Promise<unknown> => {
    const own = (place: string) => { const row = place.startsWith(`${factory}.`) ? book.place(place) : null; if (!row) throw new Stop("There is no such place on this server."); return row }
    switch (ask.ask) {
      case "look": return lookHere({ folders, now, wall: o.guard.stands, front: () => o.front.asked(Number.MAX_SAFE_INTEGER).then(() => true, () => false) })
      case "order": return carrier.take(ask.order, more.secrets, factory)
      case "report": { const row = book.order(ask.order); return row && row.place.startsWith(`${factory}.`) ? book.report(ask.order) : null }
      case "state": return watch.state(own(ask.place))
      case "places": return book.places(factory).filter(row => !row.id.endsWith(".try")).map(row => row.place)
      // The copies of a place that is closed can still be seen, for as long as they are kept.
      case "copies": { if (!ask.place.startsWith(`${factory}.`)) throw new Stop("There is no such place on this server."); return book.copies(ask.place) }
      case "aside": {
        const row = own(ask.place), run = book.live(row.id), copy = book.copy(ask.copy)
        if (!run || copy?.place !== row.id) throw new Stop("That copy is not there any more.")
        if (copy.why !== "before_restore" || !copy.instead) throw new Stop("Nothing was set aside in this copy. It is only a copy.")
        if (carrier.busy(row.id)) throw new Later("Something else is under way there. Ask again in a moment.")
        const spot = carrier.spotOf(row, run.setup), older = book.copy(copy.instead)
        // Each version that went live between the two copies, with what only got another name then.
        const moved = book.runs(row.id).filter(one => one.since !== null && one.since >= (older?.at ?? 0) && one.since <= copy.at).map(one => one.moved)
        if (row.wants === "stopped") await stores.ready(spot)
        try { return { copy: copy.id, ...(await stores.aside(spot, copy.id, copy.instead, moved)) } } finally { if (row.wants === "stopped" && book.place(row.id)?.wants === "stopped" && !carrier.busy(row.id)) await stores.stop(spot) }
      }
      case "logs": { const row = own(ask.place), run = book.live(row.id); if (run) for (const { name, service } of carrier.containers(run)) await logs.take(row.id, run.release, name, service.name).catch(() => {}); return logs.read(row.id, ask) }
      case "events": return follow(factory, ask.after, more.signal)
      case "bring": return bring(factory, ask, more.bytes)
    }
  }
  async function* follow(factory: string, after: number, signal: AbortSignal): AsyncIterable<PlaceEvent> {
    for (let last = after; !signal.aborted;) {
      const found = book.events(last, factory)
      for (const event of found) { yield event; last = event.id }
      if (!found.length) await new Promise<void>(resolve => { const go = () => { off(); signal.removeEventListener("abort", go); resolve() }, off = book.onNews(go); signal.addEventListener("abort", go) })
    }
  }
  /** Takes an image in, when it is not here yet. Its content is worked out here, whatever the sender says it is. */
  async function bring(factory: string, ask: Extract<AskKeeper, { ask: "bring" }>, bytes: AsyncIterable<Uint8Array>): Promise<{ had: boolean }> {
    const { release } = ask, name = imageName(factory, release.project, release.id), there = await box.image(name)
    if (release.image !== name) throw new Stop("The release has a name that cannot be used.")
    if (there?.content === release.content) return { had: true }
    if (!ask.bytes) throw new Stop("The release is not on this server.")
    const args = ["load", "--quiet"], child = spawnDocker(args), loaded = finish(child, args, 30 * 60_000)
    for await (const part of bytes) if (!child.stdin.write(part)) await Promise.race([new Promise(resolve => child.stdin.once("drain", resolve)), loaded])
    child.stdin.end()
    const names = [...(await loaded).matchAll(/Loaded image(?: ID)?: (\S+)/g)].map(match => match[1]!), facts = names.includes(name) ? await box.image(name) : null
    if (facts?.content === release.content) return { had: false }
    // Whatever else came along is not kept.
    for (const one of names) await docker(["image", "rm", one]).catch(() => {})
    throw new Stop("What arrived is not the release that was tried.")
  }

  const doors = await Promise.all(o.factories.map(factory => openDoor(join(o.doors, factory, "door.sock"), answer(factory))))
  let stopped = false, round = Promise.resolve()
  const every = o.every ?? 10_000
  if (every) void (async () => { while (!stopped) { round = watch.tick(); await round; await Bun.sleep(every) } })()
  return {
    book, carrier, watch, box, stores,
    async stop() { stopped = true; for (const door of doors) await door.close(); await round; await carrier.idle(); book.close() },
    /** The containers of its own factories, and no others. Only for tests and for taking the keeper off a server. */
    async forgetAll() { for (const { name, place } of await box.names(null)) if (o.factories.some(factory => place.startsWith(`${factory}.`))) await box.remove(name); if (existsSync(o.run)) rmSync(join(o.run, "handed"), { recursive: true, force: true }) },
  }
}
