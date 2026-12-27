// Reads the server name a TLS client asks for, before any of it is passed on.

export type ClientHello =
  | { state: "incomplete" }
  | { state: "invalid" }
  /** `encryptedName` is set when the real name may be hidden (Encrypted Client Hello). */
  | { state: "complete"; serverName: string | null; encryptedName: boolean }

const mostBytes = 65_536
const invalid: ClientHello = { state: "invalid" }
const incomplete: ClientHello = { state: "incomplete" }

export function readClientHello(bytes: Buffer): ClientHello {
  // The message can be split over several records.
  const parts: Buffer[] = []
  let at = 0
  let size = 0
  let needed = 4
  while (size < needed) {
    if (at > mostBytes) return invalid
    if (bytes.length < at + 5) return bytes.length > 0 && bytes[0] !== 22 ? invalid : incomplete
    const length = bytes.readUInt16BE(at + 3)
    if (bytes[at] !== 22 || bytes[at + 1] !== 3 || length === 0 || length > 16_640) return invalid
    if (bytes.length < at + 5 + length) return incomplete
    parts.push(bytes.subarray(at + 5, at + 5 + length))
    size += length
    at += 5 + length
    if (needed === 4 && size >= 4) {
      const start = Buffer.concat(parts)
      if (start[0] !== 1) return invalid
      needed = 4 + start.readUIntBE(1, 3)
      if (needed > mostBytes) return invalid
    }
  }
  try {
    return readExtensions(Buffer.concat(parts).subarray(4, needed))
  } catch {
    return invalid
  }
}

function readExtensions(hello: Buffer): ClientHello {
  let at = 34
  at += 1 + hello.readUInt8(at)
  at += 2 + hello.readUInt16BE(at)
  at += 1 + hello.readUInt8(at)
  let serverName: string | null = null
  let encryptedName = false
  if (at < hello.length) {
    const end = at + 2 + hello.readUInt16BE(at)
    if (end !== hello.length) return invalid
    at += 2
    while (at < end) {
      const type = hello.readUInt16BE(at)
      const length = hello.readUInt16BE(at + 2)
      const body = hello.subarray(at + 4, at + 4 + length)
      if (body.length !== length) return invalid
      if (type === 0) {
        // Exactly one name, of type "host name".
        if (serverName !== null || body.readUInt8(2) !== 0) return invalid
        const nameLength = body.readUInt16BE(3)
        if (body.readUInt16BE(0) !== nameLength + 3 || body.length !== nameLength + 5) return invalid
        serverName = body.toString("latin1", 5).toLowerCase()
      }
      if (type === 0xfe0d) encryptedName = true
      at += 4 + length
    }
  }
  return { state: "complete", serverName, encryptedName }
}
