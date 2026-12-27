// The kept data of a place: making room for it, copying, checking, putting back
// and looking at it. The same few steps for every kind of store.

import { chmodSync, closeSync, existsSync, lchownSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync } from "node:fs"
import { posix } from "node:path"
import { join } from "node:path"
import type { Copy, DataLook, DataStore, Digest, Moved, SetAside } from "../../../contract"
import { volumeName } from "../../../contract"
import { writeWhole } from "../../../../vault/src/sealed"
import { spelled, Stop, wordDigest } from "../../words"
import type { Box, BoxSpec, Mount } from "../box"
import type { HandedStore } from "../handed"
import type { Net } from "../net"
import { type Aside, type Inside, type InsideStore, MOST_TEXT, type Task, taker } from "./inside"
import { createPostgres, type PostgresStore } from "./postgres"

/** One place, as far as its data is concerned. `image` is any release of it: it only lends its system to the helper. */
export type Spot = { place: string; image: string; net: Net; network: string; stores: DataStore[]; memoryMb: number }

export interface Stores {
  /** Makes what is missing and starts the databases. Doing it again changes nothing. */
  ready(spot: Spot): Promise<void>
  mounts(spot: Spot): Mount[]
  /** What the product has to be told, such as the address of its database with the password in it. Handed over like a secret. */
  given(spot: Spot): Map<string, string>
  look(spot: Spot): Promise<DataLook>
  /** Writes a copy, opens it and counts. Nothing with its final name exists before that. */
  copy(spot: Spot, id: string): Promise<{ look: DataLook; stores: Copy["stores"] }>
  /** Puts a copy into the place. Whatever was there is gone, so a copy of that is made first. */
  restore(spot: Spot, id: string, from?: string): Promise<DataLook>
  empty(spot: Spot): Promise<void>
  /** Reads a whole copy again and compares it with what was written down when it was made. */
  check(place: string, id: string): { ok: boolean; note: string }
  /** What stands in the newer copy and not in the older one. It holds what customers entered: it is worked out in memory, given to whoever asked, and forgotten. */
  aside(spot: Spot, newer: string, older: string, moved: Moved[][]): Promise<Pick<SetAside, "tables" | "files">>
  dropCopy(place: string, id: string): void
  hasCopy(place: string, id: string): boolean
  /** In a running product, read from its own file system. */
  room(spot: Spot, container: string): Promise<{ store: string; usedMb: number; freeMb: number; sizeMb: number }[]>
  stop(spot: Spot): Promise<void>
  remove(spot: Spot): Promise<void>
}

export const PRODUCT = { uid: 1000, gid: 1000 }
export const PRODUCT_USER = `${PRODUCT.uid}:${PRODUCT.gid}`
const HELPER = { memoryMb: 384, cpus: 1, pids: 128 }
type Kept = Extract<DataStore, { kind: "files" | "sqlite" }>
const inside = (store: DataStore): store is Kept => store.kind === "files" || store.kind === "sqlite"
const isPostgres = (store: DataStore): store is Extract<DataStore, { kind: "postgres" }> => store.kind === "postgres"

export function createStores(o: { box: Box; home: string; /** A folder in memory. */ run: string; handed: HandedStore; /** Bun, or the program itself when it is one file. */ program: string; script: string | null }): Stores {
  const { box } = o, postgres: PostgresStore = createPostgres({ box, handed: o.handed })
  const folderOf = (place: string, id: string) => join(o.home, "copies", place, id)
  const things = (spot: Spot): InsideStore[] => spot.stores.filter(inside).map(store => ({ name: store.name, file: store.kind === "sqlite" ? posix.basename(store.path) : null }))
  const says = { copy: "The data could not be copied", look: "The data could not be read", restore: "The copy could not be put back", empty: "The data could not be cleared", aside: "What was set aside could not be read" }

  /** Runs one task beside the data. Its container has a name that follows from the place, so a second one cannot run at the same time. */
  async function run(spot: Spot, task: Task["do"], folder: string | null, mounts?: Mount[], moved?: Moved[][]): Promise<{ look: DataLook; bytes: number }> {
    const stores = things(spot), nothing = { look: { form: [], rows: [], sums: [] }, bytes: 0 }
    if (!stores.length) return nothing
    // Reading what was set aside changes nothing, so it may happen beside an order.
    const name = `dc-live-${spot.place}-${task === "aside" ? "aside" : "helper"}`
    const spec: BoxSpec = {
      name, image: spot.image, place: spot.place, what: "the helper for the data", network: null, user: PRODUCT_USER, settings: {}, handed: null, workdir: "/", limits: HELPER,
      command: ["/daychain/program", ...(o.script ? ["/daychain/inside.ts"] : ["live-inside"]), JSON.stringify({ do: task, stores, /* A command has an end. Without the names more is said to be new, and nothing is hidden. */ ...(moved && JSON.stringify(moved).length < 60_000 ? { moved } : {}) } satisfies Task)],
      mounts: [
        { file: o.program, to: "/daychain/program", read: true }, ...(o.script ? [{ file: o.script, to: "/daychain/inside.ts", read: true as const }] : []),
        ...(mounts ?? stores.map(store => ({ volume: volumeName(spot.place, store.name), to: `/data/${store.name}` }))),
        ...(folder ? [{ file: folder, to: task === "copy" ? "/out" : "/in", ...(task === "copy" ? {} : { read: true as const }) }] : []),
      ],
    }
    await box.remove(name)
    await box.create(spec)
    try {
      await box.start(name)
      const { code, timedOut, output } = await box.ended(name, task === "aside" ? 5 * 60_000 : 30 * 60_000)
      const line = output.split("\n").find(text => text.startsWith('{"ok"'))
      if (timedOut || code !== 0 || !line) throw new Stop(`${says[task]}. ${timedOut ? "It took too long." : code === 137 ? "It ran out of memory." : "The helper stopped."}`)
      const answer = JSON.parse(line) as Inside
      if (!answer.ok) throw new Stop(`${says[task]}: ${answer.says}.`)
      return answer
    } finally { await box.remove(name) }
  }

  const written = (place: string, id: string): { look: DataLook; stores: Copy["stores"]; data: DataStore[] } => JSON.parse(readFileSync(join(folderOf(place, id), "copy.json"), "utf8"))
  const join2 = (a: DataLook, b: DataLook): DataLook => ({ form: [...a.form, ...b.form], rows: [...a.rows, ...b.rows], sums: [...a.sums, ...b.sums] })
  const databases = (spot: Spot) => spot.stores.filter(isPostgres).map((store, i) => ({ store, address: spot.net.address(2 + i) }))

  const prepared = new Set<string>(), /** Copies that somebody reads right now. Their files are lent out, so nothing else takes them meanwhile. */ reading = new Map<string, Promise<void>>()
  const stores: Stores = {
    async ready(spot) {
      for (const store of spot.stores.filter(inside)) {
        const name = volumeName(spot.place, store.name)
        // Once for each start of the keeper. It takes a moment, and visitors may be waiting.
        if (prepared.has(name)) continue
        await box.volume(name, spot.place)
        // A new volume belongs to the administrator of the container. Only this short step has the right to change that.
        await owner(box, spot, name, PRODUCT_USER)
        prepared.add(name)
      }
      for (const { store, address } of databases(spot)) await postgres.ready(spot, store, address, () => owner(box, spot, volumeName(spot.place, store.name), postgres.user))
    },
    mounts: spot => spot.stores.filter(inside).map(store => ({ volume: volumeName(spot.place, store.name), to: store.kind === "sqlite" ? posix.dirname(store.path) : store.path })),
    given: spot => new Map(databases(spot).map(({ store, address }) => [store.setting, postgres.address(spot, store, address)])),
    async look(spot) {
      let { look } = await run(spot, "look", null)
      for (const { store } of databases(spot)) look = join2(look, await postgres.look(spot, store))
      return look
    },
    async copy(spot, id) {
      const final = folderOf(spot.place, id), part = `${final}.part`
      if (existsSync(join(final, "copy.json"))) return written(spot.place, id)
      stores.dropCopy(spot.place, id)
      mkdirSync(part, { recursive: true, mode: 0o711 })
      // Whatever the settings of this process are. The home of the keeper lets nobody else in.
      chmodSync(part, 0o711)
      give(part)
      let { look } = await run(spot, "copy", part).finally(() => takeBack(part))
      for (const { store } of databases(spot)) look = join2(look, await postgres.copy(spot, store, join(part, `${store.name}.dump`)))
      const facts: Copy["stores"] = spot.stores.filter(store => store.kind !== "elsewhere").map(store => { const { bytes, sha256 } = weigh(isPostgres(store) ? join(part, `${store.name}.dump`) : join(part, store.name)); return { name: store.name, bytes, sha256 } })
      writeWhole(join(part, "copy.json"), Buffer.from(spelled({ look, stores: facts, data: spot.stores })))
      renameSync(part, final)
      return { look, stores: facts }
    },
    async restore(where, id, from = where.place) {
      if (!stores.hasCopy(from, id)) throw new Stop("That copy is not there any more.")
      await reading.get(from)
      // The stores that were copied, also when the version of today keeps something else.
      const spot = { ...where, stores: written(from, id).data }
      const folder = folderOf(from, id)
      takeBack(folder)
      // The helper is another user than the keeper. It gets the files for this moment, and never the list of what is in them.
      for (const store of things(spot)) if (existsSync(join(folder, store.name))) give(join(folder, store.name))
      let { look } = await run(spot, "restore", folder).finally(() => takeBack(folder))
      for (const { store } of databases(spot)) look = join2(look, await postgres.restore(spot, store, join(folder, `${store.name}.dump`)))
      if (spelled(look) !== spelled(written(from, id).look)) throw new Stop("What was put back is not what was copied.")
      return look
    },
    async empty(spot) {
      await run(spot, "empty", null)
      for (const { store } of databases(spot)) await postgres.empty(spot, store)
    },
    check(place, id) {
      if (!stores.hasCopy(place, id)) return { ok: false, note: "The copy is not there any more." }
      const { stores: facts } = written(place, id), folder = folderOf(place, id)
      takeBack(folder)
      const wrong = facts.filter(fact => { const at = [join(folder, fact.name), join(folder, `${fact.name}.dump`)].find(existsSync); return !at || weigh(at).sha256 !== fact.sha256 })
      return wrong.length ? { ok: false, note: "The copy is not what it was when it was made." } : { ok: true, note: "It is still exactly what was opened and counted when it was made." }
    },
    async aside(where, newer, older, moved) {
      await reading.get(where.place)
      const work = (async () => {
        for (const id of [newer, older]) if (!stores.hasCopy(where.place, id)) throw new Stop("That copy is not there any more.")
        const spot = { ...where, stores: written(where.place, newer).data }, mine = things(spot), out = join(o.run, `aside-${where.place}`), found: Aside = { tables: [], files: [] }
        const at = (id: string, name: string) => join(folderOf(where.place, id), name)
        if (mine.length) {
          rmSync(out, { recursive: true, force: true })
          mkdirSync(out, { recursive: true, mode: 0o700 })
          const lent = mine.flatMap(({ name }) => [{ at: at(newer, name), to: `/in/${name}` }, { at: at(older, name), to: `/then/${name}` }]).filter(one => existsSync(one.at))
          try {
            for (const one of [...lent, { at: out }]) { takeBack(one.at); give(one.at) }
            await run(spot, "aside", null, [{ file: out, to: "/out" }, ...lent.map(one => ({ file: one.at, to: one.to, read: true as const }))], moved)
            takeBack(out)
            const answer = JSON.parse(readFileSync(join(out, "aside.json"), "utf8")) as Aside
            found.tables.push(...answer.tables)
            found.files.push(...answer.files)
          } finally { for (const one of [...lent, { at: out }]) takeBack(one.at); rmSync(out, { recursive: true, force: true }) }
        }
        const take = taker({ left: MOST_TEXT })
        for (const { store } of databases(spot)) found.tables.push(...(await postgres.aside(spot, store, at(newer, `${store.name}.dump`), at(older, `${store.name}.dump`), take, moved)))
        return found
      })()
      const over = work.then(() => {}, () => {})
      reading.set(where.place, over)
      void over.then(() => { if (reading.get(where.place) === over) reading.delete(where.place) })
      return work
    },
    dropCopy: (place, id) => { for (const end of ["", ".part"]) { const at = folderOf(place, id) + end; if (existsSync(at)) takeBack(at); rmSync(at, { recursive: true, force: true }) } },
    hasCopy: (place, id) => existsSync(join(folderOf(place, id), "copy.json")),
    async room(spot, container) {
      // du ends with an error as soon as there is one folder that it may not open, and still says the sum of the others.
      const found = []
      for (const store of spot.stores.filter(inside)) {
        const path = store.kind === "sqlite" ? posix.dirname(store.path) : store.path
        const [used, disk] = [await box.exec(container, ["sh", "-c", 'du -sk "$1" 2>/dev/null || true', "sh", path]), await box.exec(container, ["df", "-Pk", path])]
        const [, size = "0", , free = "0"] = disk.split("\n").at(-1)!.trim().split(/\s+/)
        found.push({ store: store.name, usedMb: parseInt(used) / 1024 || 0, freeMb: Number(free) / 1024 || 0, sizeMb: Number(size) / 1024 || 0 })
      }
      for (const { store } of databases(spot)) found.push({ store: store.name, ...(await postgres.room(spot, store)) })
      return found
    },
    stop: async spot => { for (const { store } of databases(spot)) await postgres.stop(spot, store) },
    async remove(spot) {
      for (const { store } of databases(spot)) await postgres.remove(spot, store)
      for (const store of spot.stores) if (store.kind !== "elsewhere") { await box.dropVolume(volumeName(spot.place, store.name)); prepared.delete(volumeName(spot.place, store.name)) }
    },
  }
  return stores
}

/** Files of a copy belong to the keeper. From the outside in, so that it also works after a stop in the middle. */
function takeBack(path: string): void {
  const me = process.getuid?.() ?? PRODUCT.uid, info = lstatSync(path)
  if (info.uid !== me) lchownSync(path, me, process.getgid!())
  if (!info.isDirectory()) return
  for (const name of readdirSync(path)) takeBack(join(path, name))
}
/** From the inside out: a folder that is given away cannot be entered any more. */
function give(path: string): void {
  if ((process.getuid?.() ?? PRODUCT.uid) === PRODUCT.uid) return
  if (lstatSync(path).isDirectory()) for (const name of readdirSync(path)) give(join(path, name))
  lchownSync(path, PRODUCT.uid, PRODUCT.gid)
}

/** Gives a volume to the user that will work with it. The one container that runs with a right, for a moment and without a network. */
async function owner(box: Box, spot: Spot, volume: string, user: string): Promise<void> {
  const name = `dc-live-${spot.place}-owner`
  await box.remove(name)
  await box.create({
    name, image: spot.image, place: spot.place, what: "the step that hands over a volume", network: null, user: "0:0", settings: {}, handed: null, workdir: "/", limits: { memoryMb: 64, cpus: 1, pids: 16 }, rights: ["CHOWN"],
    command: ["chown", user, "/data"], mounts: [{ volume, to: "/data" }],
  })
  try {
    await box.start(name)
    if ((await box.ended(name, 60_000)).code !== 0) throw new Stop("The room for the data could not be prepared.")
  } finally { await box.remove(name) }
}
function weigh(path: string): { bytes: number; sha256: Digest } {
  const sums: string[] = []
  let bytes = 0
  for (const file of [...new Bun.Glob("**").scanSync({ cwd: path.endsWith(".dump") ? posix.dirname(path) : path, dot: true, onlyFiles: true })].filter(name => !path.endsWith(".dump") || name === posix.basename(path)).sort()) {
    // In pieces, because a copy can be larger than the memory.
    const from = openSync(join(path.endsWith(".dump") ? posix.dirname(path) : path, file), "r"), hash = new Bun.CryptoHasher("sha256"), part = Buffer.alloc(1024 * 1024)
    try { for (let size; (size = readSync(from, part)) > 0; bytes += size) hash.update(part.subarray(0, size)) } finally { closeSync(from) }
    sums.push(`${file}\n${hash.digest("hex")}`)
  }
  return { bytes, sha256: wordDigest(sums.join("\n")) }
}
