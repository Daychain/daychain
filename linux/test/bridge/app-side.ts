// The app's end of the bridge, for the tests: starts it behind a login that prints a greeting first, and carries HTTP/1.1 over channels.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { frame, readFrames } from "../../src/bridge/frames"
import { BRIDGE_FRAME as FRAME, BRIDGE_MARK, type BridgeHello } from "../../src/contract"

type Channel = { data(bytes: Buffer): void; over(kind: number): void }
export type Bridge = ReturnType<typeof startCommand>

export const startBridge = (root: string, args: string[]): Bridge => startCommand([process.execPath, join(import.meta.dir, "bridge-main.ts"), root, ...args])

export function startCommand(words: string[]) {
  const child = Bun.spawn(["/bin/sh", "-c", `echo 'Welcome! 3 updates.'; echo 'Mac password:'; exec "$@"`, "sh", ...words], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  const channels = new Map<number, Channel>()
  let next = 1, reading = Promise.resolve(), read = () => {}
  let hello!: (said: BridgeHello | null) => void
  const greeted = new Promise<BridgeHello | null>((done) => (hello = done))

  const over = (async () => {
    let before = Buffer.alloc(0), feed: ((piece: Uint8Array) => void) | null = null
    const got = readFrames((kind, id, bytes) => {
      const channel = channels.get(id)
      if (kind === FRAME.data) return channel?.data(bytes)
      channels.delete(id)
      channel?.over(kind)
    })
    for await (const piece of child.stdout as ReadableStream<Uint8Array>) {
      await reading
      if (feed) { feed(piece); continue }
      before = Buffer.concat([before, piece])
      const at = before.indexOf(BRIDGE_MARK), stop = at < 0 ? -1 : before.indexOf("\n", at + BRIDGE_MARK.length)
      if (stop < 0) continue
      hello(JSON.parse(before.subarray(at + BRIDGE_MARK.length, stop).toString()))
      feed = got
      feed(before.subarray(stop + 1))
    }
    hello(null)
    for (const channel of channels.values()) channel.over(FRAME.gone)
  })()

  const write = (bytes: Uint8Array) => { child.stdin.write(bytes); return child.stdin.flush() }
  function open(on: Channel) {
    const id = next++
    channels.set(id, on)
    write(frame(FRAME.open, id))
    return {
      send: (bytes: string | Uint8Array) => write(frame(FRAME.data, id, typeof bytes === "string" ? Buffer.from(bytes) : bytes)),
      end: () => write(frame(FRAME.end, id)),
      breakOff: () => { channels.delete(id); write(frame(FRAME.gone, id)) },
    }
  }
  /** The whole answer as it came, or "gone". */
  const ask = (path: string) => new Promise<{ text: string; ms: number } | "gone">((done) => {
    const parts: Buffer[] = [], began = performance.now()
    open({ data: (bytes) => parts.push(Buffer.from(bytes)), over: (kind) => done(kind === FRAME.end ? { text: Buffer.concat(parts).toString("latin1"), ms: performance.now() - began } : "gone") })
      .send(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  })
  return {
    child, greeted, over, open, ask, write,
    stopReading: () => { reading = new Promise((done) => (read = done)) },
    readAgain: () => read(),
    memoryMb: () => Math.round(residentKb(child.pid) / 1024),
    async close() { child.kill("SIGKILL"); read(); await over; await child.exited },
  }
}

/** A small Linux image has no ps. */
function residentKb(pid: number): number {
  const linux = `/proc/${pid}/status`
  return Number(existsSync(linux) ? /^VmRSS:\s+(\d+)/m.exec(readFileSync(linux, "utf8"))![1] : Bun.spawnSync(["ps", "-o", "rss=", "-p", String(pid)]).stdout.toString())
}
