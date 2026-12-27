// The road over ssh: the system's own ssh starts `daychain bridge` on the server, and every call is one channel through that one pipe. The options are
// those of linux/src/contract.ts, the same that the app uses. The factory opens no port, and nothing listens on this computer.

import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Duplex, Readable } from "node:stream"
import { NoAnswer } from "../../api/src/client"
import { frame, readFrames } from "../../linux/src/bridge/frames"
import { BRIDGE_FRAME as FRAME, BRIDGE_MARK, type BridgeHello, sshCall, sshWords } from "../../linux/src/contract"
import type { Line } from "../../api/contract"
import { type Env, readPrivate, writePrivate } from "./files"
import { type Login, serverOf, spelled } from "./places"
import { Trouble } from "./trouble"

export type SshOptions = {
  env: Env
  /** The file with the keys of the servers that a person said yes to. Only these count. */
  known: string
  timeoutMs: number
  /** Another program than the system's ssh, for tests. */
  program?: string
}
const PASSED_ON = ["HOME", "USER", "LOGNAME", "PATH", "SSH_AUTH_SOCK", "TMPDIR"]
const programOf = (o: SshOptions): string => o.program ?? "/usr/bin/ssh"
const envOf = (o: SshOptions): Record<string, string> => Object.fromEntries(PASSED_ON.flatMap(name => (o.env[name] ? [[name, o.env[name]!]] : [])))
/** What is read before the first line of the bridge. A login can print a greeting, and nobody needs to see it. */
const BEFORE = 64 * 1024, NOT_TAKEN = 4 * 1024 * 1024

/** What ssh printed is only compared with known sentences. It is never shown, because a server can put anything into it. */
export function whyNot(code: number | null, said: string, to: Login): Trouble {
  const has = (...words: string[]): boolean => words.some(word => said.includes(word)), server = serverOf(to), silent = new Trouble(`${server} does not answer.`, "Check that the server is on and that you can reach it from here.", 5)
  if (code !== 255 && code !== null) return new Trouble(`There is no Daychain on ${server}, or this login may not start it.`, "Whoever runs the server can set it up with daychain server:install.", 5)
  const down = has("Could not resolve hostname", "timed out", "Connection refused", "No route to host", "Network is unreachable", "Host is down", "not responding")
  if (has("UNKNOWN port 65535")) return down ? silent : new Trouble(`The server on the way to ${server} did not let this computer through.`, `Connect to ${server} once with ssh, then try again.`, 5)
  if (has("REMOTE HOST IDENTIFICATION HAS CHANGED", "has changed and you have requested strict checking")) return new Trouble(`${server} shows a different key than before. That happens after it was set up anew, and also when somebody is in between.`, "Ask whoever runs the server. If they confirm it, remove this factory with factories:remove and add it again.", 5)
  if (has("Host key verification failed")) return new Trouble(`This computer does not know ${server} yet.`, `Add it with daychain factories:add ${spelled(to)}, and compare its key first.`, 5)
  if (has("Permission denied", "Too many authentication failures")) return new Trouble(`${server} did not accept this computer's key${to.user ? ` for ${to.user}` : ""}.`, "Your key has to work without a question, for example from the key agent of the system. Try it with ssh first.", 5)
  return silent
}

type Channel = { data(bytes: Buffer): void; over(clean: boolean): void }
export type Bridge = { hello: BridgeHello; open(on: Channel): { send(bytes: Uint8Array): void; gone(): void }; close(): void }

/** Starts ssh and the bridge, and reads its first line. `short` null asks which factories there are. */
export async function startBridge(to: Login, short: string | null, o: SshOptions): Promise<Bridge> {
  if (!existsSync(o.known)) writePrivate(o.known, "")
  const child = Bun.spawn([programOf(o), ...sshCall(o.known, to, short)], { env: envOf(o), stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  const channels = new Map<number, Channel>()
  let next = 1, over = false, said = ""
  const heard = (async () => { const decoder = new TextDecoder(); for await (const piece of child.stderr) said = (said + decoder.decode(piece)).slice(-16_384) })().catch(() => {})
  const end = (): void => { if (over) return; over = true; for (const channel of channels.values()) channel.over(false); channels.clear(); child.kill() }

  let greet!: (hello: BridgeHello | null) => void
  const greeting = new Promise<BridgeHello | null>(done => { greet = done })
  void (async () => {
    let before = Buffer.alloc(0), feed: ((piece: Uint8Array) => void) | null = null
    const got = readFrames((kind, id, bytes) => {
      const channel = channels.get(id)
      if (kind === FRAME.data) return channel?.data(Buffer.from(bytes))
      channels.delete(id)
      channel?.over(kind === FRAME.end)
    })
    for await (const piece of child.stdout) {
      if (feed) { feed(piece); continue }
      before = Buffer.concat([before, piece])
      const at = before.indexOf(BRIDGE_MARK), stop = at < 0 ? -1 : before.indexOf("\n", at + BRIDGE_MARK.length)
      if (stop < 0) { if (before.length > BEFORE) break; continue }
      let hello
      try { hello = JSON.parse(before.subarray(at + BRIDGE_MARK.length, stop).toString()) as BridgeHello } catch { break }
      feed = got
      greet(hello)
      feed(before.subarray(stop + 1))
    }
  })().catch(() => {}).finally(() => { greet(null); end() })

  const slow = setTimeout(() => greet(null), o.timeoutMs), hello = await greeting
  clearTimeout(slow)
  if (!hello) {
    end()
    const code = await Promise.race([child.exited, Bun.sleep(1_000).then(() => null)])
    await Promise.race([heard, Bun.sleep(300)])
    throw whyNot(code === 143 ? null : code, said, to)
  }
  if (hello.v !== 1) { end(); throw new Trouble(`${serverOf(to)} has a newer Daychain than this command.`, "Update Daychain on this computer.", 5) }
  const write = (bytes: Uint8Array): void => { if (over) return; child.stdin.write(bytes); void child.stdin.flush() }
  return {
    hello, close: end,
    open(on) {
      const id = next++
      if (over) { queueMicrotask(() => on.over(false)); return { send() {}, gone() {} } }
      channels.set(id, on)
      write(frame(FRAME.open, id))
      return {
        send(bytes) { for (let at = 0; at < bytes.length; at += FRAME.mostBytes) write(frame(FRAME.data, id, bytes.subarray(at, at + FRAME.mostBytes))) },
        gone() { if (channels.delete(id)) write(frame(FRAME.gone, id)) },
      }
    },
  }
}

/** One channel as a stream, so that Bun's own HTTP does the rest. */
function socketOf(bridge: Bridge): Duplex {
  let waiting = 0
  const stream = new Duplex({
    read() { waiting = 0 },
    write(bytes: Buffer, _encoding, done) { channel.send(bytes); done() },
    // The end is not passed on: the service drops whoever has ended before the answer is there.
    final(done) { done() },
    destroy(error, done) { channel.gone(); done(error) },
  })
  const channel = bridge.open({
    data(bytes) {
      // The pipe carries all calls, so one that nobody reads cannot be held up. It is broken off instead.
      if (!stream.push(bytes) && (waiting += bytes.length) > NOT_TAKEN) stream.destroy(new Error("Nobody reads this answer."))
    },
    over(clean) { if (clean) stream.push(null); else stream.destroy(new Error("The line broke.")) },
  })
  return stream
}

export async function sshLine(to: Login, short: string, o: SshOptions): Promise<Line> {
  const where = `${short} on ${serverOf(to)}`
  const bridge = await startBridge(to, short, o), can = "can" in bridge.hello ? bridge.hello.can : "not-running"
  if (can !== "open") {
    bridge.close()
    if (can === "updating") throw new Trouble(`The factory ${where} is being updated.`, "Try again in a few minutes.", 5)
    if (can === "not-allowed") throw new Trouble(`This login may not reach the factory ${where}.`, "The administrator of the server can allow it.", 5)
    throw new Trouble(`${serverOf(to)} answers, but the factory ${short} is not running there.`, "Whoever runs the server can see why with sudo daychain server:status.", 5)
  }
  return {
    where,
    fetch: (path, init) => new Promise<Response>((done, fail) => {
      const headers = { ...(init.headers as Record<string, string>), host: "localhost", connection: "close" }, body = init.body as unknown
      const call = request({ createConnection: () => socketOf(bridge) as never, method: init.method ?? "GET", path, headers: { ...headers, ...(typeof body === "string" ? { "content-length": String(Buffer.byteLength(body)) } : {}) } }, answer => {
        const got = new Headers()
        for (const [name, value] of Object.entries(answer.headers)) for (const one of Array.isArray(value) ? value : [value ?? ""]) got.append(name, one)
        // A redirect is not followed on any road.
        const status = answer.statusCode ?? 502, empty = status === 204 || status === 304
        done(new Response(empty ? null : Readable.toWeb(answer) as unknown as ReadableStream<Uint8Array>, { status: status >= 300 && status < 400 && !empty ? 502 : status, headers: got }))
      })
      const stop = (): void => { call.destroy(); fail(init.signal?.reason ?? new Error("Stopped.")) }
      if (init.signal?.aborted) return stop()
      init.signal?.addEventListener("abort", stop, { once: true })
      call.on("error", () => fail(new NoAnswer(where, "maybe")))
      if (body instanceof Blob || body instanceof ReadableStream) void (async () => { try { for await (const piece of (body instanceof Blob ? body.stream() : body) as AsyncIterable<Uint8Array>) if (!call.write(piece)) await new Promise(ready => call.once("drain", ready)); call.end() } catch { call.destroy() } })()
      else call.end(body as string | undefined)
    }),
    close: () => bridge.close(),
  }
}

// ── The first contact ────────────────────────────────────────────────────────

export type NewServer = { /** The line for the list of known servers. */ line: string; kind: string; fingerprint: string }
/** Fetches the server's key without giving it one of ours, and without believing it. Null: it is known already. */
export async function lookAtServer(to: Login, o: SshOptions): Promise<NewServer | null> {
  const folder = mkdtempSync(join(tmpdir(), "daychain-key-")), copy = join(folder, "known")
  try {
    if (existsSync(o.known)) copyFileSync(o.known, copy)
    const before = existsSync(copy) ? readFileSync(copy, "utf8") : ""
    const first = ["StrictHostKeyChecking=accept-new", "HashKnownHosts=no", "CheckHostIP=no", "PreferredAuthentications=none", "PubkeyAuthentication=no", "LogLevel=INFO"].flatMap(option => ["-o", option])
    const child = Bun.spawn([programOf(o), ...first, ...sshWords(copy), ...(to.user === null ? [] : ["-l", to.user]), ...(to.port === null ? [] : ["-p", String(to.port)]), "--", to.host, "true"], { env: envOf(o), stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: o.timeoutMs })
    const said = await new Response(child.stderr).text(), code = await child.exited
    const line = (existsSync(copy) ? readFileSync(copy, "utf8") : "").slice(before.length).split("\n").find(text => text.split(" ").length >= 3)
    if (line) { const [host, kind, key] = line.split(" ") as [string, string, string]; return { line: `${host} ${kind} ${key}`, kind, fingerprint: `SHA256:${createHash("sha256").update(Buffer.from(key, "base64")).digest("base64").replace(/=+$/, "")}` } }
    // Without a key of ours the login is refused. When there was nothing new to write, that means the server is known.
    if (said.includes("Permission denied") || code === 0) return null
    throw whyNot(code === 143 ? null : code, said, to)
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
/** The person said that the key is right. The name at the end says which server it belongs to, so that it goes when that one goes. */
export function trustServer(to: Login, key: NewServer, known: string): void {
  const before = readPrivate(known) ?? "", line = `${key.line} ${serverOf(to)}`
  if (!before.split("\n").includes(line)) writePrivate(known, `${before}${line}\n`)
}
export function forgetServer(to: Login, known: string): void {
  const before = readPrivate(known)
  if (before !== null) writePrivate(known, before.split("\n").filter(line => line && line.split(" ")[3] !== serverOf(to)).map(line => `${line}\n`).join(""))
}
