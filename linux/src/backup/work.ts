// The factory's side of update, backup and restore: a process of the factory's own user, and the only one that opens
// anything in the factory's data folder. The administrator's command starts it as `daychain server:data <word> <folder>`.
// What it prints is one line of JSON, or a parcel; what goes wrong is one sentence on standard error, and 1.

import { existsSync, readdirSync, realpathSync, renameSync, statfsSync, statSync } from "node:fs"
import { join } from "node:path"
import { build } from "../restore/build"
import { signOut } from "../restore/sign-ins"
import { tryOut } from "../restore/try"
import { flush, onlyOne, plainly, point, pointsAt, remove } from "../update/files"
import { FOR } from "../update/hands"
import { hold, release } from "../update/hold"
import type { HoldForWork } from "../contract"
import { putBack, save, savedIn, sizeOf } from "./databases"
import { elsewhere } from "./elsewhere"
import { homeOf, moveIn, nameOf, namesIn } from "./home"
import { pack } from "./pack"
import { survey } from "./survey"

export type Look = { /** The folder that `live` points to, for example "data-1". Null when there is none. */ live: string | null; databases: number; all: number; free: number; /** The copies of databases that are whole. */ saved: string[] }

const words: Record<string, (data: string, ...args: string[]) => unknown> = {
  look(data): Look {
    const live = join(data, "live"), disk = statfsSync(data), free = disk.bavail * disk.bsize, saved = savedIn(data)
    if (!existsSync(live)) return { live: nameOf(data), databases: 0, all: 0, free, saved }
    const { databases, files, repositories } = survey(realpathSync(live))
    const size = (folder: string): number => readdirSync(folder, { recursive: true, withFileTypes: true }).reduce((sum, item) => sum + (item.isFile() ? statSync(join(item.parentPath, item.name), { throwIfNoEntry: false })?.size ?? 0 : 0), 0)
    const own = sizeOf(live, databases)
    return { live: nameOf(data), databases: own, all: own + sizeOf(live, files) + [...repositories.map(name => join(live, name)), ...elsewhere(live).here.map(({ at }) => join(at, ".git")).filter(git => statSync(git, { throwIfNoEntry: false })?.isDirectory())].reduce((sum, folder) => sum + size(folder), 0), free, saved }
  },

  hold: (data, reason = "update") => hold(join(data, "live"), reason as HoldForWork),
  release: data => release(join(data, "live"), "update"),

  save: (data, id) => save(realpathSync(join(data, "live")), join(data, `before-${id}`)),
  "put-back": (data, id) => putBack(join(data, `before-${id}`), realpathSync(join(data, "live"))),
  /** Throws away what a command that is finished, or was interrupted, left behind. `kept` is the way back that stays. */
  tidy(data, kept) { for (const name of readdirSync(data)) if ((name.startsWith("before-") && name !== `before-${kept}`) || name.endsWith(".partial")) remove(join(data, name)) },

  pack: data => pack(realpathSync(join(data, "live")), join(data, "backup.partial"), 1),
  async build(data) {
    const names = namesIn(data), name = `data-${1 + Math.max(0, ...names.map(name => Number(/^data-(\d+)/.exec(name)?.[1] ?? 0)))}`, half = join(data, `${name}.partial`)
    return { name, ...await build(Bun.stdin.stream(), half, join(data, "live"), { final: name, home: homeOf(data) }) }
  },
  /** The same for trying a copy out. Nothing of it stays. */
  try: data => tryOut(Bun.stdin.stream(), join(data, "try.partial")),
  /** Until it has its name, `tidy` takes it away. */
  name: (data, name) => {
    renameSync(join(data, `${name}.partial`), join(data, name!))
    flush(data)
  },
  "sign-out": (data, name) => ({ signedOut: signOut(join(data, name!), join(data, "live")) }),
  switch(data, name) {
    moveIn(data)
    if (!existsSync(join(data, name!))) throw new Error(`There is no data called ${name}.`)
    point(join(data, "live"), name!)
  },
  drop: (data, name) => { if (pointsAt(join(data, "live")) !== name) remove(join(data, name!)) },
}

/** `args` is what follows "server:data". Gives the exit code. */
export async function work(args: string[]): Promise<0 | 1 | 2> {
  const [word = "", data = "", ...more] = args, run = Object.hasOwn(words, word) ? words[word] : undefined
  if (!run || !data.startsWith("/") || more.some(name => !/^[a-z0-9-]{1,40}$/.test(name))) {
    process.stderr.write("Daychain's own server commands start this. It is not for people.\n")
    return 2
  }
  try {
    process.umask(0o077)
    // A command that was killed may have left one behind that is still busy. Two of them would undo each other's work.
    const lock = word === "look" ? null : onlyOne(join(data, "command.lock"), new Error("Another server command is still busy with this factory's data. Try again in a minute."), 60_000)
    try {
      // It may have waited for the lock or for its own start while its command was killed. What it was to do is over then.
      if (String(process.ppid) !== process.env[FOR]) throw new Error("The command that this belongs to has ended.")
      const said = await run(data, ...more)
      if (word !== "pack") process.stdout.write(`${JSON.stringify(said ?? {})}\n`)
    } finally { lock?.release() }
    return 0
  } catch (error) {
    process.stderr.write(`${plainly(error)}\n`)
    return 1
  }
}
