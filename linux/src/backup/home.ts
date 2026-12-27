// Where the data of a factory is. On a server the setup makes a data folder with `live` in it, a link to data-1, and DAYCHAIN_HOME is that link. On a
// computer the state folder was there first and is an ordinary folder. What a copy, an update and a restore need lies beside it then, in
// "<state folder>.keep", and `live` there leads to the state folder. When other data takes its place for the first time, it moves in as data-1 and leaves
// a link where it was.

import { existsSync, lstatSync, readdirSync, renameSync, rmSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"
import { flush, point, pointsAt } from "../update/files"

const KEEP = ".keep"
/** The name that the data of a computer gets when it moves in. */
const FIRST = "data-1"

export const keepOf = (home: string): string => home + KEEP
/** What DAYCHAIN_HOME is for the service of this data folder. */
export const homeOf = (data: string): string => (data.endsWith(KEEP) ? data.slice(0, -KEEP.length) : join(data, "live"))

/** The name of the present data, also while it has not moved in yet. */
export function nameOf(data: string): string | null {
  const at = pointsAt(join(data, "live"))
  return at !== null && at === homeOf(data) ? FIRST : at
}
export const namesIn = (data: string): string[] => [...readdirSync(data), nameOf(data) ?? ""]

/** Until the data moves in, `live` holds the whole path of the state folder. When somebody has moved both to another place, it still says the old one. */
export function follow(data: string): void {
  const live = join(data, "live"), at = pointsAt(live), home = homeOf(data)
  if (at === null || !isAbsolute(at) || at === home || existsSync(join(data, FIRST)) || !lstatSync(home, { throwIfNoEntry: false })?.isDirectory()) return
  point(live, home)
}

/** Nobody may have anything open in it. It can be interrupted anywhere and begun again: `step` is told after each thing that is done. */
export function moveIn(data: string, step: (name: string) => void = () => {}): void {
  const live = join(data, "live"), home = homeOf(data), first = join(data, FIRST)
  if (home === live) return
  follow(data)
  const at = pointsAt(live)
  if (at !== null && isAbsolute(at)) {
    if (!existsSync(first)) {
      try { renameSync(home, first) } catch (error) {
        if ((error as { code?: string }).code === "EXDEV" || (error as { code?: string }).code === "EBUSY") throw new Error(`${home} is a disk of its own, so other data cannot take its place. Nothing was changed.`)
        throw error
      }
      flush(dirname(home))
      flush(data)
      // From here to the last step the state folder is not where everybody looks for it. Whatever starts then has to come here first: finishMove().
      step("moved in")
    }
    point(live, FIRST)
    step("live leads to it")
  }
  if (pointsAt(home) === live) return
  const there = lstatSync(home, { throwIfNoEntry: false })
  // One that leads to where both were before somebody moved them.
  if (there?.isSymbolicLink() && pointsAt(home)!.endsWith(join(KEEP, "live"))) rmSync(home)
  else if (there) {
    // Whoever started something in between has made an empty state folder. With a record in it, it is no leftover, and a person has to look.
    if (existsSync(join(home, "control.db"))) throw new Error(`There is data in ${home} and in ${data}, and nobody can tell which of them counts. Nothing was changed. Move one of the two away, and start Daychain again.`)
    renameSync(home, join(data, `stray-${Date.now()}.partial`))
    step("empty one away")
  }
  point(home, live)
  step("linked")
}

/** Whether moveIn() began and did not come to its end. Then the state folder is not where everybody looks for it, and whoever makes one there makes a second one. */
export function isHalfMoved(data: string): boolean {
  const live = join(data, "live"), at = pointsAt(live), home = homeOf(data)
  return home !== live && at !== null && (!isAbsolute(at) || existsSync(join(data, FIRST))) && pointsAt(home) !== live
}
/** Ends what moveIn() began and could not finish. Before anything looks for the state folder, or makes one. */
export function finishMove(data: string): void {
  follow(data)
  const at = pointsAt(join(data, "live"))
  // As long as it leads to the state folder and nothing has moved in, nothing was begun.
  if (at !== null && (!isAbsolute(at) || existsSync(join(data, FIRST)))) moveIn(data)
}
