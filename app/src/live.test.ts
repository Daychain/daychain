import { describe, expect, it, vi } from "vitest"
import type { Live } from "@protocol"
import { backoff, parseLive, startLive, type LiveStatus } from "./live"

const encoder = new TextEncoder()

function stream(chunks: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } })
}

const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 1))
  expect(done()).toBe(true)
}

describe("parseLive", () => {
  it("keeps known events and drops the rest", () => {
    expect(parseLive('{"type":"hello","protocol":1,"at":5}')).toEqual({ type: "hello", protocol: 1, at: 5 })
    expect(parseLive('{"type":"something-new"}')).toBeNull()
    expect(parseLive("not json")).toBeNull()
    expect(parseLive("null")).toBeNull()
  })
})

describe("backoff", () => {
  it("grows from half a second and stops at fifteen", () => {
    const mid = () => 0.5
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => backoff(n, mid))).toEqual([500, 1000, 2000, 4000, 8000, 15000, 15000, 15000])
    expect(backoff(1, () => 0)).toBe(375)
    expect(backoff(1, () => 1)).toBe(625)
  })
})

describe("startLive", () => {
  it("reconnects with the last event id and reports the states in order", async () => {
    const requests: Record<string, string>[] = []
    const events: Live[] = []
    const states: LiveStatus[] = []
    let missed = 0
    const replies = [
      () => stream(['id: 1\ndata: {"type":"hello","protocol":1,"at":1}\n\n', 'id: 2\ndata: {"type":"chat.delta","session":"s","message":"m","text":"Hi"}\n\n']),
      () => {
        throw new TypeError("network down")
      },
      () => stream(['id: 3\ndata: {"type":"chat.delta","session":"s","message":"m","text":" there"}\n\n']),
    ]
    let stop = () => {}
    const fetcher = async (_url: string, init?: RequestInit) => {
      requests.push({ ...(init?.headers as Record<string, string>) })
      const reply = replies[requests.length - 1]
      if (!reply) {
        stop()
        throw new DOMException("stopped", "AbortError")
      }
      return reply()
    }

    stop = startLive({
      getToken: () => "secret",
      onEvent: (event) => events.push(event),
      onStatus: (status) => states.push(status),
      onUnauthorized: () => states.push("down"),
      onMissed: () => (missed += 1),
      fetcher,
      delay: () => 0,
    })

    await until(() => requests.length === 4)
    expect(requests[0]).toEqual({ Accept: "text/event-stream", Authorization: "Bearer secret" })
    expect(requests[1]?.["Last-Event-ID"]).toBe("2")
    expect(requests[2]?.["Last-Event-ID"]).toBe("2")
    expect(requests[3]?.["Last-Event-ID"]).toBe("3")
    expect(events.map((e) => e.type)).toEqual(["hello", "chat.delta", "chat.delta"])
    expect(states).toEqual(["connecting", "open", "down", "down", "open", "down"])
    // The first hello is the start, and the second stream resumed: nothing was missed.
    expect(missed).toBe(0)
  })

  it("says that events were missed when the service answers a reconnect with hello", async () => {
    const requests: Record<string, string>[] = []
    const order: string[] = []
    const replies = [
      () => stream(['id: 7\ndata: {"type":"hello","protocol":1,"at":1}\n\n', 'id: 8\ndata: {"type":"chat.delta","session":"s","message":"m","text":"Hi"}\n\n']),
      // The service started again: it cannot resume from 8, so it opens with hello and its own ids.
      () => stream(['id: 0\ndata: {"type":"hello","protocol":1,"at":2}\n\n', 'id: 1\ndata: {"type":"chat.delta","session":"s","message":"m","text":"!"}\n\n']),
      // A keep-alive only: resumed, with nothing missed.
      () => stream([": keep-alive\n\n"]),
    ]
    let stop = () => {}
    const fetcher = async (_url: string, init?: RequestInit) => {
      requests.push({ ...(init?.headers as Record<string, string>) })
      const reply = replies[requests.length - 1]
      if (!reply) {
        stop()
        throw new DOMException("stopped", "AbortError")
      }
      return reply()
    }
    stop = startLive({
      getToken: () => "secret",
      onEvent: (event) => order.push(event.type),
      onStatus: () => {},
      onUnauthorized: () => {},
      onMissed: () => order.push("missed"),
      fetcher,
      delay: () => 0,
    })
    await until(() => requests.length === 4)
    // It asked to resume, and still believed the answer over its own request.
    expect(requests[1]?.["Last-Event-ID"]).toBe("8")
    expect(order).toEqual(["hello", "chat.delta", "missed", "hello", "chat.delta"])
    expect(requests[2]?.["Last-Event-ID"]).toBe("1")
  })

  it("ends a stream that went silent and connects again", async () => {
    const requests: Record<string, string>[] = []
    const states: LiveStatus[] = []
    let aborted = 0
    let stop = () => {}
    const fetcher = async (_url: string, init?: RequestInit) => {
      requests.push({ ...(init?.headers as Record<string, string>) })
      if (requests.length === 3) {
        stop()
        throw new DOMException("stopped", "AbortError")
      }
      // Sends one event and then nothing, without ever closing: a connection that stalled.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`id: ${requests.length}\ndata: {"type":"hello","protocol":1,"at":1}\n\n`))
          init?.signal?.addEventListener("abort", () => {
            aborted += 1
            controller.error(new DOMException("aborted", "AbortError"))
          })
        },
      })
      return new Response(body, { status: 200 })
    }
    stop = startLive({ getToken: () => "secret", onEvent: () => {}, onStatus: (status) => states.push(status), onUnauthorized: () => {}, fetcher, delay: () => 0, idleMs: 20 })
    await until(() => requests.length === 3)
    expect(aborted).toBe(2)
    expect(states).toEqual(["connecting", "open", "down", "open", "down"])
    expect(requests[1]?.["Last-Event-ID"]).toBe("1")
  })

  it("tells the service when nobody looks any more, and goes on where it was without saying that it was away", async () => {
    const asked: [string, string | undefined][] = []
    const states: LiveStatus[] = []
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true)
    const fetcher = async (url: string, init?: RequestInit) => {
      asked.push([url, (init?.headers as Record<string, string>)["Last-Event-ID"]])
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`id: ${asked.length}\ndata: {"type":"chat.delta","session":"s","message":"m","text":"Hi"}\n\n`))
          init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")))
        },
      })
      return new Response(body, { status: 200 })
    }
    const stop = startLive({ getToken: () => "secret", onEvent: () => {}, onStatus: (status) => states.push(status), onUnauthorized: () => {}, fetcher, delay: () => 0, awayMs: 30 })
    await until(() => asked.length === 1)
    // A glance at something else is no leaving.
    focus.mockReturnValue(false)
    window.dispatchEvent(new Event("blur"))
    focus.mockReturnValue(true)
    window.dispatchEvent(new Event("focus"))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(asked).toHaveLength(1)
    focus.mockReturnValue(false)
    window.dispatchEvent(new Event("blur"))
    await until(() => asked.length === 2)
    focus.mockReturnValue(true)
    window.dispatchEvent(new Event("focus"))
    await until(() => asked.length === 3)
    stop()
    window.dispatchEvent(new Event("blur"))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(asked).toEqual([["/api/events", undefined], ["/api/events?looks=0", "1"], ["/api/events", "2"]])
    expect(states).not.toContain("down")
    focus.mockRestore()
  })

  it("stops and says so when the token is refused", async () => {
    let refused = 0
    let calls = 0
    startLive({
      getToken: () => "old",
      onEvent: () => {},
      onStatus: () => {},
      onUnauthorized: () => (refused += 1),
      fetcher: async () => ((calls += 1), new Response("", { status: 401 })),
      delay: () => 0,
    })
    await until(() => refused === 1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(calls).toBe(1)
  })

  it("waits longer each time when streams end as soon as they begin, and leaves no listener behind", async () => {
    const tries: number[] = []
    const added = vi.spyOn(AbortSignal.prototype, "addEventListener")
    const removed = vi.spyOn(AbortSignal.prototype, "removeEventListener")
    let calls = 0
    const stop = startLive({
      getToken: () => "secret", onEvent: () => {}, onStatus: () => {}, onUnauthorized: () => {}, goodMs: 40,
      // The sixth stands long enough to be a good one.
      fetcher: async () => (++calls === 6 ? new Response(new ReadableStream({ start: (controller) => void setTimeout(() => controller.close(), 80) })) : stream([": hi\n\n"])),
      delay: (attempt) => (tries.push(attempt), 0),
    })
    await until(() => tries.length >= 7)
    stop()
    expect(tries.slice(0, 7)).toEqual([1, 2, 3, 4, 5, 1, 2])
    expect(added.mock.calls.length - removed.mock.calls.length).toBeLessThanOrEqual(2)
    vi.restoreAllMocks()
  })

  it("ends a stream whose event never ends, and asks for everything afresh", async () => {
    const requests: Record<string, string>[] = []
    let read = 0
    let ended = false
    const stop = startLive({
      getToken: () => "secret", onEvent: () => {}, onStatus: () => {}, onUnauthorized: () => {}, delay: () => 0,
      fetcher: async (_url, init) => {
        requests.push({ ...(init?.headers as Record<string, string>) })
        if (requests.length > 1) return new Response(new ReadableStream({ start: () => {} }))
        init?.signal?.addEventListener("abort", () => (ended = true))
        const block = encoder.encode("x".repeat(1_000_000))
        return new Response(new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(encoder.encode('id: 4\ndata: {"type":"hello","protocol":1,"at":1}\n\ndata: ')), pull: (controller) => (controller.enqueue(block), void (read += 1)) }))
      },
    })
    await until(() => requests.length === 2)
    stop()
    expect(ended).toBe(true)
    expect(read).toBeLessThan(10)
    expect(requests[1]).not.toHaveProperty("Last-Event-ID")
  })
})
