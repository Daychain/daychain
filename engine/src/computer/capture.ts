// Keeps a bounded amount of output: the beginning, and the most recent part.

export class Capture {
  private head: Buffer[] = []
  private headBytes = 0
  private tail: Buffer[] = []
  private tailBytes = 0
  private total = 0

  constructor(private readonly headLimit: number, private readonly tailLimit: number) {}

  push(chunk: Buffer): void {
    this.total += chunk.length
    const room = this.headLimit - this.headBytes
    if (room > 0) {
      const part = Buffer.from(chunk.subarray(0, room))
      this.head.push(part)
      this.headBytes += part.length
      chunk = chunk.subarray(room)
    }
    if (chunk.length === 0) return
    this.tail.push(Buffer.from(chunk.subarray(Math.max(0, chunk.length - this.tailLimit))))
    this.tailBytes += this.tail.at(-1)!.length
    while (this.tailBytes - this.tail[0]!.length >= this.tailLimit) this.tailBytes -= this.tail.shift()!.length
    if (this.tail.length > 1024) this.tail = [Buffer.concat(this.tail)]
  }

  get truncated(): boolean {
    return this.total > this.headLimit + this.tailLimit
  }

  bytes(): Buffer {
    const tail = Buffer.concat(this.tail)
    const recent = tail.subarray(Math.max(0, tail.length - this.tailLimit))
    if (!this.truncated || this.headLimit === 0) return Buffer.concat([...this.head, recent])
    const dropped = this.total - this.headBytes - recent.length
    return Buffer.concat([...this.head, Buffer.from(`\n[${dropped} bytes left out]\n`), recent])
  }

  text(): string {
    return this.bytes().toString("utf8")
  }
}
