// In-process publish/subscribe for Live events, with a bounded replay buffer
// so a client that reconnects with Last-Event-ID misses nothing.

import type { Live } from "./protocol"

export type Envelope = { id: number; event: Live }

export type Bus = {
  /** Gives the event the next id, keeps it for replay and hands it to every subscriber. Returns the id. */
  publish(event: Live): number
  /** Calls `fn` for every event published from now on. Returns the function that stops it. */
  subscribe(fn: (envelope: Envelope) => void): () => void
  /**
   * Events with an id above `id`, oldest first. Null when the buffer cannot prove it has all of
   * them (the id is older than the buffer or was never issued here): the client must load again.
   */
  since(id: number): Envelope[] | null
  /** The id of the latest event, or the starting id when nothing was published yet. */
  last(): number
}

/**
 * Ids start at `start` and grow by one. The default start is the current time in
 * milliseconds, so ids from an earlier process are always lower and are answered with null by since().
 */
export function createBus(capacity = 2000, start: number = Date.now()): Bus {
  const buffer: Envelope[] = []
  const subscribers = new Set<(envelope: Envelope) => void>()
  let last = start

  return {
    publish(event) {
      const envelope = { id: ++last, event }
      buffer.push(envelope)
      if (buffer.length > capacity) buffer.shift()
      // One failing subscriber must not keep the event from the others.
      for (const fn of [...subscribers]) {
        try {
          fn(envelope)
        } catch {}
      }
      return envelope.id
    },
    subscribe(fn) {
      subscribers.add(fn)
      return () => {
        subscribers.delete(fn)
      }
    },
    since(id) {
      if (id > last || id < start) return null
      if (id === last) return []
      const oldest = buffer[0]
      if (!oldest || oldest.id > id + 1) return null
      return buffer.slice(id + 1 - oldest.id)
    },
    last: () => last,
  }
}
