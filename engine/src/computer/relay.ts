// Reaches ports inside a computer over one docker exec, with inside/relay.pl at
// the other end. See that file for the frames.
import { Duplex } from "node:stream"
import { DockerError, spawnDocker } from "./docker.ts"
import script from "./inside/relay.pl" with { type: "text" }

const windowBytes = 262_144
const frameBytes = 65_536
/** Data waiting for docker to take it. Beyond this, streams wait. */
const mostQueued = 4 * 1024 * 1024
const connectMs = 5_000

type Send = (type: string, id: number, data?: Buffer) => void

class RelayStream extends Duplex {
  private credit = 0
  private waiting: { chunk: Buffer; done: (error?: Error | null) => void } | null = null
  private unacknowledged = 0
  readonly connected = Promise.withResolvers<void>()

  constructor(readonly id: number, private readonly send: Send, private readonly full: () => boolean, private readonly forget: () => void) {
    super({ readableHighWaterMark: windowBytes })
    // A refusal is also reported as an error event, and not every stream is awaited.
    this.connected.promise.catch(() => {})
  }

  /** False when the other side allows more than it has room for. */
  grant(bytes: number): boolean {
    this.credit += bytes
    if (this.credit > windowBytes) return false
    this.connected.resolve()
    this.flush()
    return true
  }

  /** False when the other side sent more than it was allowed to. */
  receive(data: Buffer): boolean {
    this.unacknowledged += data.length
    if (this.unacknowledged > windowBytes) return false
    this.push(data)
    return true
  }

  flush(): void {
    while (this.waiting && this.credit > 0 && !this.full()) {
      const { chunk, done } = this.waiting
      const part = chunk.subarray(0, Math.min(this.credit, frameBytes))
      this.credit -= part.length
      this.send("D", this.id, part)
      if (part.length < chunk.length) {
        this.waiting.chunk = chunk.subarray(part.length)
      } else {
        this.waiting = null
        done()
      }
    }
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
    this.waiting = { chunk, done }
    this.flush()
  }

  override _final(done: (error?: Error | null) => void): void {
    this.send("E", this.id)
    done()
  }

  override _read(): void {
    if (this.unacknowledged === 0) return
    this.send("W", this.id, number(this.unacknowledged))
    this.unacknowledged = 0
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    this.forget()
    if (!this.readableEnded || !this.writableFinished) this.send("R", this.id)
    this.connected.reject(error ?? new Error("The connection was closed."))
    done(error)
  }
}

export type Relay = {
  /** The port of the outgoing proxy inside the computer, or 0. */
  proxyPort: number
  alive(): boolean
  /** Connects to a port inside. Rejects when nothing listens there. */
  connect(port: number): Promise<Duplex>
  close(): void
}

/** `onOutgoing` receives each connection made to the proxy inside. Without it there is no proxy. */
export function startRelay(container: string, onOutgoing: ((stream: Duplex) => void) | null): Promise<Relay> {
  // Runs as the container's own user, not as the product's, so the product cannot freeze it or speak for it.
  const child = spawnDocker(["exec", "-i", container, "perl", "-e", script, ...(onOutgoing ? ["proxy"] : [])])
  const streams = new Map<number, RelayStream>()
  let nextId = 1
  let alive = true
  /** Counted here, because a child's standard input does not say how much it holds. */
  let queued = 0

  const send: Send = (type, id, data = Buffer.alloc(0)) => {
    if (!alive) return
    const header = Buffer.alloc(9)
    header.write(type, 0, "latin1")
    header.writeUInt32BE(id, 1)
    header.writeUInt32BE(data.length, 5)
    const frame = Buffer.concat([header, data])
    queued += frame.length
    child.stdin.write(frame, () => {
      const wasFull = queued > mostQueued
      queued -= frame.length
      if (wasFull && queued <= mostQueued) for (const stream of [...streams.values()]) stream.flush()
    })
  }
  const add = (id: number): RelayStream => {
    const stream = new RelayStream(id, send, () => queued > mostQueued, () => streams.delete(id))
    // Whoever uses the stream learns of a failure from its own handlers.
    stream.on("error", () => {})
    streams.set(id, stream)
    return stream
  }
  const close = () => {
    if (!alive) return
    alive = false
    child.kill("SIGKILL")
    for (const stream of [...streams.values()]) stream.destroy(new Error("The computer is no longer reachable."))
  }

  return new Promise((resolve, reject) => {
    const fail = (reason: string) => {
      close()
      reject(new DockerError(`Could not reach the inside of the computer: ${reason}`))
    }
    const timer = setTimeout(() => fail("no answer within 15 seconds."), 15_000)
    let errors = ""
    child.stderr.on("data", (chunk: Buffer) => (errors = (errors + chunk.toString("utf8")).slice(-1000)))
    child.on("error", (error) => fail(error.message))
    child.on("close", () => {
      clearTimeout(timer)
      fail(errors.trim() || "the connection ended.")
    })

    const connect = async (port: number): Promise<Duplex> => {
      if (!alive) throw new Error("The computer is no longer reachable.")
      const stream = add(nextId)
      nextId += 2
      send("O", stream.id, number(port))
      send("W", stream.id, number(windowBytes))
      // A product that takes no new connections would otherwise keep us waiting.
      const timer = setTimeout(() => stream.destroy(new Error(`Nothing took the connection within ${connectMs / 1000} seconds.`)), connectMs)
      try {
        await stream.connected.promise
      } finally {
        clearTimeout(timer)
      }
      return stream
    }

    // The other end is still inside the computer, so nothing in a frame is trusted.
    const receive = (type: string, id: number, data: Buffer): boolean => {
      const amount = data.length === 4 ? data.readUInt32BE(0) : null
      if (type === "P") {
        if (id !== 0 || amount === null || amount > 65_535) return false
        clearTimeout(timer)
        resolve({ proxyPort: amount, alive: () => alive, connect, close })
        return true
      }
      if (type === "O") {
        if (!onOutgoing || id % 2 !== 0 || streams.has(id) || streams.size >= 1024) return false
        const stream = add(id)
        send("W", id, number(windowBytes))
        onOutgoing(stream)
        return true
      }
      const stream = streams.get(id)
      if (!stream) return true
      if (type === "D") return stream.receive(data)
      if (type === "W") {
        if (amount === null || amount > windowBytes) return false
        return stream.grant(amount)
      }
      if (type === "E") stream.push(null)
      else if (type === "R") stream.destroy(new Error("The connection was refused or closed inside the computer."))
      else return false
      return true
    }

    let buffered: Buffer = Buffer.alloc(0)
    child.stdout.on("data", (chunk: Buffer) => {
      buffered = buffered.length === 0 ? chunk : Buffer.concat([buffered, chunk])
      let at = 0
      while (alive && buffered.length - at >= 9) {
        const length = buffered.readUInt32BE(at + 5)
        if (length > frameBytes) return fail("it sent something unexpected.")
        if (buffered.length - at - 9 < length) break
        const data = buffered.subarray(at + 9, at + 9 + length)
        if (!receive(buffered.toString("latin1", at, at + 1), buffered.readUInt32BE(at + 1), data)) {
          return fail("it sent something unexpected.")
        }
        at += 9 + length
      }
      buffered = buffered.subarray(at)
    })
  })
}

function number(value: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value)
  return bytes
}
