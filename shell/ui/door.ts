// The way to a factory on another computer. A page cannot reach one itself, so it hands its request to the app, and gets the
// answer back as `fetch` would give it: a head first, then the bytes as they come. The app adds the sign-in, which this page
// never has. What goes to one factory goes over the line of that factory and no other.

import { call } from "./calls"

type Inside = { transformCallback(run: (sent: unknown) => void): number; unregisterCallback?(id: number): void }
type Part = ArrayBuffer | { status: number; headers: [string, string][] } | { end: true } | { broke: string; sent?: "no" | "maybe" } | { refused: string }

async function pack(body: BodyInit): Promise<string> {
  const bytes = new Uint8Array(await new Response(body).arrayBuffer())
  let text = ""
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}

const away = (why: string): TypeError => new TypeError(`The factory did not answer: ${why}.`)

/** Asks this factory, like `fetch` with a path from "/api/" on. */
export async function askFar(connection: string, path: string, init: RequestInit = {}): Promise<Response> {
  const app = (globalThis as { __TAURI_INTERNALS__?: Inside }).__TAURI_INTERNALS__
  if (!app) throw new TypeError("A page alone cannot reach another computer.")
  const { signal } = init
  signal?.throwIfAborted()
  // Who asks is said by the app. A page has nothing to say about it, so it does not even try.
  const headers = Object.fromEntries([...new Headers(init.headers)].filter(([name]) => name !== "authorization"))
  const body = init.body === undefined || init.body === null ? null : await pack(init.body)
  signal?.throwIfAborted()

  return new Promise<Response>((resolve, reject) => {
    const early = new Map<number, Part>()
    let next = 0
    let over = false
    let into: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | null = null

    const done = (): void => {
      over = true
      signal?.removeEventListener("abort", left)
      early.clear()
      app.unregisterCallback?.(outlet)
    }
    const stop = (): void => {
      if (over) return
      done()
      void call("factory_stop", { to }).catch(() => {})
    }
    const fail = (why: unknown): void => {
      if (over) return
      done()
      // Once there is a head, the answer itself breaks off. Before it, there is none.
      if (into) into.error(why)
      else reject(why)
    }
    const left = (): void => {
      const [why, stream] = [signal!.reason, into]
      stop()
      if (stream) stream.error(why)
      else reject(why)
    }

    const take = (part: Part): void => {
      if ("byteLength" in part) return into?.enqueue(new Uint8Array(part))
      if ("status" in part) {
        // These have no content, and a Response refuses to have any for them.
        const none = [101, 204, 205, 304].includes(part.status)
        const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({ start: (controller) => void (into = controller), cancel: stop })
        return resolve(new Response(none ? null : stream, { status: part.status, headers: part.headers }))
      }
      if ("end" in part) {
        const stream = into
        done()
        return stream?.close()
      }
      fail("refused" in part ? new Error(part.refused) : away(part.broke))
    }

    const outlet = app.transformCallback((sent) => {
      const { index, message } = sent as { index: number; message?: Part }
      // Tauri numbers what it sends, because two parts can overtake each other.
      if (over || message === undefined) return
      early.set(index, message)
      for (let part = early.get(next); part !== undefined && !over; part = early.get(next)) {
        early.delete(next++)
        take(part)
      }
    })
    const to = `__CHANNEL__:${outlet}`
    signal?.addEventListener("abort", left)
    call("factory_ask", { connection, method: init.method ?? "GET", path, headers, body, to }).catch((why: Error) => fail(away(why.message.replace(/\.$/, ""))))
  })
}
