// The door. A request comes in without a secret; who asks, for which host and as
// what is checked, the use is written down, and only then is the value put in and
// the request sent. What comes back is searched for the value, in case the other
// side repeats it.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { Duplex } from "node:stream"
import { serveOutgoing, type Network } from "../../engine/src/computer/egress.ts"
import { hideInText, hideSecrets } from "../../engine/src/computer/secrets.ts"
import type { Asking, Door, Put, Refused, Use, UseLine } from "../contract"
import { NoAnswer, RefusedError } from "./fault"
import type { Target, Ways } from "./outside"
import type { NewUse, VaultRecord } from "./record"
import type { Entry } from "./rules"
import { fitsHeader, plainHost } from "./rules"

const MOST_BODY = 32 * 1024 * 1024
/** Of one connection only, or about how the text was packed, which fetch has undone. */
const NOT_ON = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "content-length", "content-encoding", "expect", "host"]
/** Without a body, whatever the other side says. */
const EMPTY = new Set([101, 204, 205, 304])

/** What the vault gives to the door. */
export type DoorParts = {
  record: VaultRecord
  ways: Ways
  allowed(asking: Asking, host: string | null, how: UseLine["how"]): { use: Use; entry: Entry }
  /** The hosts to which this secret may go for whoever asks. */
  hostsFor(asking: Asking): string[]
  /** The value now. `refused` is the one to which the service has just said no: the same comes back when there is no newer one. */
  value(entry: Entry, asking: Asking, refused?: string): Promise<string | null>
  /** Before anything else, so that changes by another program count. */
  ready(): Promise<void>
  tunnel?: Network
}

export const putInto = (headers: Headers, put: Put, value: string): void => {
  if ("basic" in put) headers.set("authorization", `Basic ${Buffer.from(`${put.basic}:${value}`).toString("base64")}`)
  else headers.set(put.header, put.before + value)
}

/** The answer without the value, should the other side repeat it. A stream stays a stream. */
export function cleanAnswer(answer: Response, value: string | null): Response {
  const values = value ? [value] : [], hide = hideInText(values), headers = new Headers()
  for (const [name, text] of answer.headers) if (!NOT_ON.includes(name)) headers.append(name, hide(text))
  const about = { status: answer.status, statusText: hide(answer.statusText), headers }
  if (!answer.body || EMPTY.has(answer.status)) return new Response(null, about)
  const hidden = hideSecrets(values)
  return new Response(answer.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) { const clean = hidden.push(Buffer.from(chunk)); if (clean.length) out.enqueue(clean) },
    flush(out) { const rest = hidden.end(); if (rest.length) out.enqueue(rest) },
  })), about)
}

async function bodyOf(from: ReadableStream<Uint8Array> | null): Promise<Uint8Array | null> {
  if (!from) return null
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of from) { parts.push(part); if ((size += part.length) > MOST_BODY) throw new NoAnswer("The request is larger than 32 MB, so it was not sent.") }
  return size ? Buffer.concat(parts) : null
}

export function createDoor({ record, ways, allowed, hostsFor, value, ready, tunnel }: DoorParts): Door {
  const useOf = (asking: Asking, owner: UseLine["owner"], host: string | null, how: UseLine["how"]): NewUse => ({
    secret: asking.secret, owner, factory: asking.factory, by: asking.by, role: asking.role, task: asking.task, attempt: asking.attempt, person: asking.person, host: host && host.slice(0, 253), how,
  })
  const no = (secret: string) => (why: Refused["why"], says: string): never => { throw new RefusedError(why, secret, says) }

  /** Writes down what was refused, and passes the refusal on. */
  async function watched<T>(asking: Asking, host: () => string | null, how: UseLine["how"], work: (owns: (entry: Entry) => void) => Promise<T>): Promise<T> {
    let owner: UseLine["owner"] = { kind: "factory", factory: asking.factory }
    try { return await work(entry => { owner = entry.owner }) } catch (error) {
      if (error instanceof RefusedError && error.why !== "not_recorded") record.refused(useOf(asking, owner, host(), how), error.why)
      throw error
    }
  }
  const begin = (asking: Asking, entry: Entry, host: string | null, how: UseLine["how"]): number => {
    try { return record.begin(useOf(asking, entry.owner, host, how)) } catch { throw new RefusedError("not_recorded", asking.secret, `The use of ${asking.secret} could not be written down, so nothing was sent. The disk may be full.`) }
  }

  async function sendTo(asking: Asking, address: string, request: { method: string; headers: Headers; body: ReadableStream<Uint8Array> | null; signal: AbortSignal | null }): Promise<Response> {
    let target: Target | null = null
    return watched(asking, () => target?.host ?? hostIn(address), "door", async owns => {
      const refuse = no(asking.secret)
      await ready()
      const host = hostIn(address)
      if (host === null) return refuse("wrong_host", "This is not the address of a service.")
      const { use, entry } = allowed(asking, host, "door")
      owns(entry)
      target = ways.targetOf(address, refuse)
      const connection = await ways.find(target, refuse), body = await bodyOf(request.body)
      let secret = await value(entry, asking)
      for (let again = false; ; again = true) {
        if (!secret || !fitsHeader(secret)) return refuse("missing", `The value of ${asking.secret} cannot stand in a request: it has a line break or another unusual character in it. Put it in again.`)
        const headers = new Headers(request.headers)
        for (const name of NOT_ON) headers.delete(name)
        putInto(headers, use.put!, secret)
        const line = begin(asking, entry, host, "door")
        let answer: Response
        try { answer = await ways.send(connection, { method: request.method, headers, body, signal: request.signal }) } catch (error) {
          record.end(line, "no_answer")
          throw error
        }
        record.end(line, answer.status)
        // The service has not done anything when it says 401, so asking once more is safe.
        const newer: string | null = answer.status === 401 && !again ? await value(entry, asking, secret).catch(() => null) : null
        if (!newer || newer === secret) return cleanAnswer(answer, secret)
        await answer.body?.cancel()
        secret = newer
      }
    })
  }

  /** One request of a program in a sealed container. */
  async function answerTo(question: IncomingMessage, reply: ServerResponse, asking: Asking, hosts: ReadonlySet<string>): Promise<void> {
    const say = (status: number, text: string): void => { reply.writeHead(status, { "content-type": "text/plain; charset=utf-8", connection: "close" }).end(`${text}\n`) }
    const gone = new AbortController()
    reply.on("close", () => gone.abort(new Error("The program went away.")))
    try {
      const whole = /^http:\/\//i.test(question.url ?? "") ? question.url! : `http://${question.headers.host ?? ""}${question.url}`
      if (!URL.canParse(whole)) return say(400, "This request does not say where it wants to go.")
      const url = new URL(whole), withSecret = hostsFor(asking)
      let host = plainHost(url.hostname), port = url.port ? Number(url.port) : null
      // The program was told to call the door itself. That can only mean the one host its key is for.
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) && !withSecret.includes(host) && withSecret.length === 1) { host = withSecret[0]!; port = null }
      const opened = ways.inside(host, port), base = opened ? `${opened.encrypted ? "https" : "http"}://${host}:${opened.port}` : `https://${host}${port === null || port === 80 ? "" : `:${port}`}`
      const headers = new Headers()
      for (const [name, value] of Object.entries(question.headers)) for (const text of Array.isArray(value) ? value : [value ?? ""]) if (!NOT_ON.includes(name)) headers.append(name, text)
      const request = { method: question.method ?? "GET", headers, body: ["GET", "HEAD"].includes(question.method ?? "") ? null : (question as unknown as ReadableStream<Uint8Array>), signal: gone.signal }
      const address = `${base}${url.pathname}${url.search}`
      let answer: Response
      if (withSecret.includes(host) || !hosts.has(host)) answer = await sendTo(asking, address, request)
      else {
        const refuse = no(asking.secret), connection = await ways.find(ways.targetOf(address, refuse), refuse)
        answer = cleanAnswer(await ways.send(connection, { ...request, body: await bodyOf(request.body) }), null)
      }
      reply.writeHead(answer.status, [...answer.headers].reduce<Record<string, string | string[]>>((all, [name, text]) => ({ ...all, [name]: name === "set-cookie" ? answer.headers.getSetCookie() : text }), {}))
      if (answer.body) for await (const part of answer.body) if (!reply.write(part)) await new Promise<void>(go => { reply.once("drain", go); reply.once("close", go) })
      reply.end()
    } catch (error) {
      if (reply.headersSent) reply.destroy()
      else if (error instanceof RefusedError) say(403, error.says)
      else say(502, error instanceof NoAnswer ? error.message : "The request could not be sent.")
    }
  }

  return {
    async send(asking, request) {
      return sendTo(asking, request.url, { method: request.method, headers: request.headers, body: request.body, signal: request.signal })
    },

    async serve(client, asking, hosts) {
      client.on("error", () => {})
      const first = await startOf(client)
      if (first === null) return void client.destroy()
      // An encrypted connection goes through unread, so no value can be put in. It only leads to hosts that are open without one.
      if (first === "CONNECT ") return tunnel ? serveOutgoing(client, hosts, tunnel) : serveOutgoing(client, hosts)
      const server = createServer((question, reply) => void answerTo(question, reply, asking, hosts))
      const over = new Promise<void>(done => client.once("close", done))
      server.on("clientError", () => client.destroy())
      server.emit("connection", client)
      await over
      server.close()
    },

    async hand(asking) {
      return watched(asking, () => null, "handed", async owns => {
        await ready()
        const { use, entry } = allowed(asking, null, "handed")
        owns(entry)
        const found = await value(entry, asking)
        if (!found) return no(asking.secret)("missing", `${asking.secret} has no value.`)
        record.end(begin(asking, entry, use.hosts.length === 1 ? use.hosts[0]! : null, "handed"), "handed")
        return found
      })
    },
  }
}

const hostIn = (address: string): string | null => (URL.canParse(address) ? plainHost(new URL(address).hostname) : null)

/** The first eight characters, which are put back. Null when the connection ends before them, or takes too long. */
function startOf(client: Duplex): Promise<string | null> {
  return new Promise(done => {
    let bytes: Buffer = Buffer.alloc(0)
    const settle = (said: string | null): void => {
      clearTimeout(timer)
      client.off("readable", read).off("end", ended).off("close", ended)
      if (said !== null) client.unshift(bytes)
      done(said)
    }
    const ended = (): void => settle(null)
    const read = (): void => {
      for (let chunk = client.read() as Buffer | null; chunk !== null; chunk = client.read() as Buffer | null) {
        bytes = Buffer.concat([bytes, chunk])
        if (bytes.length >= 8) return settle(bytes.subarray(0, 8).toString("latin1"))
      }
    }
    const timer = setTimeout(ended, 30_000)
    client.on("readable", read).on("end", ended).on("close", ended)
    read()
  })
}
