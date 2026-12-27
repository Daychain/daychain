// Finds out where a path really leads inside a computer. The computer is asked,
// because only it can follow its own links; the answer is checked here.

import { posix } from "node:path"
import type { Computer } from "../contract.ts"
import { Denied } from "./result.ts"

export type Place = {
  kind: "file" | "folder" | "missing" | "other"
  size: number
  /** Absolute path inside the computer, with every link followed. */
  real: string
  /** The same place, relative to the project. This is what globs are matched on. */
  path: string
}

// Runs with the path and the project folder as arguments, never as part of the script.
export const lookScript = `p=$1; rest=
while [ ! -e "$p" ] && [ ! -L "$p" ]; do rest="/\${p##*/}$rest"; p=\${p%/*}; [ -n "$p" ] || p=/; done
[ -e "$p" ] || { echo broken; exit 0; }
real=$(readlink -f "$p") && root=$(readlink -f "$2") || exit 1
size=0
if [ -n "$rest" ]; then [ -d "$real" ] && kind=missing || kind=other
elif [ -d "$real" ]; then kind=folder
elif [ -f "$real" ]; then kind=file; size=$(wc -c < "$real")
else kind=other; fi
printf '%s\\n' "$kind" "$size" "$root" "$real$rest"`

const outside = (asked: string) => new Denied(`${JSON.stringify(asked.slice(0, 200))} is outside the project. Use a path inside it, for example "src/index.ts".`)

/** Turns what the model wrote into an absolute path in the project, before links are considered. */
function inProject(workdir: string, asked: string): string {
  if (/[\0-\x1f\x7f]/.test(asked)) throw new Denied("A path may not contain control characters.")
  if (asked.startsWith("~")) throw outside(asked)
  const path = posix.resolve(workdir, asked)
  if (!within(posix.resolve(workdir), path)) throw outside(asked)
  return path
}

export async function look(computer: Computer, asked: string): Promise<Place> {
  const path = inProject(computer.recipe.workdir, asked)
  const seen = await computer.exec(["sh", "-c", lookScript, "look", path, computer.recipe.workdir], { timeoutMs: 20_000 })
  const [kind, size, root, real, ...rest] = seen.stdout.split("\n")
  if (kind === "broken") throw new Denied(`${JSON.stringify(asked)} is a link that leads nowhere.`)
  if (seen.exitCode !== 0 || !root || !real || rest.join("") !== "") throw new Error(`Could not look up a path: ${seen.stderr.slice(0, 300)}`)
  if (!within(root, real)) throw outside(asked)
  return { kind: kind as Place["kind"], size: Number(size), real, path: posix.relative(root, real) }
}

const within = (root: string, path: string) => path === root || path.startsWith(root === "/" ? "/" : `${root}/`)
