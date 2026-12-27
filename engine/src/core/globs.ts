// Path rules. Two questions matter: does a file match a glob, and can two globs
// ever name the same file. The second one decides who may write at the same time,
// so when it is unsure it says yes.

/** The same for every spelling that some file system treats as one file. */
export const fold = (path: string): string => path.toUpperCase().toLowerCase().normalize("NFD")
/** "src/" means everything in it, and "./src" is "src". */
const whole = (glob: string): string => { const plain = glob.replace(/^\.\//, ""); return plain.endsWith("/") ? `${plain}**` : plain }

/** What is wrong with a path from a task or profile, or null. Paths are relative to the repository. */
export function pathFault(path: string): string | null {
  if (!path.trim() || path.length > 300) return "is empty or too long"
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return "contains a character that is not allowed"
  if (path.startsWith("/") || path.startsWith("~") || /^[a-z]:/i.test(path)) return "must be relative to the repository"
  if (path.startsWith("!")) return "must say what is included, not what is left out"
  const parts = path.split("/")
  if (parts.some(part => part === "..")) return "leaves the repository"
  if (parts.some(part => part === "" || part === ".")) return "must be written without empty or \".\" parts"
  if (parts.some(part => fold(part) === ".git")) return "reaches into the repository's own data"
  if (!alternatives(path)) return "has braces that cannot be read"
  return null
}

/** Exact spelling. Used for what an agent is allowed to write. */
export const matches = (file: string, globs: readonly string[]): boolean =>
  globs.some(glob => glob === file || (!glob.startsWith("!") && new Bun.Glob(whole(glob)).match(file)))

/** Any spelling a file system could take for the same file. Used for what is protected. */
export const guards = (globs: readonly string[], file: string): boolean => matches(fold(file), globs.map(fold))

/** True when some file could match both globs. */
export function overlaps(a: string, b: string): boolean {
  const x = whole(fold(a)), y = whole(fold(b)), literal = /^[^*?[{]*/, start = literal.exec(x)![0], other = literal.exec(y)![0]
  // Most pairs already differ in the part before the first wildcard.
  if (!start.startsWith(other) && !other.startsWith(start)) return false
  const left = alternatives(x), right = alternatives(y)
  if (!left || !right) return true
  return left.some(x => right.some(y => meet(x.split("/"), y.split("/"), part => part === "**", samePart)))
}

/** The globs of a task that nobody else may write at the same time. Shared files are left out. */
export const exclusive = (globs: readonly string[], shared: readonly string[]): string[] =>
  globs.filter(glob => !shared.includes(glob) && !(!/[*?[{]/.test(glob) && matches(glob, shared)))

const samePart = (a: string, b: string): boolean =>
  meet([...characters(a)], [...characters(b)], char => char === "*", (x, y) => x === y || x === "?" || y === "?")

/** A character class can also be a literal file name, such as "[id].tsx", so it stands for any text. */
const characters = (part: string): string => part.replace(/\[[^\]]*\]/g, "*")

/** Whether two patterns share a match, where a star stands for any run of items. */
function meet<T>(a: T[], b: T[], star: (item: T) => boolean, same: (x: T, y: T) => boolean): boolean {
  let below: boolean[] = []
  for (let i = a.length; i >= 0; i--) {
    const row: boolean[] = []
    for (let j = b.length; j >= 0; j--) {
      const x = a[i], y = b[j]
      if (x === undefined && y === undefined) row[j] = true
      else if (x !== undefined && star(x)) row[j] = !!below[j] || (y !== undefined && !!row[j + 1])
      else if (y !== undefined && star(y)) row[j] = !!row[j + 1] || (x !== undefined && !!below[j])
      else row[j] = x !== undefined && y !== undefined && same(x, y) && !!below[j + 1]
    }
    below = row
  }
  return !!below[0]
}

/** Writes out {a,b}. Null when the braces are broken or stand for too many paths. */
function alternatives(glob: string): string[] | null {
  let open = [glob]
  const done: string[] = []
  while (open.length) {
    const next: string[] = []
    for (const item of open) {
      const found = /\{([^{}]*)\}/.exec(item)
      if (found) for (const choice of found[1]!.split(",")) next.push(item.slice(0, found.index) + choice + item.slice(found.index + found[0].length))
      else if (/[{}]/.test(item)) return null
      else done.push(item)
    }
    if (next.length + done.length > 64) return null
    open = next
  }
  return done
}
