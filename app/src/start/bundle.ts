// A folder as one file that the factory can read: a git bundle with one version in it. A page cannot run git, and the
// factory takes a folder only in this form. The folder itself is only read.

import { hex, sha1 } from "./sha1"

/** One file of the folder. `path` is as git writes it: from the top of the folder, with "/". */
export type Piece = { path: string; file: Blob; /** It is a program that can be started. */ runs?: boolean }

const TYPE = { commit: 1, tree: 2, blob: 3 } as const
const text = (words: string): Uint8Array => new TextEncoder().encode(words)

/** The way git squeezes things. */
async function squeezed(bytes: Uint8Array): Promise<Uint8Array> {
  const packed = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate"))
  return new Uint8Array(await new Response(packed).arrayBuffer())
}

/** The kind and the length of a thing, in front of it: seven bits in each byte, and four in the first. */
function headOf(type: number, length: number): Uint8Array {
  const out = [(type << 4) | (length & 15)]
  // Not with a shift: it would lose what is above 32 bits.
  for (let rest = Math.floor(length / 16); rest > 0; rest = Math.floor(rest / 128)) {
    out[out.length - 1]! |= 128
    out.push(rest % 128)
  }
  return new Uint8Array(out)
}

type Folder = Map<string, Folder | { sum: Uint8Array; mode: string }>

/** Byte by byte, with a "/" behind the name of a folder: that is git's own order, and it refuses another. */
function before(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return a.length - b.length
}

/**
 * Makes the bundle. `at` is the time of its one version, and `told` hears how many files are in it so far.
 * It stops with an error when `stop` says so.
 */
export async function bundleOf(pieces: readonly Piece[], { at, stop, told }: { at: number; stop?: AbortSignal; told?: (done: number) => void }): Promise<Blob> {
  const parts: Uint8Array[] = []
  const known = new Set<string>()
  let count = 0

  async function put(type: keyof typeof TYPE, bytes: Uint8Array): Promise<Uint8Array> {
    const sum = sha1()
    sum.add(text(`${type} ${bytes.length}\0`))
    sum.add(bytes)
    const name = sum.end()
    // Two files with the same words are one thing to git.
    if (!known.has(hex(name))) {
      known.add(hex(name))
      parts.push(headOf(TYPE[type], bytes.length), await squeezed(bytes))
      count++
    }
    return name
  }

  const top: Folder = new Map()
  for (const [i, piece] of pieces.entries()) {
    stop?.throwIfAborted()
    const names = piece.path.split("/")
    const last = names.pop()!
    let folder = top
    for (const name of names) {
      let next = folder.get(name)
      if (!(next instanceof Map)) folder.set(name, (next = new Map()))
      folder = next
    }
    folder.set(last, { sum: await put("blob", new Uint8Array(await piece.file.arrayBuffer())), mode: piece.runs ? "100755" : "100644" })
    told?.(i + 1)
  }

  async function putFolder(folder: Folder): Promise<Uint8Array> {
    const lines: { order: Uint8Array; line: Uint8Array[] }[] = []
    for (const [name, inside] of folder) {
      const isFolder = inside instanceof Map
      lines.push({ order: text(isFolder ? `${name}/` : name), line: [text(`${isFolder ? "40000" : inside.mode} ${name}\0`), isFolder ? await putFolder(inside) : inside.sum] })
    }
    lines.sort((a, b) => before(a.order, b.order))
    return put("tree", joined(lines.flatMap(({ line }) => line)))
  }

  const tree = await putFolder(top)
  const who = `Daychain <nobody@daychain.invalid> ${Math.floor(at / 1000)} +0000`
  const commit = await put("commit", text(`tree ${hex(tree)}\nauthor ${who}\ncommitter ${who}\n\nThe folder as it was when it was brought here\n`))

  const head = new Uint8Array(12)
  head.set(text("PACK"))
  new DataView(head.buffer).setUint32(4, 2)
  new DataView(head.buffer).setUint32(8, count)
  const sum = sha1()
  for (const part of [head, ...parts]) sum.add(part)
  return new Blob([`# v2 git bundle\n${hex(commit)} refs/heads/main\n\n`, head, ...parts, sum.end()] as BlobPart[], { type: "application/octet-stream" })
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}
