// Playwright stores in every trace which of our own source files made each call,
// with full paths on this machine. Evidence is meant to be shared, so that part
// is taken out. A trace is a ZIP file; the other entries are copied unchanged.

const endMark = 0x06054b50
const entryMark = 0x02014b50
const endBytes = 22

export function withoutCallers(trace: Buffer): Buffer {
  const end = trace.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || trace.length < end + endBytes || trace.readUInt32LE(end) !== endMark) throw new Error("The trace is not a complete ZIP file.")
  const listStart = trace.readUInt32LE(end + 16)

  const entries: { name: string; record: Buffer; start: number }[] = []
  for (let at = listStart; at < end; ) {
    if (trace.readUInt32LE(at) !== entryMark) throw new Error("The trace has an unreadable list of files.")
    const size = 46 + trace.readUInt16LE(at + 28) + trace.readUInt16LE(at + 30) + trace.readUInt16LE(at + 32)
    entries.push({ name: trace.toString("utf8", at + 46, at + 46 + trace.readUInt16LE(at + 28)), record: Buffer.from(trace.subarray(at, at + size)), start: trace.readUInt32LE(at + 42) })
    at += size
  }
  // Entries lie one after the other, so each ends where the next one starts.
  entries.sort((a, b) => a.start - b.start)

  const contents: Buffer[] = []
  const list: Buffer[] = []
  let offset = 0
  for (const [index, { name, record, start }] of entries.entries()) {
    if (name === "trace.stacks") continue
    const content = trace.subarray(start, entries[index + 1]?.start ?? listStart)
    record.writeUInt32LE(offset, 42)
    contents.push(content)
    list.push(record)
    offset += content.length
  }
  const tail = Buffer.from(trace.subarray(end, end + endBytes))
  tail.writeUInt16LE(list.length, 8)
  tail.writeUInt16LE(list.length, 10)
  tail.writeUInt32LE(list.reduce((total, record) => total + record.length, 0), 12)
  tail.writeUInt32LE(offset, 16)
  tail.writeUInt16LE(0, 20)
  return Buffer.concat([...contents, ...list, tail])
}
