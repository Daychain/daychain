// Packs a project directory into a tar stream for a computer. Leaves out
// credentials, history, installed dependencies and links that point elsewhere.
import { createHash, type Hash } from "node:crypto"
import { constants } from "node:fs"
import { type FileHandle, lstat, open, readdir, realpath } from "node:fs/promises"
import { basename, dirname, join, relative, sep } from "node:path"
import { looksSecret } from "./secrets.ts"

const megabyte = 1024 ** 2
/** Made again inside the computer, or of no use there. */
const rebuilt = new Set([".git", "node_modules", "target"])
/** Where programs keep sign-ins, as files or as folders. */
const signIns = new Set([
  ".netrc", "_netrc", ".pypirc", ".git-credentials", ".npmrc", ".yarnrc", ".yarnrc.yml", ".htpasswd", ".pgpass", ".vault-token",
  ".aws", ".azure", ".docker", ".gcloud", ".gnupg", ".kube", ".ssh",
])
const keyFile = /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$|\.(pem|key|p12|pfx|jks|keystore|ppk|env)$|^\.env|^service[-_]?account.*\.json$/
/** Settings are looked into. Code is not: a made-up token in a test is ordinary there. */
const settingsFile = /\.(json|ya?ml|toml|ini|conf|cfg|properties|txt|xml|tfvars)$|^[^.]+$|^\.[^.]*rc$/
const mostSettingsBytes = 256 * 1024
const mostFileBytes = 100 * megabyte
const mostBytes = 1024 * megabyte

/** The project itself is why it cannot be copied. Another try or another computer changes nothing. */
export class SourceError extends Error {}

const sized = (bytes: number): string => (bytes >= 1024 * megabyte ? `${(bytes / 1024 / megabyte).toFixed(1)} GB` : `${Math.ceil(bytes / megabyte)} MB`)
const tooLarge = `it is larger than ${mostFileBytes / megabyte} MB`
const tooMuch = "The project is larger than 1 GB without its dependencies, which is too much to copy into a computer."

/** What of a project, by the sizes of its files, is too large to be copied. `fault` when it cannot be copied at all, with what helps. */
export function weigh(sizes: ReadonlyMap<string, number>): { large: string[]; fault: string | null } {
  const all = [...sizes].filter(([path]) => !path.split("/").some(skipByName)), large = all.filter(([, size]) => size > mostFileBytes), rest = all.filter(([, size]) => size <= mostFileBytes)
  if (rest.reduce((sum, [, size]) => sum + size, 0) <= mostBytes) return { large: large.map(([path, size]) => `${path} (${sized(size)})`), fault: null }
  const most = rest.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([path, size]) => `${path} (${sized(size)})`)
  return { large: [], fault: `${tooMuch} The largest files are ${most.join(", ")}. Take out of the project what the product does not need, and commit that.` }
}

/** Called for each file or folder that stays behind although the project may count on it. */
export type LeftOut = (path: string, reason: string) => void
/** Called for everything that is copied, with "folder", "link:" and where it leads, or the hash of a file. */
export type Copied = (path: string, version: string) => void

/** Whether a file or a folder with this name usually holds sign-ins or keys. */
export function signInByName(name: string): boolean {
  const small = name.toLowerCase()
  return signIns.has(small) || keyFile.test(small)
}

const skipByName = (name: string): boolean => rebuilt.has(name) || signInByName(name)

/** Yields a tar archive of `source`. Every entry is relative to it. */
export async function* packSource(source: string, leftOut: LeftOut = () => {}, copied: Copied = () => {}): AsyncGenerator<Buffer> {
  const root = await realpath(source)
  let total = 0

  async function* pack(directory: string): AsyncGenerator<Buffer> {
    const names = (await readdir(directory)).sort()
    for (const name of names) {
      if (rebuilt.has(name)) continue
      const path = join(directory, name)
      const entry = relative(root, path)
      if (signInByName(name)) {
        leftOut(entry, "it usually holds sign-ins or keys")
        continue
      }
      const info = await lstat(path)
      if (info.isDirectory()) {
        copied(entry, "folder")
        yield header(`${entry}/`, "5", 0o755, 0, info.mtimeMs)
        yield* pack(path)
      } else if (info.isSymbolicLink()) {
        const target = await linkInside(root, path)
        if (target === null) {
          leftOut(entry, "it is a link to something that is not copied")
          continue
        }
        copied(entry, `link:${target}`)
        yield header(entry, "2", 0o777, 0, info.mtimeMs, target)
      } else if (info.isFile()) {
        // Refuses to follow a link that replaced the file since it was listed.
        const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
        try {
          const { size } = await file.stat()
          if (size > mostFileBytes) {
            leftOut(entry, tooLarge)
            continue
          }
          total += size
          if (total > mostBytes) throw new SourceError(tooMuch)
          if (await holdsSecret(file, name, size)) {
            leftOut(entry, "it holds what looks like a key or a token")
            continue
          }
          const mode = info.mode & 0o111 ? 0o755 : 0o644, hash = createHash("sha256").update(`${mode}:`)
          yield header(entry, "0", mode, size, info.mtimeMs)
          yield* pieces(file, size, entry, hash)
          yield padding(size)
          copied(entry, hash.digest("hex"))
        } finally {
          await file.close()
        }
      }
    }
  }

  yield* pack(root)
  yield Buffer.alloc(1024)
}

/** Where a link leads, relative to itself, or null when it leaves the project or leads nowhere. */
async function linkInside(root: string, path: string): Promise<string | null> {
  const target = await realpath(path).catch(() => null)
  if (target === null || (target !== root && !target.startsWith(root + sep))) return null
  if (relative(root, target).split(sep).some(skipByName)) return null
  return relative(dirname(path), target) || "."
}

async function holdsSecret(file: FileHandle, name: string, size: number): Promise<boolean> {
  const start = Buffer.alloc(isSettings(name, size) ? size : Math.min(size, 200))
  await file.read(start, 0, start.length, 0)
  return secretInside(name, size, start)
}

export const isSettings = (name: string, size: number): boolean => size <= mostSettingsBytes && settingsFile.test(name.toLowerCase())
/** Whether a file is a key, or settings with one in them. `start`: all of a settings file, and the first 200 bytes of any other one. */
export function secretInside(name: string, size: number, start: Buffer): boolean {
  const text = start.toString("latin1")
  return /^\s*-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text) || (isSettings(name, size) && looksSecret(text))
}

/** The archive has already promised `size` bytes, so a file that changes meanwhile ends it. */
async function* pieces(file: FileHandle, size: number, entry: string, hash: Hash): AsyncGenerator<Buffer> {
  for (let at = 0; at < size; ) {
    const piece = Buffer.allocUnsafe(Math.min(megabyte, size - at))
    const { bytesRead } = await file.read(piece, 0, piece.length, at)
    if (bytesRead === 0) throw new Error(`${entry} changed while it was being copied. Try again when nothing is writing to it.`)
    hash.update(piece.subarray(0, bytesRead))
    yield piece.subarray(0, bytesRead)
    at += bytesRead
  }
}

function padding(size: number): Buffer {
  return Buffer.alloc((512 - (size % 512)) % 512)
}

function header(name: string, type: string, mode: number, size: number, mtimeMs: number, link = ""): Buffer {
  const long = Buffer.byteLength(name) > 100 || Buffer.byteLength(link) > 100
  const block = ustar(name, type, mode, size, mtimeMs, link)
  if (!long) return block
  // A pax record carries names that do not fit the fixed fields.
  const records = Buffer.from(paxRecord("path", name) + (link ? paxRecord("linkpath", link) : ""))
  return Buffer.concat([ustar(`pax/${basename(name)}`, "x", 0o644, records.length, mtimeMs, ""), records, padding(records.length), block])
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`
  const bytes = Buffer.byteLength(body)
  let length = bytes + String(bytes).length
  if (bytes + String(length).length !== length) length = bytes + String(length).length
  return `${length}${body}`
}

function ustar(name: string, type: string, mode: number, size: number, mtimeMs: number, link: string): Buffer {
  const block = Buffer.alloc(512)
  const octal = (value: number, at: number, width: number) => block.write(`${value.toString(8).padStart(width - 1, "0")}\0`, at, "latin1")
  Buffer.from(name).copy(block, 0, 0, 100)
  octal(mode, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  octal(size, 124, 12)
  octal(Math.max(0, Math.floor(mtimeMs / 1000)), 136, 12)
  block.write("        ", 148, "latin1")
  block.write(type, 156, "latin1")
  Buffer.from(link).copy(block, 157, 0, 100)
  block.write("ustar\0" + "00", 257, "latin1")
  const sum = block.reduce((total, byte) => total + byte, 0)
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1")
  return block
}
