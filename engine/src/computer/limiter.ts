// Shares a fixed amount of memory between the computers of one engine. Callers wait their turn, in order.

export type Limiter = {
  /** Waits until `memoryMb` is free. Call the result once the computer is gone. Rejects when `signal` aborts first. */
  acquire(memoryMb: number, signal?: AbortSignal): Promise<() => void>
}

export class WaitEnded extends Error {
  constructor() {
    super("Nobody waits for this computer any more.")
  }
}

/** The capacity is asked for once, when the first computer is wanted. */
export function memoryLimiter(capacity: number | (() => Promise<number>)): Limiter {
  const queue: { memoryMb: number; admit: () => void }[] = []
  let used = 0
  let known: number | null = typeof capacity === "number" ? capacity : null

  const admitNext = (total: number) => {
    while (queue[0] && used + queue[0].memoryMb <= total) {
      const next = queue.shift()!
      used += next.memoryMb
      next.admit()
    }
  }

  return {
    async acquire(memoryMb, signal) {
      const total = (known ??= await (capacity as () => Promise<number>)())
      if (memoryMb > total) {
        throw new Error(`This computer needs ${memoryMb} MB of memory, but only ${total} MB may be used here.`)
      }
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new WaitEnded())
        const leave = () => {
          queue.splice(queue.indexOf(place), 1)
          reject(new WaitEnded())
          admitNext(total)
        }
        const place = { memoryMb, admit: () => (signal?.removeEventListener("abort", leave), resolve()) }
        signal?.addEventListener("abort", leave, { once: true })
        queue.push(place)
        admitNext(total)
      })
      let released = false
      return () => {
        if (released) return
        released = true
        used -= memoryMb
        admitNext(total)
      }
    },
  }
}
