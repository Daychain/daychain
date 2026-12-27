// From the work folder of a sealed computer to an image, without a build tool. The
// files go onto the base image in a container that is never started, so nothing of
// a running program gets in. What looks like a key is left out or stops it.

import { basename, posix } from "node:path"
import { docker, finish, spawnDocker } from "../../engine/src/computer/docker"
import { hideInText } from "../../engine/src/computer/secrets"
import { secretsIn } from "../../engine/src/secrets"
import type { HowItStarts, Release } from "../contract"
import { dockerBox, HOW } from "./keeper/box"
import { list, spelled, Stop } from "./words"

export type Entry = { path: string; kind: "file" | "folder" | "link"; run: boolean; to: string; body: Buffer }
const BLOCK = 512, MOST_FILE = 512 * 1024 ** 2, MOST_ALL = 4 * 1024 ** 3
/** One date for everything, so that the same files always give the same layer. */
const DATE = 315_532_800

/** Reads an archive as Docker writes it. Devices, pipes and everything else that is not a file, a folder or a link is refused. */
export async function* readTar(source: AsyncIterable<Uint8Array>): AsyncGenerator<Entry> {
  const from = source[Symbol.asyncIterator]()
  let rest: Buffer = Buffer.alloc(0), total = 0
  const take = async (size: number): Promise<Buffer | null> => {
    const parts = [rest]
    let have = rest.length
    while (have < size) { const next = await from.next(); if (next.done) return null; parts.push(Buffer.from(next.value)); have += next.value.length }
    const all = Buffer.concat(parts)
    rest = all.subarray(size)
    return all.subarray(0, size)
  }
  const text = (block: Buffer, at: number, size: number) => { const part = block.subarray(at, at + size), end = part.indexOf(0); return part.subarray(0, end < 0 ? size : end).toString("utf8") }
  const number = (block: Buffer, at: number, size: number) => (block[at]! & 0x80 ? Number(block.readBigUInt64BE(at + size - 8)) : parseInt(text(block, at, size).trim() || "0", 8))
  let long: Record<string, string> = {}
  for (;;) {
    const head = await take(BLOCK)
    if (!head || head.every(byte => byte === 0)) return
    const kind = String.fromCharCode(head[156]!), size = Number(long.size ?? number(head, 124, 12))
    if (!(size >= 0 && size <= MOST_FILE) || (total += size) > MOST_ALL) throw new Stop("The product is too large to be packed: one file may have 512 MB, and all together 4 GB.")
    const body = size ? await take(size) : Buffer.alloc(0)
    if (!body || (size % BLOCK && !(await take(BLOCK - (size % BLOCK))))) throw new Stop("The files of the product did not arrive whole.")
    if (kind === "g") continue
    if (kind === "x") { for (let at = 0; at < body.length;) { const space = body.indexOf(32, at), length = Number(body.subarray(at, space)), record = body.subarray(space + 1, at + length - 1).toString("utf8"), equals = record.indexOf("="); if (!(length > 0)) break; long[record.slice(0, equals)] = record.slice(equals + 1); at += length } continue }
    if (kind === "L" || kind === "K") { long[kind === "L" ? "path" : "linkpath"] = body.toString("utf8").replace(/\0+$/, ""); continue }
    const prefix = head.subarray(257, 262).toString("latin1") === "ustar" && head[263] === 48 ? text(head, 345, 155) : ""
    const path = posix.normalize(long.path ?? (prefix ? `${prefix}/${text(head, 0, 100)}` : text(head, 0, 100))).replace(/\/$/, ""), to = long.linkpath ?? text(head, 157, 100), run = (number(head, 100, 8) & 0o111) !== 0
    long = {}
    if (path === "." || path === "") continue
    if (path.startsWith("/") || path.split("/").includes("..")) throw new Stop("A file of the product has a path that leads out of its folder.")
    if (kind === "0" || kind === "\0" || kind === "1") {
      if (kind === "1") throw new Stop("The product has files that share their content in a way that cannot be packed (hard links).")
      yield { path, kind: "file", run, to: "", body }
    } else if (kind === "5") yield { path, kind: "folder", run, to: "", body: Buffer.alloc(0) }
    else if (kind === "2") yield { path, kind: "link", run, to, body: Buffer.alloc(0) }
    else throw new Stop("The product has something in its folder that is neither a file nor a link.")
  }
}

/** Every entry belongs to the administrator and may only be read, whatever it was before. */
export function* writeEntry(entry: Entry, under: string): Generator<Buffer> {
  const path = `${under}/${entry.path}`.replace(/^\//, "") + (entry.kind === "folder" ? "/" : ""), records = Buffer.from([["path", path], ...(entry.to ? [["linkpath", entry.to]] : [])].map(([key, value]) => { const line = ` ${key}=${value}\n`, bytes = Buffer.byteLength(line); let length = bytes + String(bytes).length; if (bytes + String(length).length !== length) length = bytes + String(length).length; return `${length}${line}` }).join(""))
  const pad = (size: number) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK)
  if (Buffer.byteLength(path) > 100 || Buffer.byteLength(entry.to) > 100) { yield header("pax", "x", 0o644, records.length, ""); yield records; yield pad(records.length) }
  yield header(path, entry.kind === "folder" ? "5" : entry.kind === "link" ? "2" : "0", entry.kind === "link" ? 0o777 : entry.kind === "folder" || entry.run ? 0o755 : 0o644, entry.body.length, entry.to)
  if (entry.body.length) { yield entry.body; yield pad(entry.body.length) }
}
function header(name: string, kind: string, mode: number, size: number, link: string): Buffer {
  const block = Buffer.alloc(BLOCK), octal = (value: number, at: number, width: number) => block.write(`${value.toString(8).padStart(width - 1, "0")}\0`, at, "latin1")
  Buffer.from(name).copy(block, 0, 0, 100)
  octal(mode, 100, 8); octal(0, 108, 8); octal(0, 116, 8); octal(size, 124, 12); octal(DATE, 136, 12)
  block.write("        ", 148, "latin1")
  block.write(kind, 156, "latin1")
  Buffer.from(link).copy(block, 157, 0, 100)
  block.write("ustar\u000000", 257, "latin1")
  block.write(`${block.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148, "latin1")
  return block
}

/** Made by others and installed as they are. Their tests are full of made-up keys, so only real ones count in there. */
const INSTALLED = /(^|\/)(node_modules|site-packages|vendor|\.venv|dist-packages)\//
const SURE = new Set(["aws-access-key", "github-token", "gitlab-token", "slack-token", "slack-webhook", "stripe-key", "npm-token"])
const KEY_FILE = /^(\.netrc|_netrc|\.pypirc|\.git-credentials|\.npmrc|\.yarnrc|\.yarnrc\.yml|\.htpasswd|\.pgpass|\.vault-token|\.aws|\.azure|\.docker|\.gcloud|\.gnupg|\.kube|\.ssh|id_(rsa|dsa|ecdsa|ed25519)(_sk)?|\.env.*|.*\.(pem|key|p12|pfx|jks|keystore|ppk|env)|service[-_]?account.*\.json)$/i
const MOST_READ = 4 * 1024 ** 2

const real = (values: string[]) => values.filter(value => value.length >= 8)
/** Whether a value of the vault stands in it, for commands and settings: these are written on the image and into records. */
export function holdsValue(values: string[]) {
  const hide = hideInText(real(values))
  return (value: unknown): boolean => { const text = spelled(value); return hide(text) !== text }
}

/** Whether an entry stays out, and what was found in it. The value of a secret is never in the answer. */
export function sweep(values: string[]) {
  const known = real(values), hide = hideInText(known.map(value => Buffer.from(value).toString("latin1")))
  return (entry: Entry): { leave: boolean; found: string | null } => {
    const parts = entry.path.split("/"), installed = INSTALLED.test(`${entry.path}/`)
    if (parts.includes(".git") || (!installed && parts.some(part => KEY_FILE.test(part) && !/^\.env\.(example|sample|template)$/i.test(part)))) return { leave: true, found: null }
    if (entry.kind === "link") { const target = posix.normalize(posix.join(posix.dirname(entry.path), entry.to)); return { leave: entry.to.startsWith("/") || target.startsWith(".."), found: null } }
    if (entry.kind !== "file" || !entry.body.length) return { leave: false, found: null }
    const text = entry.body.toString("latin1")
    if (known.length && hide(text) !== text) return { leave: false, found: `a secret of your vault in ${entry.path}` }
    const kinds = entry.body.length > MOST_READ ? [] : secretsIn(text).filter(({ rule }) => !installed || SURE.has(rule))
    return { leave: false, found: kinds.length ? `what looks like a key (${kinds[0]!.rule}) in ${entry.path}` : null }
  }
}

export type Packed = Pick<Release, "content" | "image" | "bytes" | "processor" | "how"> & { leftOut: string[] }

/** `files` is the work folder as an archive. Doing it again gives the same content. */
export async function pack(o: { files: AsyncIterable<Uint8Array>; base: string; how: HowItStarts; name: string; hide: string[] }): Promise<Packed> {
  if (holdsValue(o.hide)(o.how)) throw new Stop("Nothing was packed, because a secret of your vault stands in a command of the recipe. Let the program read it as a setting.")
  const box = dockerBox(), look = sweep(o.hide), leftOut: string[] = [], found: string[] = [], holder = `dc-live-pack-${basename(o.name).replace(/[^a-z0-9.-]/g, "-")}`
  await box.remove(holder)
  await docker(["create", "--name", holder, "--pull", "never", "--network", "none", "--label", `${HOW}=${spelled(o.how)}`, "--label", "dev.daychain.live.place=pack", "--workdir", o.how.workdir, "--entrypoint", "", o.base, "true"])
  try {
    const args = ["cp", "-", `${holder}:/`], child = spawnDocker(args), done = finish(child, args, 15 * 60_000)
    const write = async (part: Buffer) => { if (!child.stdin.write(part)) await Promise.race([new Promise(resolve => child.stdin.once("drain", resolve)), done]) }
    try {
      const folders = o.how.workdir.slice(1).split("/")
      for (let i = 1; i <= folders.length; i++) await write(header(`${folders.slice(0, i).join("/")}/`, "5", 0o755, 0, ""))
      for await (const entry of readTar(o.files)) {
        const { leave, found: what } = look(entry)
        if (leave) { if (!leftOut.some(path => entry.path.startsWith(`${path}/`))) leftOut.push(entry.path); continue }
        if (what) { found.push(what); if (found.length >= 5) break; continue }
        for (const part of writeEntry(entry, o.how.workdir)) await write(part)
      }
      await write(Buffer.alloc(BLOCK * 2))
    } finally { child.stdin.end() }
    await done
    if (found.length) throw new Stop(`Nothing was packed, because there is ${list(found)}. Take it out and put it in the vault.`)
    const before = (await docker(["images", "-q", "--no-trunc", o.name])).trim()
    const now = (await docker(["commit", "--pause=false", holder, o.name], 15 * 60_000)).trim()
    // Packed again: the older one has lost its name and would stay on the disk for ever. Docker keeps it by itself while something runs on it.
    if (before && before !== now) await docker(["image", "rm", before]).catch(() => {})
  } finally { await box.remove(holder) }
  const facts = await box.image(o.name)
  if (!facts) throw new Stop("The image could not be made.")
  return { image: o.name, content: facts.content, bytes: facts.bytes, processor: facts.processor === "arm64" ? "arm64" : "amd64", how: facts.how, leftOut: leftOut.slice(0, 200) }
}

/** The work folder of a computer that Docker runs, with everything that setup and build left in it. */
export async function* workFolder(container: string, workdir: string): AsyncGenerator<Uint8Array> {
  const args = ["cp", `${container}:${workdir}/.`, "-"], child = spawnDocker(args)
  child.stdin.end()
  let complaint = ""
  child.stderr.on("data", (part: Buffer) => { complaint = (complaint + part.toString("utf8")).slice(-500) })
  const ended = new Promise<number | null>(resolve => { child.on("close", resolve); child.on("error", () => resolve(null)) })
  for await (const part of child.stdout) yield part as Buffer
  if ((await ended) !== 0) throw new Stop(`The work folder could not be read. ${complaint.trim()}`)
}
