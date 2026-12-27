// The files of a project at a commit, for the app, for people and for agents outside. They are read from the objects of its repository and never from
// its folder: there a link can lead anywhere on this computer, and what nobody has put into a commit is no one else's business.
//
// Only what is in the branch of the factory can be read, at any commit of it. A stash, a branch of a person and what was thrown away have commits as
// well, and for whoever asks for one of those there is no such commit.
//
// What is kept back is what the engine does not give to its agents either (engine/src/computer/source.ts), and files that mostly hold sign-ins. What
// looks like a key inside of an ordinary file, or stands behind a name such as DB_PASSWORD, is taken out where it stands. Nobody is told that words were found in something that was kept back or taken out: with that somebody could find
// a key letter by letter.

import { existsSync, rmSync } from "node:fs"
import { join, posix } from "node:path"
import type { Handlers } from "../../../api/contract"
import { cut, quote } from "../../../api/src/words"
import { namedSecrets } from "../../../engine/src/computer/secrets"
import { isSettings, secretInside, signInByName } from "../../../engine/src/computer/source"
import { CommandError, locate, type Scratch, withScratch } from "../../../engine/src/git/command"
import { nameProblem } from "../../../engine/src/git/names"
import { secretsIn } from "../../../engine/src/secrets"
import { no } from "../no"
import type { Log } from "../parts"
import type { Id } from "../protocol"
import { DEMO, type Projects } from "./index"

const MB = 1024 ** 2
/** Of one file. What is larger is no text that somebody reads here. */
const FILE_MOST = 2 * MB
/** Of one answer, below what its form allows, because a line is given whole. */
const TEXT_MOST = 190_000, LINES_MOST = 2_000, LINE_MOST = 5_000, EXCERPT = 300
const PLACES_MOST = 1_000, LOOKED_MOST = 64 * MB, LISTS_MOST = 64 * MB
const QUICK = { timeoutMs: 20_000 }
/** Each reading starts a few programs. The others wait for their turn, and when too many wait they are told so. */
const SIDE_BY_SIDE = 4, WAITING_MOST = 40

type Entry = { path: string; kind: "file" | "folder" | "link" | "repository"; oid: string }
type Place = { git: Scratch; commit: string }
export type RepositoryOptions = { home: string; projects: Projects; log: Log; /** Takes out the secrets that the vault knows. */ hide(text: string): string }

export function repositoryHandlers({ home, projects, log, hide }: RepositoryOptions): Handlers {
  const work = join(home, "run", "read")
  // Whatever a service that was killed left behind.
  rmSync(work, { recursive: true, force: true })

  let busy = 0
  const waiting: (() => void)[] = []
  async function inTurn<T>(use: () => Promise<T>): Promise<T> {
    if (busy < SIDE_BY_SIDE) busy++
    else if (waiting.length >= WAITING_MOST) no("slow-down", "Too many files are being read at this moment. Try again in a few seconds.", { retry: 3 })
    else await new Promise<void>(go => waiting.push(go))
    try { return await use() } finally { const next = waiting.shift(); if (next) next(); else busy-- }
  }

  /** `asked`: the commit that somebody named. Left out: the newest one of the branch. */
  function reading<T>(project: Id, asked: string | undefined, use: (place: Place) => Promise<T>): Promise<T> {
    if (project === DEMO.id) no("not-now", "The example is not a real project, so it has no files.")
    const row = projects.row(project), part = projects.part(project), folder = part?.path ?? row.folder ?? no("not-now", "Nobody has said yet in which folder this project is.")
    if (row.state === "making") no("not-now", "It is still being copied.")
    // Without this git would look for a repository in the folders above it.
    if (!existsSync(join(folder, ".git"))) no("not-now", "The repository of this project is not there at the moment.")
    return inTurn(async () => {
      try {
        return await withScratch(await locate(folder, work), false, async git => use({ git, commit: await commitIn(git, part?.profile.branch ?? null, asked) }))
      } catch (error) {
        if (error instanceof CommandError && / because it (took too long|produced too much output)$/.test(error.what)) return no("too-large", "This takes too long to look through. Ask for one folder, or for less at once.")
        if (error instanceof CommandError || (error instanceof Error && error.message.includes("cannot be used as a git repository"))) {
          log.add("warning", "service", `The repository of ${project} could not be read: ${error.message}`)
          return no("not-now", "The repository of this project cannot be read at the moment. The log of the service says why.")
        }
        throw error
      }
    })
  }

  return {
    "projects.files": {
      async run({ project, path = "", commit, after, limit = 50 }) {
        const from = pageIn(after)
        return reading(project, from?.commit ?? commit, async place => {
          const folder = plainPath(path), here = folder ? await find(place, folder) : null
          if (here && here.kind !== "folder") return no("wrong", await instead(place, here, "folder"), { at: "path" })
          const all = entriesIn(await place.git.git(["ls-tree", "-z", here?.oid ?? place.commit], { ...QUICK, maxBytes: LISTS_MOST }), folder).sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder"))
          const skip = from?.given ?? 0, page = all.slice(skip, skip + limit), sizes = await sizesOf(place, page.filter(({ kind }) => kind === "file"))
          const items = []
          for (const entry of page) {
            const to = entry.kind === "link" ? await leadsTo(place, entry) : null
            items.push({ path: masked(entry.path), kind: entry.kind, bytes: sizes.get(entry.oid) ?? null, to: to === null ? null : masked(to), kept: keptBack(entry.path, entry.kind) ?? (entry.kind === "link" && to === null ? OUT : entry.kind === "repository" ? ANOTHER : null) })
          }
          return { items, next: skip + page.length < all.length ? pageAt(skip + page.length, place.commit) : null, mark: null, commit: place.commit }
        })
      },
    },
    "projects.read": {
      run: async ({ project, path, commit, from = 1, lines = LINES_MOST }) => reading(project, commit, async place => {
        const file = plainPath(path) || no("wrong", "Say which file.", { at: "path" }), entry = await find(place, file)
        if (entry.kind !== "file") return no("wrong", await instead(place, entry, "file"), { at: "path" })
        const bytes = (await sizesOf(place, [entry])).get(entry.oid) ?? no("not-now", `${quote(file)} is not in the copy of the repository on the factory's computer.`)
        if (bytes > FILE_MOST) return no("too-large", `${quote(file)} has ${inMb(bytes)}, and files up to ${inMb(FILE_MOST)} are read here. projects.result gives the whole repository.`)
        const raw = (await contentsOf(place, [entry])).get(entry.oid)!
        if (secretInside(posix.basename(file), bytes, raw)) return no("refused", `${quote(file)} holds what looks like a key or a token, so it is not given.`, { next: "" })
        const text = textIn(raw) ?? no("wrong", `${quote(file)} is no text. It has ${bytes < 10_000 ? `${bytes} bytes` : inMb(bytes)}.`, { at: "path" }), all = linesOf(hide(masked(text, file)))
        if (from > Math.max(1, all.length)) return no("wrong", `${quote(file)} has ${all.length === 1 ? "one line" : `${all.length} lines`}.`, { at: "from" })
        const given: string[] = []
        let long = 0
        for (const line of all.slice(from - 1, from - 1 + Math.min(lines, LINES_MOST))) {
          const shown = line.length > LINE_MOST ? `${cut(line, LINE_MOST)} (${line.length - LINE_MOST} more letters in this line)` : line
          if (given.length && long + shown.length > TEXT_MOST) break
          given.push(shown)
          long += shown.length + 1
        }
        const next = from + given.length
        return { path: file, commit: place.commit, text: given.join("\n"), from, next: next <= all.length ? next : null, lines: all.length }
      }),
    },
    "projects.search": {
      async run({ project, words, path = "", commit, after, limit = 50 }) {
        if (/\p{Cc}/u.test(words) || !words.trim()) no("wrong", "Search for words that stand in one line.", { at: "words" })
        const from = pageIn(after)
        return reading(project, from?.commit ?? commit, async place => {
          const { git, commit } = place, inside = plainPath(path), low = words.toLowerCase(), skip = from?.given ?? 0, wanted = skip + limit + 1
          const here = inside ? await find(place, inside) : null
          if (here && (here.kind === "link" || here.kind === "repository")) return no("wrong", await instead(place, here, "folder"), { at: "path" })
          const all = entriesIn(await git.git(["ls-tree", "-r", "-z", commit], { ...QUICK, maxBytes: LISTS_MOST }), "")
            .filter(({ path, kind }) => kind === "file" && (!inside || path === inside || path.startsWith(`${inside}/`)) && keptBack(path) === null)
          // Words with a slash are looked for in the whole path. Otherwise a folder with that name would name everything that is in it.
          const found: { path: string; line: number | null; text: string }[] = all.filter(({ path }) => (low.includes("/") ? path : posix.basename(path)).toLowerCase().includes(low)).map(({ path }) => ({ path: masked(path), line: null, text: cut(masked(path), EXCERPT) }))
          // Git finds the files, and only knows small and large letters of English. The lines are found here, in what may be shown.
          const spelled = [...new Set([words, low, words.toUpperCase()])].flatMap(word => ["-e", word])
          const { out } = await git.code(["grep", "-l", "-z", "-I", "-F", "-i", "--no-textconv", ...spelled, commit, ...(inside ? ["--", inside] : [])], { ...QUICK, ok: [0, 1], maxBytes: LISTS_MOST })
          const named = new Set(out.toString("utf8").split("\0").filter(Boolean).map(name => name.slice(commit.length + 1))), hits = all.filter(({ path }) => named.has(path)), sizes = await sizesOf(place, hits)
          let looked = 0, short = false
          for (let at = 0; at < hits.length && found.length < Math.min(wanted, PLACES_MOST + 1); at += 20) {
            const some = hits.slice(at, at + 20).filter(({ oid }) => (sizes.get(oid) ?? Infinity) <= FILE_MOST), contents = await contentsOf(place, some)
            for (const { path, oid } of some) {
              const raw = contents.get(oid)!, text = secretInside(posix.basename(path), raw.length, raw) ? null : textIn(raw)
              if (text !== null) for (const [i, line] of linesOf(hide(masked(text, path))).entries()) { const where = line.toLowerCase().indexOf(low); if (where >= 0) found.push({ path: masked(path), line: i + 1, text: around(line, where, words.length) }) }
              looked += raw.length
            }
            if (looked > LOOKED_MOST) { short = true; break }
          }
          const most = found.length > PLACES_MOST, items = found.slice(skip, Math.min(skip + limit, PLACES_MOST)), next = skip + items.length
          return {
            items, next: items.length && next < Math.min(found.length, PLACES_MOST) ? pageAt(next, commit) : null, mark: null, commit,
            note: most && next >= PLACES_MOST ? `Only the first ${PLACES_MOST.toLocaleString("en-US")} places are given. Take more words, or one folder.` : short ? "There is more than can be looked through at once. Take one folder." : null,
          }
        })
      },
    },
  }
}

// ── Commits ──────────────────────────────────────────────────────────────────

async function commitIn(git: Scratch, branch: string | null, asked: string | undefined): Promise<string> {
  const answer = async (...given: Parameters<Scratch["code"]>): Promise<string | null> => { const { code, out } = await git.code(...given); return code === 0 ? out.toString("utf8").trim() : null }
  // The exact name of a branch and nothing that git would understand as something else. Before the factory has a branch it is what the person has.
  const own = branch === null ? null : await git.refs(["show-ref", "--verify", "--hash", `refs/heads/${branch}`], { ...QUICK, ok: [0, 1, 128] })
  const first = own?.code === 0 ? own : await git.refs(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], { ...QUICK, ok: [0, 1, 128], env: { GIT_NO_REPLACE_OBJECTS: "1" } })
  const newest = first.code === 0 ? first.out.toString("utf8").trim() : no("not-now", "Nothing is in this project yet: its repository has no commit.")
  if (asked === undefined) return newest
  if (!/^[0-9a-f]{7,64}$/i.test(asked)) return no("wrong", "A commit is named by its number, for example 4f1d2aa.", { at: "commit" })
  // Looked for among the objects alone, where no branch can have a name that reads like a number.
  const commit = await answer(["rev-parse", "--verify", "--quiet", "--end-of-options", `${asked.toLowerCase()}^{commit}`], { ...QUICK, ok: [0, 1, 128] })
  const known = commit !== null && (await git.code(["merge-base", "--is-ancestor", commit, newest], { ...QUICK, ok: [0, 1, 128] })).code === 0
  return known ? commit : no("not-found", `There is no commit ${asked} in ${own?.code === 0 ? `the branch ${branch} of ` : ""}this project.`, { at: "commit", next: "Leave the commit out to read the newest one." })
}

/** The cursor of a page: how many were given, and at which commit. */
const pageAt = (given: number, commit: string): string => `p_${given}_${commit}`
function pageIn(after: string | undefined): { given: number; commit: string } | null {
  if (after === undefined) return null
  const [, given, commit] = /^p_(\d{1,7})_([0-9a-f]{40,64})$/.exec(after) ?? no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" })
  return { given: Number(given), commit: commit! }
}

// ── Paths ────────────────────────────────────────────────────────────────────

const OUT = "It leads out of the project, and nothing outside of it is read.", ANOTHER = "It is another repository inside of this one. Its files are not a part of this project."

const LOOK = "projects.files shows what is in the project."
/** As a person types a folder: "./src/" is "src". Anything else that is no plain path is refused and never put right. */
function plainPath(path: string): string {
  const plain = path.replace(/^(\.\/)+/, "").replace(/\/$/, ""), fault = plain === "" || plain === "." ? (path.startsWith("/") ? nameProblem(path) : null) : nameProblem(plain)
  // The rule was written for whoever changes files, and here somebody only reads.
  if (fault) no("wrong", plain.split("/").some(part => part.toLowerCase() === ".git") ? `${quote(path, 200)} belongs to git itself, and that is not given.` : fault, { at: "path" })
  return plain === "." ? "" : plain
}
/** Files that agents get in their computers, because a product may need them to run, and that nobody has to read from afar. A folder with such a name is code. */
const mostlySignIns = /^credentials(\.(json|ya?ml|ini|csv|txt|toml))?$|^env\.(?!([cm]?[jt]sx?|d\.ts|py|rb|go|rs|java|kt|swift|php|example|sample|template|md)$)[\w.-]+$|\.tfvars(\.json)?$|\.tfstate(\.[\w.-]+)?$/i
/** Why something with this name is not given, or null. */
const keptBack = (path: string, kind: Entry["kind"] = "file"): string | null => (path.split("/").some(signInByName) || (kind === "file" && mostlySignIns.test(posix.basename(path))) ? "It usually holds sign-ins or keys." : nameProblem(path) ? "Its name cannot be shown safely." : null)

function entriesIn(out: Buffer, folder: string): Entry[] {
  return out.toString("utf8").split("\0").filter(Boolean).map(line => {
    const tab = line.indexOf("\t"), [mode, type, oid] = line.slice(0, tab).split(" ")
    return { path: `${folder ? `${folder}/` : ""}${line.slice(tab + 1)}`, kind: mode === "120000" ? "link" : type === "commit" ? "repository" : type === "tree" ? "folder" : "file", oid: oid! }
  })
}

/** One thing in the project. Every folder on the way there is looked at, because a link in between would lead somewhere else. */
async function find(place: Place, path: string): Promise<Entry> {
  const names = path.split("/"), way = names.map((_, i) => names.slice(0, i + 1).join("/"))
  const there = new Map(entriesIn(await place.git.git(["ls-tree", "-z", "-t", place.commit, "--", ...way], { ...QUICK, maxBytes: LISTS_MOST }), "").map(entry => [entry.path, entry]))
  for (const step of way) {
    const entry = there.get(step)
    if (!entry) return no("not-found", `There is no ${quote(path)} in this project at ${place.commit.slice(0, 7)}.`, { at: "path", next: LOOK })
    const kept = keptBack(step, entry.kind)
    if (kept) return no("refused", `${quote(step)} is not given. ${kept}`, { next: "" })
    if (step === path) return entry
    if (entry.kind !== "folder") return no("wrong", await instead(place, entry, "folder"), { at: "path" })
  }
  return no("not-found", `There is no ${quote(path)} in this project.`, { at: "path", next: LOOK })
}
/** Where a link leads inside of the project, or null when it leads out of it. What it says itself is never told then: it can name a folder of a person. */
async function leadsTo(place: Place, { path, oid }: Entry): Promise<string | null> {
  if (((await sizesOf(place, [{ oid }])).get(oid) ?? Infinity) > 4_096) return null
  const target = (await contentsOf(place, [{ oid }])).get(oid)!.toString("utf8"), to = posix.normalize(posix.join(posix.dirname(path), target)).replace(/\/$/, "")
  return posix.isAbsolute(target) || (to !== "." && nameProblem(to)) ? null : to
}
/** Something else than what was asked for is there. Says what it is and how to get on. */
async function instead(place: Place, entry: Entry, wanted: "file" | "folder"): Promise<string> {
  const name = quote(entry.path)
  if (entry.kind === "repository") return `${name} is not read. ${ANOTHER}`
  if (entry.kind === "link") { const to = await leadsTo(place, entry); return to === null ? `${name} is a link. ${OUT}` : `${name} is a link to ${quote(masked(to))}. Ask for that.` }
  return wanted === "file" ? `${name} is a folder. projects.files lists what is in it.` : `${name} is a file. projects.read gives what is in it.`
}

// ── Contents ─────────────────────────────────────────────────────────────────

type Object_ = Pick<Entry, "oid">
/** How large each one is. One that is not in this copy of the repository is left out. */
async function sizesOf({ git }: Place, some: readonly Object_[]): Promise<Map<string, number>> {
  if (!some.length) return new Map()
  const out = await git.git(["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], { ...QUICK, input: some.map(({ oid }) => `${oid}\n`).join(""), maxBytes: LISTS_MOST })
  return new Map(out.toString("latin1").split("\n").flatMap(line => { const [oid, type, size] = line.split(" "); return type === "blob" ? [[oid!, Number(size)] as const] : [] }))
}
/** Only for what sizesOf knows and what is small enough. */
async function contentsOf({ git }: Place, some: readonly Object_[]): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>()
  if (!some.length) return found
  const out = await git.git(["cat-file", "--batch"], { ...QUICK, input: some.map(({ oid }) => `${oid}\n`).join(""), maxBytes: some.length * (FILE_MOST + 200) })
  for (let at = 0; at < out.length; ) {
    const end = out.indexOf(10, at), [oid, , size] = out.subarray(at, end).toString("latin1").split(" "), from = end + 1
    found.set(oid!, out.subarray(from, from + Number(size)))
    at = from + Number(size) + 1
  }
  return found
}

/** What stands in no text. Tab, the ends of lines and pages, and escape do: a few files keep colours with it. */
const NO_TEXT = Uint8Array.from({ length: 256 }, (_, byte) => (byte < 32 && ![9, 10, 12, 13, 27].includes(byte) ? 1 : 0))
/** Null: it is no text. A text from before Unicode is read as Windows wrote it. */
function textIn(raw: Buffer): string | null {
  for (let at = 0; at < raw.length; at++) if (NO_TEXT[raw[at]!]) return null
  try { return new TextDecoder("utf-8", { fatal: true }).decode(raw) } catch { return new TextDecoder("windows-1252").decode(raw) }
}
/** The end of the last line begins no new one. */
const linesOf = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"))
const inMb = (bytes: number): string => `${(bytes / MB).toFixed(1).replace(/\.0$/, "")} MB`

const KEY_BLOCK = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g
/** Takes out what looks like a key. The lines it went over stay, so that the number of a line is the same here as in the file. `file`: the text is what is in it. */
function masked(text: string, file?: string): string {
  const instead = (rule: string, was: string): string => `[secret removed: ${rule}]${"\n".repeat(was.split("\n").length - 1)}`
  const whole = text.replace(KEY_BLOCK, was => instead("private-key", was))
  // The block of a private key was taken out, and what stands instead of it is no value.
  const named = file === undefined ? [] : namedSecrets(whole, isSettings(posix.basename(file), whole.length)).filter(({ at, length }) => !whole.slice(at, at + length).startsWith("[secret removed: ")).map(found => ({ ...found, rule: "by-its-name" }))
  let out = "", at = 0
  for (const { rule, at: begins, length } of [...secretsIn(whole, true), ...named].sort((a, b) => a.at - b.at)) {
    // Two rules can find the same one, or the second one a little more of it.
    if (begins >= at) out += whole.slice(at, begins) + instead(rule, whole.slice(begins, begins + length))
    at = Math.max(at, begins + length)
  }
  return out + whole.slice(at)
}
/** A long line is given as the part with the words in it. */
function around(line: string, at: number, length: number): string {
  if (line.length <= EXCERPT) return line.trimEnd()
  const from = Math.max(0, Math.min(at - Math.floor((EXCERPT - length) / 2), line.length - EXCERPT))
  return `${from > 0 ? "…" : ""}${line.slice(from, from + EXCERPT).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, "")}${from + EXCERPT < line.length ? "…" : ""}`
}
