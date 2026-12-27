// Server-Sent Events, read from a fetch body. EventSource cannot send an Authorization
// header, so the stream is parsed here.

export type SseEvent = { id: string | null; event: string; data: string }

/** The most one event may hold, in characters. The service cuts far below it. */
export const EVENT_MAX = 4_000_000

/**
 * Returns a function to feed with decoded text as it arrives. Chunks may split anywhere,
 * also inside a line ending. One event is reported per blank line, as the standard says. Throws
 * when one event goes on for more than `most`, so that a stream without an end cannot fill the memory.
 */
export function createSseParser(onEvent: (event: SseEvent) => void, most = EVENT_MAX): (chunk: string) => void {
  let buffer = ""
  let id: string | null = null
  let event = ""
  let data: string[] = []
  let held = 0
  let sawCr = false

  const line = (text: string) => {
    if (text === "") {
      if (data.length) onEvent({ id, event: event || "message", data: data.join("\n") })
      event = ""
      data = []
      held = 0
      return
    }
    if (text.startsWith(":")) return
    const colon = text.indexOf(":")
    const field = colon === -1 ? text : text.slice(0, colon)
    let value = colon === -1 ? "" : text.slice(colon + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    if (field === "data") {
      data.push(value)
      held += value.length
    } else if (field === "event") event = value
    else if (field === "id" && !value.includes("\0")) id = value
  }

  return (chunk) => {
    // A "\r\n" pair can arrive in two chunks: drop the "\n" that follows a trailing "\r".
    if (sawCr && chunk.startsWith("\n")) chunk = chunk.slice(1)
    sawCr = chunk.endsWith("\r")
    // What is held has no line ending in it, so only what came now is looked through.
    let start = 0
    let i = buffer.length
    buffer += chunk
    for (; i < buffer.length; i++) {
      const char = buffer[i]
      if (char !== "\n" && char !== "\r") continue
      line(buffer.slice(start, i))
      if (char === "\r" && buffer[i + 1] === "\n") i++
      start = i + 1
    }
    buffer = buffer.slice(start)
    if (held + buffer.length > most) throw new Error("An event of the live stream is too long.")
  }
}
