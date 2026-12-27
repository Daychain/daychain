// The door of the keeper: one socket for each factory, in a folder that only the
// user of that factory can enter. So the door says who asks, and a factory reaches
// only its own places. One question for each connection, as a line of JSON.

import { chmodSync, mkdirSync, rmSync } from "node:fs"
import { createServer, connect, type Server, type Socket } from "node:net"
import { dirname } from "node:path"
import type { AskKeeper, SecretName } from "../../contract"
import { Later, says, Stop } from "../words"

/** Answers one question. An iterable is sent line by line as it comes. `bytes` is what follows after the line. */
export type Answering = (ask: AskKeeper, more: { secrets: ReadonlyMap<SecretName, string>; bytes: AsyncIterable<Uint8Array>; signal: AbortSignal }) => Promise<unknown>
export const FACTORY = /^[a-z][a-z0-9-]{0,20}$/
const MOST_LINE = 4 * 1024 * 1024

/** Reads lines first and then raw bytes from one connection. */
function reader(socket: Socket) {
  const source = socket[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  let rest: Buffer = Buffer.alloc(0)
  return {
    async line(): Promise<string | null> {
      const parts: Buffer[] = []
      let size = 0
      for (;;) {
        const end = rest.indexOf(10)
        if (end >= 0) { parts.push(rest.subarray(0, end)); rest = rest.subarray(end + 1); return Buffer.concat(parts).toString("utf8") }
        parts.push(rest)
        if ((size += rest.length) > MOST_LINE) throw new Stop("That is too much for one question.")
        const next = await source.next()
        if (next.done) return size ? Buffer.concat(parts).toString("utf8") : null
        rest = next.value
      }
    },
    /** Pieces with their length in four bytes before them. A length of 0 is the end, so a connection that breaks is never taken for the end. */
    async *pieces(): AsyncIterable<Uint8Array> {
      const more = async () => { const next = await source.next(); if (next.done) throw new Stop("The connection ended before everything had arrived."); rest = rest.length ? Buffer.concat([rest, next.value]) : next.value }
      for (;;) {
        while (rest.length < 4) await more()
        let left = rest.readUInt32BE(0)
        rest = rest.subarray(4)
        if (!left) return
        while (left) { if (!rest.length) await more(); const part = rest.subarray(0, left); rest = rest.subarray(part.length); left -= part.length; yield part }
      }
    },
  }
}

export async function openDoor(path: string, answer: Answering): Promise<{ close(): Promise<void> }> {
  const open = new Set<Socket>()
  const server: Server = createServer(socket => {
    open.add(socket)
    const over = new AbortController()
    socket.on("error", () => {})
    socket.on("close", () => { open.delete(socket); over.abort() })
    void (async () => {
      const send = async (value: unknown) => { if (!socket.write(`${JSON.stringify(value)}\n`)) await new Promise<void>(resolve => { const go = () => { socket.off("drain", go); socket.off("close", go); resolve() }; socket.on("drain", go); socket.on("close", go) }) }
      try {
        const from = reader(socket), line = await from.line()
        if (line === null) return
        const ask = JSON.parse(line) as AskKeeper
        // The values come in a line of their own, so that a question can be written down without them.
        const values = ask.ask === "order" && ask.secrets.length ? (JSON.parse((await from.line()) ?? "{}") as Record<string, string>) : {}
        const secrets = new Map(ask.ask === "order" ? ask.secrets.map(name => { const value = values[name]; if (typeof value !== "string") throw new Stop(`The secret ${name} did not come with the order.`); return [name, value] as const }) : [])
        const value = await answer(ask, { secrets, bytes: from.pieces(), signal: over.signal })
        if (typeof value === "object" && value !== null && Symbol.asyncIterator in value) { for await (const one of value as AsyncIterable<unknown>) { if (socket.destroyed) break; await send({ ok: true, value: one }) } } else await send({ ok: true, value: value ?? null })
      } catch (error) { if (!socket.destroyed) await send({ ok: false, says: error instanceof SyntaxError ? "That was not a question." : says(error), plain: error instanceof Stop, later: error instanceof Later }) } finally { socket.end() }
    })()
  })
  mkdirSync(dirname(path), { recursive: true, mode: 0o750 })
  rmSync(path, { force: true })
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(path, resolve) })
  chmodSync(path, 0o660)
  return { async close() { for (const socket of open) socket.destroy(); await new Promise(resolve => server.close(resolve)); rmSync(path, { force: true }) } }
}

/** The other side. `line` gives a connection to the door: here the socket itself, for another server a pipe over SSH. */
export type Line = () => Socket | Promise<Socket>
export const doorAt = (path: string): Line => () => new Promise((resolve, reject) => { const socket = connect(path); socket.once("connect", () => resolve(socket)); socket.once("error", () => reject(new Later("The keeper does not answer. Its service may be stopped."))) })

/** The keeper may just start anew. What became of the question is not known, so this is never the answer "no". */
const cut = () => new Later("The keeper ended the connection without an answer.")
export async function* askKeeper(line: Line, ask: AskKeeper, o: { secrets?: ReadonlyMap<SecretName, string>; bytes?: AsyncIterable<Uint8Array>; signal?: AbortSignal } = {}): AsyncIterable<unknown> {
  const socket = await line(), stop = () => socket.destroy()
  o.signal?.addEventListener("abort", stop, { once: true })
  let broke: { error: unknown } | null = null
  socket.on("error", () => {})
  try {
    socket.write(`${JSON.stringify(ask)}\n`)
    if (o.secrets?.size) socket.write(`${JSON.stringify(Object.fromEntries(o.secrets))}\n`)
    if (o.bytes) void (async () => {
      const length = (size: number) => { const four = Buffer.alloc(4); four.writeUInt32BE(size); return four }
      for await (const part of o.bytes!) if (part.length) { socket.write(length(part.length)); if (!socket.write(part)) await new Promise<void>(resolve => { const go = () => { socket.off("drain", go); socket.off("close", go); resolve() }; socket.on("drain", go); socket.on("close", go) }) }
      socket.write(length(0))
    })().catch(error => { broke = { error }; stop() })
    const from = reader(socket), ended = () => (broke ? new Stop(`Not all of it could be sent. ${says(broke.error)}`) : cut())
    let any = false
    for (;;) {
      const text = await from.line().catch(error => { if (o.signal?.aborted) return null; throw error instanceof Stop ? error : ended() })
      if (text === null) { if (any || o.signal?.aborted) return; throw ended() }
      any = true
      type Answer = { ok: true; value: unknown } | { ok: false; says: string; plain: boolean; later: boolean }
      // Half a line is no answer either.
      const answer = await (async () => JSON.parse(text) as Answer)().catch(() => { throw cut() })
      if (!answer.ok) throw answer.later ? new Later(answer.says) : answer.plain ? new Stop(answer.says) : new Error(answer.says)
      yield answer.value
    }
  } finally { o.signal?.removeEventListener("abort", stop); socket.destroy() }
}
export async function askOnce<T>(line: Line, ask: AskKeeper, o: { secrets?: ReadonlyMap<SecretName, string>; bytes?: AsyncIterable<Uint8Array> } = {}): Promise<T> {
  for await (const value of askKeeper(line, ask, o)) return value as T
  throw cut()
}
