// Names the exact source that goes into a computer: the same files that are
// copied in, without their dates.

import { createHash } from "node:crypto"
import { type LeftOut, packSource } from "../computer/source.ts"

const block = 512

export async function sourceRevision(project: string, leftOut?: LeftOut): Promise<string> {
  const hash = createHash("sha256")
  let rest: Buffer = Buffer.alloc(0)
  /** Bytes of the current file that are still to come. */
  let content = 0
  for await (const chunk of packSource(project, leftOut)) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk])
    let at = 0
    while (rest.length - at >= block) {
      if (content > 0) {
        const size = Math.min(content, Math.floor((rest.length - at) / block) * block)
        hash.update(rest.subarray(at, at + size))
        content -= size
        at += size
        continue
      }
      const header = Buffer.from(rest.subarray(at, at + block))
      const size = parseInt(header.toString("latin1", 124, 135), 8) || 0
      content = Math.ceil(size / block) * block
      // The date and the checksum that covers it.
      header.fill(0, 136, 156)
      hash.update(header)
      at += block
    }
    rest = rest.subarray(at)
  }
  return `sha256:${hash.digest("hex")}`
}
