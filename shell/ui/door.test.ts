import { afterEach, expect, test } from "bun:test"
import { askFar } from "./door"

const place = globalThis as { __TAURI_INTERNALS__?: unknown }
afterEach(() => delete place.__TAURI_INTERNALS__)

/** Stands in for the app: keeps what was called, and says parts to the page as Tauri does. */
function app(refuse?: string) {
  const calls: [string, any][] = []
  const outlets = new Map<number, (sent: unknown) => void>()
  let used = 0
  place.__TAURI_INTERNALS__ = {
    transformCallback: (run: (sent: unknown) => void) => (outlets.set(++used, run), used),
    unregisterCallback: (id: number) => outlets.delete(id),
    invoke: async (name: string, form: unknown) => {
      calls.push([name, form])
      if (refuse) throw refuse
      return null
    },
  }
  const say = (id: number, index: number, message: unknown) => outlets.get(id)?.({ index, message })
  return { calls, say, open: () => outlets.size }
}
const bytes = (text: string) => new TextEncoder().encode(text).buffer
const soon = () => new Promise((resolve) => setTimeout(resolve, 5))
const HEAD = { status: 200, headers: [["content-type", "application/json"], ["etag", '"v1"']] }

test("a question and its answer are those of fetch, without a sign-in", async () => {
  const { calls, say, open } = app()
  const asked = askFar("c_1", "/api/v1/me", { headers: { Accept: "application/json", Authorization: "Bearer x" } })
  await soon()
  expect(calls).toEqual([["factory_ask", { connection: "c_1", method: "GET", path: "/api/v1/me", headers: { accept: "application/json" }, body: null, to: "__CHANNEL__:1" }]])
  // Two parts that overtook each other.
  say(1, 1, bytes('{"a":'))
  say(1, 0, HEAD)
  say(1, 3, { end: true })
  say(1, 2, bytes('"ü"}'))
  const answer = await asked
  expect([answer.status, answer.ok, answer.headers.get("ETag")]).toEqual([200, true, '"v1"'])
  expect(await answer.json()).toEqual({ a: "ü" })
  expect(open()).toBe(0)
})

test("what is sent along goes as it is", async () => {
  const { calls } = app()
  void askFar("c_1", "/api/v1/files?name=a", { method: "POST", body: new Blob([new Uint8Array([0, 255, 7])]), headers: new Headers({ "Content-Type": "application/octet-stream" }) }).catch(() => {})
  void askFar("c_2", "/api/v1/goals", { method: "POST", body: '{"wish":"ü"}' }).catch(() => {})
  await soon()
  expect(calls.map(([, form]) => [form.connection, form.method, [...atob(form.body)].map((sign) => sign.charCodeAt(0))])).toEqual([
    ["c_1", "POST", [0, 255, 7]],
    ["c_2", "POST", [...new TextEncoder().encode('{"wish":"ü"}')]],
  ])
})

test("an answer without content is one", async () => {
  const { say } = app()
  const asked = askFar("c_1", "/api/v1/me")
  await soon()
  say(1, 0, { status: 304, headers: [["daychain-mark", "m7"]] })
  say(1, 1, { end: true })
  const answer = await asked
  expect([answer.status, answer.headers.get("Daychain-Mark"), await answer.text()]).toEqual([304, "m7", ""])
})

test("no answer is an error, as with a network that is gone", async () => {
  const { say } = app()
  const asked = askFar("c_1", "/api/v1/me")
  await soon()
  say(1, 0, { broke: "server-silent", sent: "no" })
  expect(asked).rejects.toThrow(TypeError)
  const half = askFar("c_1", "/api/v1/me")
  await soon()
  say(2, 0, HEAD)
  say(2, 1, bytes('{"a"'))
  say(2, 2, { broke: "factory-down" })
  expect((await half).text()).rejects.toThrow("did not answer")
  app("The service has to show first who it is.")
  expect(askFar("c_1", "/api/v1/me")).rejects.toThrow("has to show first")
  delete place.__TAURI_INTERNALS__
  expect(askFar("c_1", "/api/v1/me")).rejects.toThrow("cannot reach another computer")
})

test("whoever lets go ends it at the factory", async () => {
  const { calls, say, open } = app()
  const stop = new AbortController()
  const asked = askFar("c_1", "/api/events", { signal: stop.signal })
  await soon()
  stop.abort()
  expect(asked).rejects.toThrow("abort")
  await soon()
  expect(calls.at(-1)).toEqual(["factory_stop", { to: "__CHANNEL__:1" }])
  // The same with a stream that runs.
  const later = new AbortController()
  const live = askFar("c_1", "/api/events", { signal: later.signal })
  await soon()
  say(2, 0, HEAD)
  const reader = (await live).body!.getReader()
  say(2, 1, bytes("id: 1"))
  expect(new TextDecoder().decode((await reader.read()).value)).toBe("id: 1")
  later.abort()
  expect(reader.read()).rejects.toThrow("abort")
  // And when only the reading ends.
  const third = askFar("c_1", "/api/events")
  await soon()
  say(3, 0, HEAD)
  await (await third).body!.cancel()
  await soon()
  expect(calls.filter(([name]) => name === "factory_stop").map(([, form]) => form.to)).toEqual(["__CHANNEL__:1", "__CHANNEL__:2", "__CHANNEL__:3"])
  expect(open()).toBe(0)
  expect(askFar("c_1", "/api/me", { signal: AbortSignal.abort() })).rejects.toThrow("abort")
})
