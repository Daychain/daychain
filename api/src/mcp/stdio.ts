// Standard input and output: one message a line, and nothing else on the way out. Several calls run side by side. When the client closes its
// end, everything that is still running is given up, because nobody waits for it any more.

import { LIMITS, type ClientCan, type Door, type Rpc } from "../../contract"
import { canOf, CODE, fault, isThing } from "./protocol"

export async function serveStdio(door: Door, o: { input: ReadableStream<Uint8Array>; write(line: string): void; signal: AbortSignal }): Promise<void> {
  const running = new Map<string | number, AbortController>(), jobs = new Set<Promise<void>>(), over = new AbortController(), end = AbortSignal.any([o.signal, over.signal])
  /** What the client said in the handshake of the older protocols. With the newest one it stays empty. */
  let session: ClientCan | undefined
  const send = (message: Rpc): void => { if (!end.aborted) o.write(JSON.stringify(message)) }

  const take = (line: string): void => {
    let message: Rpc
    try { message = JSON.parse(line) } catch { return send(fault(undefined, CODE.parse, "This line is no JSON.")) }
    // Lists of messages were allowed once and never with a version that is spoken here.
    if (!isThing(message)) return send(fault(undefined, CODE.request, "One message a line, please."))
    if (message.method === "notifications/cancelled") {
      const id = message.params?.requestId
      if (typeof id === "string" || typeof id === "number") running.get(id)?.abort()
      return
    }
    if (message.method === "initialize") { try { session = canOf(message) } catch { /* The door says what is wrong with it. */ } }
    const stop = new AbortController(), id = message.method === undefined ? undefined : message.id
    if (id !== undefined) running.set(id, stop)
    const job = door.handle(message, send, { signal: AbortSignal.any([stop.signal, end]), ...(session ? { session } : {}) })
      .catch(() => { if (id !== undefined) send(fault(id, CODE.inside, "A fault in Daychain.")) })
      .finally(() => { if (id !== undefined && running.get(id) === stop) running.delete(id); jobs.delete(job) })
    jobs.add(job)
  }

  const reader = o.input.getReader(), decoder = new TextDecoder(), gone = (): void => void reader.cancel().catch(() => {})
  o.signal.addEventListener("abort", gone)
  let held = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      held += decoder.decode(value, { stream: true })
      for (let at; (at = held.indexOf("\n")) >= 0; ) { const line = held.slice(0, at).trim(); held = held.slice(at + 1); if (line) take(line) }
      // A line without an end would fill the memory.
      if (held.length > LIMITS.bodyBytes) { send(fault(undefined, CODE.request, "A message this long is not taken.")); break }
    }
    if (held.trim() && held.length <= LIMITS.bodyBytes) take(held.trim())
    // What was asked just before the end still gets its answer, but nobody waits long for it.
    if (jobs.size && !o.signal.aborted) await Promise.race([Promise.allSettled(jobs), new Promise(done => setTimeout(done, 1_500))])
  } finally {
    over.abort()
    o.signal.removeEventListener("abort", gone)
    door.close()
  }
}
