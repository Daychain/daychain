// The typed client: what it sends for every operation, and what it makes of every answer, also of a line that breaks in the middle.

import { describe, expect, test } from "bun:test"
import { HEADERS, PREFIX, type Line, type StreamItem } from "../contract"
import { CallError, NeedsPerson, problem } from "../ends"
import { all, fault, operation, params, sample, type Name } from "../operations"
import { makeClient, NoAnswer, readEvents, requestOf } from "../src/client"

type Seen = { url: URL; init: RequestInit & { headers: Record<string, string> } }
const line = (answer: (seen: Seen, turn: number) => Response | Promise<Response>): Line & { seen: Seen[] } => { const seen: Seen[] = []; return { where: "garden", seen, close() {}, async fetch(path, init) { const it = { url: new URL(path, "http://x"), init: init as Seen["init"] }; seen.push(it); return answer(it, seen.length) } } }
const data = (body: unknown, more: ResponseInit = {}): Response => Response.json(body as object, more), signIn = { kind: "person" as const, token: "secret-word" }
const status = sample(operation("factory.status").out)

/** Reads a request as the service does: from the address, the search part and the body, by the schema. */
function read(name: Name, { path, init }: ReturnType<typeof requestOf>): Record<string, unknown> {
  const it = operation(name), url = new URL(path, "http://x"), pattern = new RegExp(`^${PREFIX}${it.http!.path.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)")}$`), found = pattern.exec(url.pathname)
  if (!found) throw new Error(`${path} is not ${it.http!.path}`)
  const kinds = (field: string): string[] => { const list = (schema: any): string[] => [schema.type, ...(schema.anyOf ?? []).flatMap(list)].flat().filter(Boolean); const schema = it.in.properties![field] as any; return list(schema?.$ref ? { type: "string" } : schema) }
  const one = (field: string, text: string): unknown => (kinds(field).some(kind => kind === "integer" || kind === "number") ? Number(text) : kinds(field).includes("boolean") ? text === "true" : text)
  const input: Record<string, unknown> = { ...Object.fromEntries(Object.entries(found.groups ?? {}).map(([field, value]) => [field, one(field, decodeURIComponent(value))])), ...(init.body && !it.body ? JSON.parse(init.body as string) as object : {}) }
  for (const field of new Set(url.searchParams.keys())) { const values = url.searchParams.getAll(field); input[field] = kinds(field).includes("array") ? values : one(field, values[0]!) }
  return input
}

describe("what is sent", () => {
  test("the example of every operation comes back out of its request as it went in", () => {
    let count = 0
    for (const [name, it] of all) {
      if (!it.http) continue
      const request = requestOf(name, it.example as Record<string, unknown>, {})
      expect([name, read(name, request)]).toEqual([name, it.example as never])
      expect([name, request.init.method]).toEqual([name, it.http.method])
      count++
    }
    expect(count).toBeGreaterThan(300)
  })
  test("names with every sign, and none that would lead to another address", () => {
    for (const project of ["a/b", "ü ber?x=1#y", "%2e%2e", "a&b", "..."]) expect(read("projects.get", requestOf("projects.get", { project }, {}))).toEqual({ project })
    for (const project of ["", ".", ".."]) expect(() => requestOf("projects.get", { project }, {})).toThrow(CallError)
    expect(params("/projects/{project}")).toEqual(["project"])
  })
  test("a key for what is not safe to repeat, the sign-in in its header and never in an address", async () => {
    const it = line(() => data(sample(operation("goals.create").out))), client = makeClient(it, signIn, { surface: "command" })
    await client.call("goals.create", { project: "p", title: "x" })
    const { url, init } = it.seen[0]!
    expect([init.headers["authorization"], init.headers["user-agent"], init.redirect, url.href.includes("secret-word")]).toEqual(["Bearer secret-word", "daychain-command", "error", false])
    expect(init.headers[HEADERS.key]).toMatch(/^[0-9a-f-]{36}$/)
    await client.call("goals.create", { project: "p", title: "x" }, { key: "my-own-key", if: "v7", fields: ["id", "state"] })
    expect(it.seen[1]!.init.headers).toMatchObject({ [HEADERS.key]: "my-own-key", [HEADERS.if]: "v7" })
    expect(it.seen[1]!.url.searchParams.get("fields")).toBe("id,state")
    await client.ask("goals.create", { project: "p", title: "x" }, { try: true })
    expect([it.seen[2]!.init.headers[HEADERS.key], it.seen[2]!.init.headers[HEADERS.try]]).toEqual([undefined, "1"])
  })
})

describe("what comes back", () => {
  test("data with its version and its place in the record", async () => {
    const client = makeClient(line(() => data(status, { headers: { etag: 'W/"v3"', [HEADERS.mark]: "ev_9" } })), signIn)
    expect(await client.ask("factory.status", {})).toEqual({ got: "data", data: status as never, version: "v3", mark: "ev_9" })
  })
  test("a request, a job, a trial and a file are told apart", async () => {
    const ask = sample(operation("asks.get").out), job = sample(operation("jobs.get").out), trial = { would: ["x"], possible: true, problem: null, asks: false, costs: null, files: [] }
    const got = async (name: Name, answer: Response, options = {}): Promise<string> => (await makeClient(line(() => answer), signIn).any(name, operation(name).example, options)).got
    expect(await got("limits.set", data(ask, { status: 202 }))).toBe("ask")
    expect(await got("asks.get", data(ask))).toBe("data")
    expect(await got("goals.create", data(trial), { try: true })).toBe("try")
    const long = all.find(([, it]) => it.takes === "long" && it.http)![0]
    expect(await got(long, data(job, { status: 202 }))).toBe("job")
    const file = await makeClient(line(() => new Response("abc", { headers: { [HEADERS.sha256]: "d1", "content-type": "image/png" } })), signIn).file("proof.get", operation("proof.get").example as never)
    expect([file.type, file.sha256, await new Response(file.body).text()]).toEqual(["image/png", "d1", "abc"])
    await expect(makeClient(line(() => data(ask, { status: 202 })), signIn).call("limits.set", operation("limits.set").example as never)).rejects.toBeInstanceOf(NeedsPerson)
  })
  test("refusals: ours in its own words, and others in ours", async () => {
    const got = async (answer: () => Response) => { const it = await makeClient(line(answer), signIn).ask("me.get", {}); return it.got === "problem" ? it.problem : null }
    expect(await got(() => data({ ...problem("limit", "Too much today."), next: "Wait until midnight." }, { status: 429 }))).toMatchObject({ code: "limit", detail: "Too much today.", next: "Wait until midnight." })
    expect((await got(() => data({ error: "no" }, { status: 401 })))!.code).toBe("signed-out")
    expect((await got(() => new Response("<html>", { status: 404 })))!.code).toBe("protocol")
    expect((await got(() => new Response("<html>hello", { status: 200 })))!.code).toBe("protocol")
    expect((await got(() => new Response("", { status: 429, headers: { "retry-after": "7" } })))).toMatchObject({ code: "slow-down", retry: 7 })
    expect((await got(() => new Response("oops", { status: 500 })))!.code).toBe("broken")
    // A code that is only a name of the language is no code of ours.
    expect((await got(() => data({ code: "constructor", detail: "x" }, { status: 400 })))!.code).toBe("broken")
  })
  test("an answer without an end is not kept", async () => {
    let sent = 0
    const client = makeClient(line(() => new Response(new ReadableStream({ pull(controller) { sent++; controller.enqueue(new Uint8Array(1_000_000)) } }))), signIn), answer = await client.ask("me.get", {})
    expect([answer.got === "problem" && answer.problem.code, sent < 20]).toEqual(["too-large", true])
  })
})

describe("a line that breaks", () => {
  const broken = (): never => { throw new Error("socket closed") }
  test("a read and a call with a key are sent once more, with the same key", async () => {
    const it = line((_, turn) => (turn === 1 ? broken() : data(sample(operation("goals.create").out)))), client = makeClient(it, signIn)
    await client.call("goals.create", { project: "p", title: "x" })
    expect(it.seen[0]!.init.headers[HEADERS.key]).toBe(it.seen[1]!.init.headers[HEADERS.key]!)
  })
  test("after that it says that nobody knows, and gives the key", async () => {
    const it = line(broken), error = await makeClient(it, signIn).call("goals.create", { project: "p", title: "x" }).catch((error: unknown) => error) as NoAnswer
    expect([it.seen.length, error instanceof NoAnswer, error.sent, error.key]).toEqual([2, true, "maybe", it.seen[0]!.init.headers[HEADERS.key]!])
  })
  test("what never left is not sent again, and is said", async () => {
    const it = line(() => { throw new NoAnswer("garden", "no") }), error = await makeClient(it, signIn).call("goals.create", { project: "p", title: "x" }).catch((error: unknown) => error) as NoAnswer
    expect([it.seen.length, error.sent, error.key]).toEqual([1, "no", null])
  })
  test("the first one is still running: it asks again for its answer", async () => {
    const it = line((_, turn) => (turn < 3 ? data({ ...problem("running", "Still running."), retry: 0.01 }, { status: 409 }) : data(sample(operation("goals.create").out))))
    expect((await makeClient(it, signIn).ask("goals.create", { project: "p", title: "x" })).got).toBe("data")
    expect(new Set(it.seen.map(seen => seen.init.headers[HEADERS.key])).size).toBe(1)
  })
  test("whoever stops it, stops it", async () => {
    const stop = new AbortController(), it = line(() => { stop.abort(); return broken() })
    await expect(makeClient(it, signIn).call("me.get", {}, { signal: stop.signal })).rejects.toThrow()
    expect(it.seen.length).toBe(1)
    const client = makeClient(it, signIn); client.close()
    await expect(client.call("me.get", {})).rejects.toBeInstanceOf(NoAnswer)
  })
})

describe("following", () => {
  const stream = (...pieces: string[]): ReadableStream<Uint8Array> => new ReadableStream({ start(controller) { for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece)); controller.close() } }), text = (id: string, value: object): string => `id: ${id}\nevent: event\ndata: ${JSON.stringify(value)}\n\n`
  const some = async (items: AsyncIterable<StreamItem>, count: number): Promise<StreamItem[]> => { const found: StreamItem[] = []; for await (const item of items) if (found.push(item) >= count) break; return found }
  test("pieces that end anywhere, all three ends of line, signs of several bytes", async () => {
    const whole = `: beat\r\n\r\nid: ev_1\r\ndata: {"a":\r\ndata: "é"}\r\n\r\nid: ev_2\rdata: {"b":1}\r\revent: gap\ndata: {"mark":"ev_9"}\n\n`, bytes = new TextEncoder().encode(whole)
    for (const size of [1, 2, 3, 7, 1_000]) {
      const body = new ReadableStream<Uint8Array>({ start(controller) { for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size)); controller.close() } })
      expect([size, await some(readEvents(body), 99)]).toEqual([size, [{ still: true }, { id: "ev_1", data: { a: "é" } }, { id: "ev_2", data: { b: 1 } }, { gap: true, mark: "ev_9" }] as never])
    }
  })
  test("after a break it goes on behind the last one", async () => {
    const it = line((_, turn) => new Response(turn === 1 ? stream(text("ev_1", { n: 1 }), "id: ev_2\ndata: {half") : stream(text("ev_2", { n: 2 })), { headers: { "content-type": "text/event-stream" } }))
    const found = await some(makeClient(it, signIn).follow({ project: "p" }), 2)
    expect(found.map(item => "id" in item && item.id)).toEqual(["ev_1", "ev_2"])
    expect([it.seen[0]!.url.searchParams.get("after"), it.seen[1]!.url.searchParams.get("after"), it.seen[1]!.init.headers["last-event-id"]]).toEqual([null, "ev_1", "ev_1"])
  })
  test("refused at the beginning: said at once. Too old a place: a gap, and from now on", async () => {
    await expect(some(makeClient(line(() => data(problem("signed-out", "x"), { status: 401 })), signIn).follow({}), 1)).rejects.toBeInstanceOf(CallError)
    const it = line((_, turn) => (turn === 1 ? data(problem("gone", "Too old."), { status: 410 }) : new Response(stream(text("ev_5", {})))))
    expect(await some(makeClient(it, signIn).follow({ after: "ev_1" }), 2)).toEqual([{ gap: true, mark: "" }, { id: "ev_5", data: {} as never }])
    expect(it.seen[1]!.url.searchParams.get("after")).toBeNull()
  })
  test("a stream that goes quiet counts as broken", async () => {
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(text("ev_1", {}))) } })
    expect((await some(readEvents(body, 30), 9)).length).toBe(1)
  })
})
test("sending a file: the bytes as they are, the fields in the address, one key", async () => {
  const it = line(() => data(sample(operation("files.send").out))), example = operation("files.send").example as never
  await makeClient(it, signIn).send(example, new Blob(["abc"]))
  expect([it.seen[0]!.init.method, it.seen[0]!.init.headers["content-type"], read("files.send", { path: it.seen[0]!.url.pathname + it.seen[0]!.url.search, init: it.seen[0]!.init })]).toEqual(["POST", "application/octet-stream", example])
  expect(fault(operation("files.send").in, example)).toBeNull()
})
