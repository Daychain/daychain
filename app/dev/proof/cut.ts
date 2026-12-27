// A line that breaks. It stands between the app and a service on this computer, hands on every byte, and breaks where it is
// told to: in the middle of a question, in the middle of an answer, or so that the question still arrives a while later.

import type { Socket } from "bun"

/** Where one connection breaks. Null: it does not. */
export type Break =
  /** After so many bytes of the question. The rest never arrives. */
  | { at: "question"; bytes: number }
  /** After so many bytes of the answer. */
  | { at: "answer"; bytes: number }
  /** At once for whoever asks, while the whole question is handed on after `ms`, as something in between that keeps it would do. */
  | { at: "late"; ms: number }
  | null

type Side = { other: Socket<Side> | null; held: Uint8Array[]; plan: Break; left: number; late: boolean; full: Uint8Array[] }

/** `next` is asked for each connection, with the first bytes of what it carries. */
export function cutter(port: number, to: number, next: (head: string) => Break) {
  const open = new Set<Socket<Side>>()
  let broke = 0
  /** Writes what the other side does not take at once a little later. */
  const write = (socket: Socket<Side>, bytes: Uint8Array): void => {
    const side = socket.data
    if (side.full.length) return void side.full.push(bytes)
    const taken = socket.write(bytes)
    if (taken < bytes.length) side.full.push(bytes.slice(Math.max(0, taken)))
  }
  const drain = (socket: Socket<Side>): void => {
    const waiting = socket.data.full.splice(0)
    for (const bytes of waiting) write(socket, bytes)
  }
  const kill = (socket: Socket<Side> | null): void => {
    if (!socket) return
    open.delete(socket)
    socket.terminate()
  }

  const listener = Bun.listen<Side>({
    hostname: "127.0.0.1",
    port,
    socket: {
      async open(near) {
        near.data = { other: null, held: [], plan: null, left: 0, late: false, full: [] }
        open.add(near)
      },
      drain,
      close: (near) => {
        open.delete(near)
        if (!near.data.late) near.data.other?.end()
      },
      async data(near, bytes) {
        const side = near.data
        const head = new TextDecoder().decode(bytes.slice(0, 200))
        // Every question of a connection gets its own plan: a browser uses one connection for several.
        if (/^(GET|POST) /.test(head)) {
          side.plan = next(head)
          side.left = side.plan && "bytes" in side.plan ? side.plan.bytes : 0
        }
        const plan = side.plan
        if (plan?.at === "late") {
          side.late = true
          broke += 1
          const whole = bytes.slice()
          setTimeout(() => void Bun.connect({ hostname: "127.0.0.1", port: to, socket: { open: (far) => void far.write(whole), data: (far) => void far.end(), error() {} } }).catch(() => {}), plan.ms)
          return kill(near)
        }
        if (plan?.at === "question" && bytes.length >= side.left) {
          broke += 1
          const some = bytes.slice(0, side.left)
          if (side.other) {
            side.other.write(some)
            side.other.flush()
            const far = side.other
            setTimeout(() => kill(far), 5)
          }
          return kill(near)
        }
        if (side.other) return write(side.other, bytes)
        side.held.push(bytes.slice())
        if (side.held.length > 1) return
        await Bun.connect<Side>({
          hostname: "127.0.0.1",
          port: to,
          data: { other: near, held: [], plan: null, left: 0, late: false, full: [] },
          socket: {
            open(far) {
              open.add(far)
              side.other = far
              for (const held of side.held.splice(0)) write(far, held)
            },
            drain,
            data(far, answer) {
              const { plan } = side
              if (plan?.at !== "answer") return write(near, answer)
              if (answer.length < side.left) {
                side.left -= answer.length
                return write(near, answer)
              }
              broke += 1
              near.write(answer.slice(0, side.left))
              near.flush()
              kill(far)
              // What was handed on arrives before the end does.
              setTimeout(() => kill(near), 2)
            },
            close: (far) => {
              open.delete(far)
              near.end()
            },
            error() {},
          },
        }).catch(() => kill(near))
      },
      error() {},
    },
  })
  return {
    url: `http://127.0.0.1:${port}`,
    /** How many times it broke. */
    broke: () => broke,
    stop(): void {
      listener.stop(true)
      for (const socket of [...open]) kill(socket)
    },
  }
}
