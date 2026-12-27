// What the set-up of a computer made, kept for the next ones. Without it every
// step of every task installs the same packages again.
//
// Nobody has to say which files a set-up depends on: the computer is asked which
// ones it read (inside/setup.pl). As long as those are the same, what it made is
// copied in and the set-up does not run. It is only ever kept from a source that
// no task has touched, before anybody works in that computer, and each computer
// gets a copy, so nothing that one task does reaches another.
import { createHash } from "node:crypto"
import type { Recipe } from "./contract.ts"
import { finish, spawnDocker } from "./docker.ts"
import copyScript from "./inside/copy.pl" with { type: "text" }

/** Every path of a project as it was copied in, with what tells two versions of it apart: "folder", "link:" and where to, or the hash of a file. */
export type Listing = ReadonlyMap<string, string>

/** A set-up that is quicker than this is not worth keeping: copying takes about as long. */
export const worthMs = 3_000
/** Packages without a fixed version get newer ones after this at the latest. */
export const keptMs = 6 * 60 * 60_000
/** Kept at a time. One project has one set-up; a second one lives for as long as a change of its packages is under way. */
const most = 2
/** Room that stays free on the disk for the computers themselves, in MB. */
const reserveMb = 8_192
const copyMs = 180_000
const workers = 4

export type Basis = {
  /** Paths that have to be the same, with their version. */
  same: Map<string, string>
  /** Folders that have to hold the same names. */
  names: Map<string, string>
  /** What to copy: "work/...", "home/..." or "tmp/...". */
  made: string[]
}
type Kept = Basis & { /** Its volume. */ id: string; key: string; until: number; using: Set<Promise<unknown>> }

/** Everything besides the project's files that decides what a set-up makes. */
export function keyOf(imageId: string, { workdir, setup, env, secrets, allowHosts }: Recipe): string {
  return createHash("sha256").update(JSON.stringify([imageId, workdir, setup, Object.entries(env).sort(), [...secrets].sort(), [...allowHosts].sort()])).digest("hex")
}

const parentOf = (path: string): string => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "."
const namesOf = (listing: Listing): Map<string, string> => {
  const names = new Map<string, string[]>([[".", []]])
  for (const [path, version] of listing) {
    if (version === "folder" && !names.has(path)) names.set(path, [])
    const parent = parentOf(path), beside = names.get(parent)
    if (beside) beside.push(path.slice(parent === "." ? 0 : parent.length + 1))
    else names.set(parent, [path.slice(parent.length + 1)])
  }
  return new Map([...names].map(([folder, all]) => [folder, JSON.stringify(all.sort())]))
}

/** Reads the report of inside/setup.pl. Null when what the set-up did cannot be done again by copying. `traced` is whether reading a file shows at all. */
export function basisOf(report: string, listing: Listing, traced: boolean): Basis | null {
  const words = report.split("\0"), same = new Map<string, string>(), names = new Map<string, string>(), made: string[] = [], all = namesOf(listing)
  if (words.pop() !== "" || words.length % 2 !== 0) return null
  const folder = (path: string): void => {
    names.set(path, all.get(path) ?? "[]")
    // A program that looks for a file that is not there looks in the folders above as well.
    if (path !== ".") folder(parentOf(path))
  }
  const file = (path: string): void => { same.set(path, listing.get(path) ?? ""); folder(parentOf(path)) }
  for (let at = 0; at < words.length; at += 2) {
    const word = words[at], path = words[at + 1]!
    if (word === "gone") return null
    if (word === "made") made.push(path)
    else if (path === "." || listing.get(path) === "folder") folder(path)
    else {
      file(path)
      if (word === "changed") made.push(`work/${path}`)
    }
  }
  for (const [path, version] of listing) {
    if (version === "folder") { if (!traced) folder(path) }
    else if (!traced || version.startsWith("link:")) file(path)
  }
  return { same, names, made }
}

/** Whether the set-up would find the same in this project as in the one it was kept from. */
export function fits({ same, names, made }: Basis, listing: Listing): boolean {
  const all = namesOf(listing)
  if ([...same].some(([path, version]) => listing.get(path) !== version)) return false
  if ([...names].some(([folder, held]) => all.get(folder) !== held)) return false
  const own = made.filter(path => path.startsWith("work/")).map(path => path.slice(5)).filter(path => !same.has(path))
  // What was new then must not be there now, and where it goes has to be a folder.
  return own.every(path => (parentOf(path) === "." || listing.get(parentOf(path)) === "folder") && !listing.has(path))
}

export type Copying = { /** Name for the container that copies. */ name: string; lease: string; image: string; memoryMb: number; cpus: number; options: string[] }

export type KeptSetups = ReturnType<typeof keptSetups>

/** `make` and `drop` create and remove a volume. */
export function keptSetups(volumes: { make(lease: string): Promise<string>; drop(id: string): Promise<void> }, now: () => number = Date.now) {
  let kept: Kept[] = []

  async function copy(from: string, to: string, paths: string[], { name, image, memoryMb, cpus, options }: Copying, first: boolean): Promise<void> {
    const args = [
      "run", "--rm", "--interactive", "--name", name, ...options, ...(first ? ["--user", "0:0", "--cap-add", "CHOWN", "--cap-add", "SETUID", "--cap-add", "SETGID"] : ["--user", "1000:1000"]),
      // The computer does nothing meanwhile, so what it may use is free.
      "--memory", `${memoryMb}m`, "--memory-swap", `${memoryMb}m`, "--cpus", String(cpus), "--pids-limit", "32",
      "--mount", `type=volume,src=${from},dst=/from,readonly,volume-nocopy`, "--mount", `type=volume,src=${to},dst=/to,volume-nocopy`,
      "--entrypoint", "perl", image, "-e", copyScript, String(workers), ...(first ? [String(reserveMb)] : []),
    ]
    const child = spawnDocker(args), done = finish(child, args, copyMs)
    child.stdin.end(paths.map(path => `${path}\0`).join(""))
    if (await done !== "copied") throw new Error("Copying what the set-up made ended halfway.")
  }

  async function forget(gone: Kept[]): Promise<void> {
    kept = kept.filter(item => !gone.includes(item))
    for (const item of gone) {
      await Promise.allSettled(item.using)
      // One that cannot be removed now carries its time, so a later sweep finds it.
      await volumes.drop(item.id).catch(() => {})
    }
  }
  const find = (key: string, listing: Listing): Kept | undefined => kept.find(item => item.key === key && item.until > now() && fits(item, listing))

  return {
    /** Volumes that are kept. */
    ids: (): Set<string> => new Set(kept.map(item => item.id)),
    has: (key: string, listing: Listing): boolean => find(key, listing) !== undefined,
    /** Puts what a set-up made earlier into a computer. Null when there is nothing that fits, else the paths it wrote or began to write, and whether that worked. */
    async lay(key: string, listing: Listing, computer: string, copying: Copying): Promise<{ ok: boolean; paths: string[] } | null> {
      void forget(kept.filter(item => item.until <= now()))
      const item = find(key, listing)
      if (!item) return null
      const work = copy(item.id, computer, item.made, copying, false)
      item.using.add(work)
      try { await work; return { ok: true, paths: item.made } }
      catch { void forget([item]); return { ok: false, paths: item.made } }
      finally { item.using.delete(work) }
    },
    /** Keeps what the set-up made in this computer. It only spares time, so it never fails: it keeps nothing then. */
    async keep(key: string, basis: Basis, computer: string, copying: Copying): Promise<boolean> {
      let id: string | null = null
      try {
        id = await volumes.make(copying.lease)
        await copy(computer, id, basis.made, copying, true)
        const item: Kept = { ...basis, id, key, until: now() + keptMs, using: new Set() }, older = kept.filter(other => other.key === key)
        kept = [item, ...kept]
        void forget([...older, ...kept.filter(other => !older.includes(other)).slice(most)])
        return true
      } catch {
        if (id) await volumes.drop(id).catch(() => {})
        return false
      }
    },
    close: (): Promise<void> => forget(kept),
  }
}
