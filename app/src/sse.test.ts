import { describe, expect, it } from "vitest"
import { createSseParser, type SseEvent } from "./sse"

function collect(chunks: string[]): SseEvent[] {
  const seen: SseEvent[] = []
  const feed = createSseParser((event) => seen.push(event))
  for (const chunk of chunks) feed(chunk)
  return seen
}

describe("createSseParser", () => {
  it("reads one event per blank line", () => {
    expect(collect(["id: 1\ndata: a\n\nid: 2\ndata: b\n\n"])).toEqual([
      { id: "1", event: "message", data: "a" },
      { id: "2", event: "message", data: "b" },
    ])
  })

  it("joins data lines with a line break", () => {
    expect(collect(["data: one\ndata: two\n\n"])[0]?.data).toBe("one\ntwo")
  })

  it("survives a chunk boundary anywhere", () => {
    const text = 'id: 41\nevent: live\ndata: {"type":"hello"}\n\n'
    for (let cut = 1; cut < text.length; cut++) {
      expect(collect([text.slice(0, cut), text.slice(cut)])).toEqual([
        { id: "41", event: "live", data: '{"type":"hello"}' },
      ])
    }
  })

  it("accepts CR, LF and CRLF, also when CRLF is split between chunks", () => {
    expect(collect(["data: a\r\n\r\ndata: b\r\rdata: c\n\n"]).map((e) => e.data)).toEqual(["a", "b", "c"])
    expect(collect(["data: a\r", "\n\r", "\ndata: b\r\n\r\n"]).map((e) => e.data)).toEqual(["a", "b"])
  })

  it("skips comments and unknown fields, and keeps the last id", () => {
    const seen = collect([": keep-alive\n\nid: 7\nretry: 500\ndata: x\n\ndata: y\n\n"])
    expect(seen).toEqual([
      { id: "7", event: "message", data: "x" },
      { id: "7", event: "message", data: "y" },
    ])
  })

  it("strips exactly one leading space from a value", () => {
    expect(collect(["data:  two spaces\ndata:none\n\n"])[0]?.data).toBe(" two spaces\nnone")
  })

  it("reports nothing for an event without data", () => {
    expect(collect(["id: 3\n\nevent: ping\n\n"])).toEqual([])
  })
})
