// One connection to the factory's door, with Bun's own sockets. Bun's node:net keeps all bytes on Linux; on macOS it loses the last ones when the door
// closes while the reading waits, which happens with a long answer over a slow line.

type On = { data(bytes: Uint8Array): void; /** The door has said all it will say. */ end(): void; gone(): void; /** It has taken all that waited here. */ taken(): void }

export class DoorLine {
  private socket: Bun.Socket | null = null
  private waiting: Uint8Array[] = []
  /** How many bytes wait here for the door. */
  held = 0
  private paused = false
  private noMore = false
  private saidEnd = false
  private over = false

  constructor(door: string, private on: On) {
    const gone = () => { if (this.over) return; this.over = true; on.gone() }
    const end = () => { if (this.over) return; this.over = true; on.end() }
    // A busy door refuses who comes when too many wait already, on a Mac from 128 on. What never opened has carried nothing, so it can be tried again.
    const connect = (pause: number): void => void Bun.connect({
      unix: door,
      // An app that has sent its last byte still gets the answer.
      allowHalfOpen: true,
      socket: {
        open: (socket) => { if (this.over) return void socket.terminate(); this.socket = socket; if (this.paused) socket.pause(); this.give() },
        data: (_socket, bytes) => { if (!this.over) on.data(bytes) },
        drain: () => this.give(),
        end: (socket) => { end(); socket.terminate() },
        // When we have said our end first, Bun calls the end of the door "close", without an error.
        close: (_socket, error) => (this.saidEnd && !error ? end() : gone()),
        error: gone,
      },
    }).catch((error: { code?: string }) => (error?.code === "ECONNREFUSED" && pause <= 160 && !this.over ? void setTimeout(connect, pause, pause * 2) : gone()))
    connect(10)
  }

  write(bytes: Uint8Array): void {
    if (this.over) return
    this.waiting.push(bytes); this.held += bytes.length
    this.give()
  }

  private give(): void {
    if (!this.socket || this.over) return
    for (let first; (first = this.waiting[0]);) {
      const taken = Math.max(0, this.socket.write(first))
      this.held -= taken
      if (taken < first.length) { this.waiting[0] = first.subarray(taken); return }
      this.waiting.shift()
    }
    if (this.noMore && !this.saidEnd) { this.saidEnd = true; this.socket.shutdown() }
    this.on.taken()
  }

  /** The app sends no more on this channel. */
  end(): void { this.noMore = true; this.give() }
  pause(): void { this.paused = true; this.socket?.pause() }
  resume(): void { this.paused = false; this.socket?.resume() }
  /** Breaks it off, and says nothing of it. */
  close(): void { this.over = true; this.waiting = []; this.held = 0; this.socket?.terminate() }
}
