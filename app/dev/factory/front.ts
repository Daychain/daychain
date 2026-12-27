// The door in front of a made-up factory. It hands every call on to the real service, and does what a line can do: go, come
// back, be slow, or break in the middle of an answer. It also hears the orders of whoever works on the app.

import type { Factory } from "./factory"

const HELP = `question       an agent asks something that a person has to answer
go             the next agent that stands still goes on with its work
fail           a finished goal is tried again, and a promise does not hold
away, back     the factory does not answer any more, and answers again
talk           you tell everybody at work something
silent, speaks the same for the engine alone, while the service answers
slow <ms>      every answer waits so long, to see what is there while something loads. "slow 0" ends it
broken <part>  reading what has this in its address fails, for example "broken goals". "broken" alone ends it
cut            the answer to the next change breaks off in the middle, after it was done
drop           every open line of events ends once`

/** The same stream, which ends in good order when it is told to. */
function until(body: ReadableStream<Uint8Array>, stop: AbortSignal): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  const stopped = new Promise<{ done: true; value?: undefined }>((resolve) => stop.addEventListener("abort", () => resolve({ done: true })))
  return new ReadableStream({
    async pull(to) {
      const { done, value } = await Promise.race([reader.read(), stopped])
      if (!done) return to.enqueue(value)
      to.close()
      await reader.cancel().catch(() => {})
    },
    cancel: () => reader.cancel(),
  })
}

/** What a page of this computer needs to hear to be allowed to ask, wherever it came from. */
function allowing(request: Request): Record<string, string> {
  const origin = request.headers.get("origin")
  if (!origin || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return {}
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "*", "access-control-allow-headers": request.headers.get("access-control-request-headers") ?? "", "access-control-expose-headers": "*", "access-control-max-age": "600", vary: "origin" }
}

export function openFront({ port, factory, name }: { port: number; factory: Factory; name: string }) {
  let slow = 0
  let broken = ""
  let cutNext = false
  let lines = new AbortController()

  async function hand(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url)
    if (pathname.startsWith("/dev/")) return hear(request, pathname.slice(5) + decodeURIComponent(search.replace("?", " ")))
    const reads = request.method === "GET"
    const stream = pathname === "/api/v1/events" || pathname === "/api/events"
    if (slow && !stream) await Bun.sleep(slow)
    if (broken && reads && !stream && pathname.includes(broken)) return Response.json({ type: "urn:daychain:problem:broken", title: "Something broke in the factory", status: 500, detail: "This was asked for by the mock.", code: "broken", next: "", retry: 8, request: "rq_mock" }, { status: 500 })

    const headers = new Headers(request.headers)
    const token = headers.get("authorization")?.replace("Bearer ", "")
    if (token) headers.set("authorization", `Bearer ${factory.tokenOf(token)}`)
    // The service only takes changes from its own pages, and this is its own address to it.
    if (headers.has("origin")) headers.set("origin", factory.url)
    headers.delete("sec-fetch-site")
    headers.delete("host")
    const answer = await fetch(factory.url + pathname + search, { method: request.method, headers, body: reads ? null : await request.arrayBuffer(), redirect: "manual", signal: request.signal })
    // What was packed is unpacked by now.
    const out = new Headers(answer.headers)
    for (const left of ["content-encoding", "content-length", "transfer-encoding"]) out.delete(left)
    if (cutNext && !reads) {
      cutNext = false
      const bytes = new Uint8Array(await answer.arrayBuffer())
      return new Response(new ReadableStream({ start: (to) => to.enqueue(bytes.slice(0, bytes.length / 2)), pull: () => Promise.reject(new Error("The line was cut.")) }), { status: answer.status, headers: out })
    }
    return new Response(stream && answer.body ? until(answer.body, lines.signal) : answer.body, { status: answer.status, headers: out })
  }

  async function answer(request: Request): Promise<Response> {
    const allowed = allowing(request)
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: allowed })
    const response = await hand(request).catch(() => new Response(null, { status: 502 }))
    for (const [name, value] of Object.entries(allowed)) response.headers.set(name, value)
    return response
  }

  const listen = () => Bun.serve({ hostname: "127.0.0.1", port, idleTimeout: 0, fetch: answer, error: () => new Response(null, { status: 502 }) })
  let server: ReturnType<typeof listen> | null = listen()
  /** Orders still come in while the factory is away. */
  const orders = Bun.serve({ hostname: "127.0.0.1", port: port + 1, fetch: (request) => hear(request, decodeURIComponent(new URL(request.url).pathname.slice(1))) })

  /** A page cannot give orders, only somebody on this computer. */
  async function hear(request: Request, words: string): Promise<Response> {
    if (request.method !== "POST" || request.headers.has("origin")) return new Response(`${HELP}\n`, { status: request.method === "GET" ? 200 : 403 })
    return new Response(`${await order(words)}\n`)
  }

  function drop(): void {
    lines.abort()
    lines = new AbortController()
  }

  async function order(words: string): Promise<string> {
    const [word = "", ...rest] = words.trim().split(/\s+/)
    if (word === "away") {
      // The dev server of the app does not hand on that a line broke, only that it ended.
      drop()
      await Bun.sleep(50)
      await server?.stop(true)
      server = null
      return `${name} is away.`
    }
    if (word === "back") {
      server ??= listen()
      return `${name} is back.`
    }
    if (word === "slow") {
      slow = Math.max(0, Number(rest[0] ?? 3_000) || 0)
      return slow ? `Every answer waits ${slow} ms.` : "Answers come at once."
    }
    if (word === "broken") {
      broken = rest[0] ?? ""
      return broken ? `Reading "${broken}" fails.` : "Everything can be read."
    }
    if (word === "cut") {
      cutNext = true
      return "The answer to the next change breaks off."
    }
    if (word === "drop") {
      drop()
      return "Every line of events ended."
    }
    return ["question", "go", "fail", "talk", "silent", "speaks"].includes(word) ? factory.tell(word) : HELP
  }

  return {
    order,
    async stop(): Promise<void> {
      await server?.stop(true)
      await orders.stop(true)
    },
  }
}
