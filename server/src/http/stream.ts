// One open stream of events: lines that are sent as they come, a sign of life in quiet times, and an end at once when the sign-in ends.
// Both protocols use it. What they send is theirs: http/events.ts and doors/calls/events.ts.

import type { SignedIn } from "../auth"
import type { Bus, Envelope } from "../bus"
import type { EndedBecause } from "../people/presence"
import type { Id } from "../protocol"
import type { Store } from "../store"
import type { Call, Inside } from "./types"

/** An event stream whose reader is this many bytes behind is closed. The client connects again. */
export const STREAM_BUFFER = 4 * 1024 * 1024
const HEARTBEAT_MS = 20_000
/** A comment line. Clients skip it. */
export const KEEP_ALIVE = ": keep-alive\n\n"

export const frame = (id: number | null, event: unknown) => `${id === null ? "" : `id: ${id}\n`}data: ${JSON.stringify(event)}\n\n`

/** A private conversation is heard by one person alone. Everything else goes to whoever is signed in. */
export const isFor = (store: Store, person: Id, { event }: Envelope): boolean => {
  return (event.type !== "chat" && event.type !== "chat.delta") || store.readsChat(event.session, person)
}
/** What came after `last`, for this person. Null: not all of it is kept. */
export const missedBy = (bus: Bus, store: Store, person: Id, last: number): Envelope[] | null => bus.since(last)?.filter(event => isFor(store, person, event)) ?? null

export type Lines = {
  /** What is sent at once. Something always is, because the answer's headers leave with the first bytes. */
  first: string
  hear(envelope: Envelope): string | null
  /** The last words, when the end is known. */
  last?(why: EndedBecause): string
}

/** `begin` gets the way to send something that no event of the bus stands for. `gone` is called once, whatever ended the stream. */
export function openStream({ o, store, bus, people }: Inside, c: Call, who: SignedIn, begin: (send: (line: string) => void) => Lines, gone?: () => void): Response {
  // A stream is quiet between keep-alive lines, so the server's idle limit must not end it.
  c.server.timeout(c.req, 0)
  const encoder = new TextEncoder()
  let end = (_why?: EndedBecause) => {}
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        let open = true, unsubscribe = () => {}, left = () => {}
        let timer: ReturnType<typeof setInterval> | undefined
        let lines: Lines | null = null
        end = why => {
          if (!open) return
          open = false
          unsubscribe()
          clearInterval(timer)
          left()
          gone?.()
          try {
            if (why && lines?.last) controller.enqueue(encoder.encode(lines.last(why)))
            controller.close()
          } catch {}
        }
        const send = (line: string) => {
          if (!open || !line) return
          controller.enqueue(encoder.encode(line))
          // The reader is too far behind. Close instead of holding more and more for it.
          if ((controller.desiredSize ?? 0) <= 0) end()
        }
        lines = begin(send)
        send(lines.first)
        const { hear } = lines
        unsubscribe = bus.subscribe(e => isFor(store, who.person, e) && send(hear(e) ?? ""))
        // The keep-alive line also notices a sign-in that ended by itself, or that another program ended.
        const beat = (): void => {
          // When that cannot be read, the line ends without saying why, and the app asks again.
          try { people.stillIn(who.id) ? send(KEEP_ALIVE) : end("signed-out") } catch { end() }
        }
        timer = setInterval(beat, o.heartbeatMs ?? HEARTBEAT_MS)
        // The page says so when nobody looks at it, and opens its line anew when somebody does. The light line has only numbers, for an app
        // that shows something else.
        const looks = c.query.get("looks") !== "0" && c.query.get("scope") !== "summary"
        left = people.presence.came({ device: who.id, person: who.person, looks, end: why => end(why) })
      },
      cancel: () => end(),
    },
    new ByteLengthQueuingStrategy({ highWaterMark: STREAM_BUFFER }),
  )
  c.req.signal.addEventListener("abort", () => end())
  return new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
}
