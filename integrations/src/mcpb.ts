// The one file that Claude Desktop opens: a zip with a manifest, a small script and a picture. It is put together here without compression, so
// that it is the same bytes for the same content and needs nothing else to be installed.

import { crc32 } from "node:zlib"
import manifest from "../claude-desktop/manifest.json"
import start from "../claude-desktop/start.mjs" with { type: "text" }

type Entry = [name: string, content: string | Uint8Array]
const bytes = (content: string | Uint8Array): Buffer => (typeof content === "string" ? Buffer.from(content) : Buffer.from(content.buffer, content.byteOffset, content.byteLength))
/** 1 January 2026, for all files. The time of packing would make every file a different one. */
const DAY = ((2026 - 1980) << 9) | (1 << 5) | 1

export function zip(entries: Entry[]): Uint8Array {
  const parts: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, content] of entries) {
    const file = bytes(content), path = Buffer.from(name), head = Buffer.alloc(30), row = Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(DAY, 12); head.writeUInt32LE(crc32(file), 14)
    head.writeUInt32LE(file.length, 18); head.writeUInt32LE(file.length, 22); head.writeUInt16LE(path.length, 26)
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(0x0314, 4); head.copy(row, 6, 4, 30); row.writeUInt32LE((0o100644 << 16) >>> 0, 38); row.writeUInt32LE(at, 42)
    parts.push(head, path, file); list.push(row, path)
    at += head.length + path.length + file.length
  }
  const index = Buffer.concat(list), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...parts, index, end]))
}

/** `command`: the full path on this computer. Left out, the script looks for it, which is right for a file that is given to others. */
export function packMcpb(o: { version: string; command?: string; as?: string; icon: Uint8Array }): Uint8Array {
  const server = { ...manifest.server, mcp_config: { ...manifest.server.mcp_config, args: [...manifest.server.mcp_config.args, ...(o.command ? [o.command] : [])] } }
  return zip([["manifest.json", `${JSON.stringify({ ...manifest, version: o.version, server }, null, 2)}\n`], ["start.mjs", start as unknown as string], ["icon.png", o.icon]])
}
