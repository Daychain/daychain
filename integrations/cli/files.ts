// Files that come from a factory and go to one.

import { createHash } from "node:crypto"
import { once } from "node:events"
import { closeSync, existsSync, fsyncSync, linkSync, openSync, rmSync, writeSync } from "node:fs"
import { resolve } from "node:path"
import type { Answer } from "../../api/contract"
import { Trouble, usage } from "../src/trouble"

type File = Extract<Answer, { got: "file" }>
export type Written = { file: string | null; bytes: number; sha256: string }

/** Written beside the place and moved there when it is whole and has the digest that the factory named. */
export async function writeStream(answer: Pick<File, "body" | "sha256">, to: { folder: string; file: string } | null, stdout: NodeJS.WritableStream): Promise<Written> {
  const file = to && resolve(to.folder, to.file), beside = file && `${file}.${process.pid}.part`, digest = createHash("sha256")
  if (file && existsSync(file)) throw usage(`${file} is there already.`, "Choose another name, or take it away first.")
  let bytes = 0, held: number | null = null
  try {
    if (beside) try { held = openSync(beside, "wx", 0o600) } catch { throw new Trouble(`${file} cannot be written.`, "Check that the folder is there and yours.") }
    for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) {
      bytes += piece.length
      digest.update(piece)
      if (held !== null) writeSync(held, piece)
      else if (!stdout.write(piece)) await once(stdout, "drain")
    }
    const sha256 = digest.digest("hex")
    if (answer.sha256 && answer.sha256.replace(/^sha256[:-]/, "") !== sha256) throw new Trouble("What arrived is not what the factory sent: the digests differ.", "Try again. Nothing was kept.")
    if (held !== null) { fsyncSync(held); closeSync(held); held = null; try { linkSync(beside!, file!) } catch { throw new Trouble(`${file} cannot be written.`, "It may have been made in the meantime. Choose another name.") } }
    return { file, bytes, sha256 }
  } finally { if (held !== null) closeSync(held); if (beside) rmSync(beside, { force: true }) }
}
