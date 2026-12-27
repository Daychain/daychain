// MCP over the standard input and output of a program in a container: one message
// on each line. The client has a transport for this that starts the program on this
// machine, which is why it is not used.

import { Trouble } from "./trouble"

export type Line = { input: WritableStream<Uint8Array>; output: ReadableStream<Uint8Array> }
/** The part of the client's Transport that matters here. */
export type Transport = {
  start(): Promise<void>
  send(message: unknown): Promise<void>
  close(): Promise<void>
  onclose?: (() => void) | undefined
  onerror?: ((error: Error) => void) | undefined
  onmessage?: ((message: never) => void) | undefined
}
export type LineTransport = Transport & {
  /** By these two names the client knows that it talks to a program. It then takes silence for an old server and not for a broken one. */
  readonly stderr: null
  readonly pid: null
  /** Why it ended, when the program is to blame. */
  fault: Trouble | null
  /** Begins to count again. Called before each request. */
  fresh(): void
}

/** Lines of a program that are no messages. Some print a greeting. */
const MOST_ODD = 100

/** `most` bytes may come for one request, whatever they are. */
export function lineTransport({ input, output }: Line, most: number): LineTransport {
  const writer = input.getWriter(), reader = output.getReader(), encoder = new TextEncoder(), decoder = new TextDecoder()
  let size = 0, odd = 0, over = false, rest = ""
  const end = (fault: Trouble | null): void => {
    if (over) return
    over = true
    transport.fault = fault
    void reader.cancel().catch(() => {})
    void writer.close().catch(() => {})
    if (fault) transport.onerror?.(fault)
    transport.onclose?.()
  }
  const read = async (): Promise<void> => {
    for (;;) {
      const { value, done } = await reader.read()
      if (over) return
      if (done) return end(new Trouble("no_answer", "The program of this service ended."))
      if ((size += value.length) > most) return end(new Trouble("too_large", "The program of this service sent too much and was stopped."))
      rest += decoder.decode(value, { stream: true })
      const lines = rest.split("\n")
      rest = lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        let message: unknown
        try { message = JSON.parse(line) } catch { message = null }
        if (typeof message === "object" && message !== null && (message as { jsonrpc?: unknown }).jsonrpc === "2.0") transport.onmessage?.(message as never)
        else if (++odd > MOST_ODD) return end(new Trouble("not_mcp", "The program of this service does not speak MCP."))
        if (over) return
      }
    }
  }
  const transport: LineTransport = {
    stderr: null, pid: null, fault: null,
    fresh() { size = 0 },
    async start() { void read().catch(() => end(new Trouble("no_answer", "The connection to the program of this service was lost."))) },
    async send(message) {
      if (over) throw transport.fault ?? new Trouble("no_answer", "The program of this service has ended.", "no")
      await writer.write(encoder.encode(`${JSON.stringify(message)}\n`))
    },
    async close() { end(null) },
  }
  return transport
}
