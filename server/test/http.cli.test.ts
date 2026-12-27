// The command line, run as real processes against a temporary state directory.

import { afterAll, expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { connect, createServer } from "node:net"
import { join } from "node:path"
import { claimPairing, createToken } from "../src/auth"
import { openStore } from "../src/store"
import { removeTempDirs, tempDir } from "./helpers"

const MAIN = join(import.meta.dir, "../src/main.ts")
const LAUNCHER = join(import.meta.dir, "../../tools/daychaind")
const running: ReturnType<typeof Bun.spawn>[] = []

afterAll(() => {
  for (const child of running) child.kill()
  removeTempDirs()
})

/** A state directory whose config turns chat off, so no test starts a model, and shows the example, so that there is something to read. */
function home(config: Record<string, unknown> = {}): string {
  const dir = tempDir()
  writeFileSync(join(dir, "config.json"), JSON.stringify({ orchestrator: { provider: "none" }, demo: true, ...config }))
  return dir
}

const env = (dir: string) => ({ ...process.env, DAYCHAIN_HOME: dir })

/** Runs one command to its end. */
async function run(dir: string, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
  const child = Bun.spawn([process.execPath, MAIN, ...args], { env: env(dir), stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { code, out, err }
}

/** A port nothing listens on right now. */
function freePort(): Promise<number> {
  return new Promise(done => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => done(port))
    })
  })
}

/** Starts `serve` and waits until it says where it runs. */
async function serve(dir: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, MAIN, "serve", ...args], { env: env(dir), stdout: "pipe", stderr: "pipe" })
  running.push(child)
  const reader = child.stdout.getReader()
  const decoder = new TextDecoder()
  let out = ""
  while (!/^State: .*\n.*owner token.*\n/m.test(out)) {
    const chunk = await Promise.race([reader.read(), Bun.sleep(8000).then(() => null)])
    if (!chunk || chunk.done) throw new Error(`serve did not start. It printed: ${out}${await new Response(child.stderr).text()}`)
    out += decoder.decode(chunk.value, { stream: true })
  }
  reader.releaseLock()
  const url = /is running at (http:\/\/\S+)/.exec(out)![1]!
  const stop = async () => {
    child.kill("SIGTERM")
    return child.exited
  }
  return { child, out, url, stop }
}

const get = (url: string, token?: string) => fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} })

test("without a command, the usage is shown", async () => {
  const dir = home()
  const usage = await run(dir)
  expect(usage.code).toBe(0)
  for (const word of ["serve", "token new", "token list", "token revoke", "pair", "status"]) expect(usage.out).toContain(word)

  const unknown = await run(dir, "restart")
  expect(unknown.code).toBe(1)
  expect(unknown.err).toContain('There is no command "restart".')
  expect((await run(dir, "serve", "--prot", "1")).err).toBe("There is no option --prot here.\n")
  expect((await run(dir, "serve", "--port", "0")).err).toBe("--port must be a whole number from 1 to 65535.\n")
  expect((await run(dir, "serve", "--port")).err).toBe("--port needs a value.\n")
})

test("token new, list and revoke", async () => {
  const dir = home()
  const made = await run(dir, "token", "new", "--label", "Ada's phone", "--role", "viewer")
  expect(made.code).toBe(0)
  const token = /^[A-Za-z0-9_-]{43}$/m.exec(made.out)![0]
  const id = /Token (tok_[0-9a-f]{12}) for "Ada's phone" with the viewer role\. It is shown only this once:/.exec(made.out)![1]!

  // The default role is member.
  const plain = await run(dir, "token", "new", "--label", "Tablet")
  expect(plain.out).toContain('for "Tablet" with the member role')

  const list = await run(dir, "token", "list")
  expect(list.code).toBe(0)
  const lines = list.out.trimEnd().split("\n")
  expect(lines[0]).toMatch(/^ID\s+ROLE\s+USER\s+LABEL\s+CREATED \(UTC\)\s+LAST USED \(UTC\)\s+STATE$/)
  expect(lines.length).toBe(3)
  expect(lines[1]).toMatch(new RegExp(`^${id}\\s+viewer\\s+\\S+\\s+Ada's phone\\s+\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d\\s+never\\s+active$`))
  expect(list.out).not.toContain(token)

  const revoked = await run(dir, "token", "revoke", id)
  expect(revoked.code).toBe(0)
  expect(revoked.out).toBe(`Token ${id} ("Ada's phone") no longer works.\n`)
  expect((await run(dir, "token", "list")).out).toMatch(new RegExp(`^${id}.*revoked$`, "m"))
  const again = await run(dir, "token", "revoke", id)
  expect(again.code).toBe(1)
  expect(again.err).toContain(`There is no active token with the id "${id}".`)

  for (const args of [["token", "new"], ["token", "new", "--label", "x", "--role", "admin"], ["token", "new", "--label", "x".repeat(61)], ["token", "revoke"], ["token", "show"], ["token"]]) {
    const r = await run(dir, ...args)
    expect([args.join(" "), r.code]).toEqual([args.join(" "), 1])
    expect(r.err.length).toBeGreaterThan(10)
  }

  // Each change is in the log as made on the command line, and the token is not.
  const store = openStore(join(dir, "control.db"))
  const log = store.auditLog({ limit: 10 })
  expect(log.map(e => [e.via, e.action, e.target])).toEqual([["cli", "token.revoke", id], ["cli", "token.create", log[1]!.target], ["cli", "token.create", id]])
  expect(JSON.stringify(log)).not.toContain(token)
  expect(store.tokens().length).toBe(2)
  store.close()
})

test("pair prints a code that works once", async () => {
  const dir = home()
  const paired = await run(dir, "pair")
  expect(paired.code).toBe(0)
  const code = /^Pairing code: ([ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8})$/m.exec(paired.out)![1]!
  expect(paired.out).toContain("within five minutes")

  const store = openStore(join(dir, "control.db"))
  const claim = claimPairing(store, code, "Phone", "", Date.now())
  expect(claim.ok).toBe(true)
  expect(claimPairing(store, code, "Phone", "", Date.now()).ok).toBe(false)
  const log = store.auditLog({ limit: 10 })
  expect(log.map(e => [e.via, e.action])).toEqual([["cli", "pair.start"]])
  expect(JSON.stringify(log)).not.toContain(code)
  store.close()
  expect((await run(dir, "pair", "now")).code).toBe(1)
})

test("serve starts the service, writes the owner token, and stops cleanly", async () => {
  // The config names one port and --port another: the flag wins, and status still finds the service.
  const configured = await freePort()
  const dir = home({ port: configured })
  const port = await freePort()
  const service = await serve(dir, "--port", String(port))
  expect(service.url).toBe(`http://127.0.0.1:${port}`)
  expect(service.out).toContain("Daychain 0.1.0 is running at")
  expect(service.out).toContain("Projects: Example")
  expect(service.out).toContain(`A new owner token for this computer was written to ${join(dir, "desktop.token")}`)
  expect(service.out).not.toContain("Warning")

  expect(statSync(dir).mode & 0o777).toBe(0o700)
  expect(statSync(join(dir, "desktop.token")).mode & 0o777).toBe(0o600)
  const token = readFileSync(join(dir, "desktop.token"), "utf8").trim()
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(service.out).not.toContain(token)

  expect(await (await get(`${service.url}/api/health`)).json()).toEqual({ ok: true, version: "0.1.0", protocol: 1 })
  // The service proves itself with a key that only the state folder holds, written new on this start.
  expect(statSync(join(dir, "service.key")).mode & 0o777).toBe(0o600)
  const key = readFileSync(join(dir, "service.key"), "utf8").trim()
  const proven = (await (await get(`${service.url}/api/health?nonce=0123456789abcdefghij`)).json()) as { proof: string }
  expect(proven.proof).toBe(createHmac("sha256", key).update("0123456789abcdefghij").digest("hex"))
  const me = (await (await get(`${service.url}/api/me`, token)).json()) as any
  expect(me).toMatchObject({ user: { role: "owner" }, token: { label: "Desktop app" }, protocol: 1, version: "0.1.0" })
  expect(me.user.name.length).toBeGreaterThan(0)

  // The sync loop fills the store from the demo engine.
  let tasks: unknown[] = []
  for (let i = 0; i < 100 && tasks.length < 40; i++) {
    await Bun.sleep(50)
    const res = await get(`${service.url}/api/workstreams/demo/tasks`, token)
    tasks = res.ok ? ((await res.json()) as unknown[]) : []
  }
  expect(tasks.length).toBe(40)

  // The Orchestrator is loaded and answers, also with chat turned off in this config.
  const chat = await get(`${service.url}/api/chat/sessions?workstream=demo`, token)
  expect(chat.status).toBe(200)
  expect(await chat.json()).toEqual([])
  expect(service.out).not.toContain("Chat could not be started")

  const status = await run(dir, "status")
  expect(status.code).toBe(0)
  expect(status.out).toContain(`Daychain 0.1.0 is running at http://127.0.0.1:${port} (protocol 1).`)
  expect(status.out).toMatch(/^Example \(fixture\): running\. .+\n {2}\d+ waiting on you, \d+ in review, \d+ in progress, \d+ to do, \d+ done, \d+ canceled\.$/m)

  // A token and a pairing code made on the command line work on the running service.
  const made = await run(dir, "token", "new", "--label", "Laptop", "--role", "viewer")
  const viewer = /^[A-Za-z0-9_-]{43}$/m.exec(made.out)![0]
  expect(((await (await get(`${service.url}/api/me`, viewer)).json()) as any).user.role).toBe("viewer")
  const code = /Pairing code: (\S+)/.exec((await run(dir, "pair")).out)![1]!
  const claimed = await fetch(`${service.url}/api/pair/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, label: "Phone" }) })
  expect(claimed.status).toBe(200)
  expect(((await claimed.json()) as any).info).toMatchObject({ role: "member", label: "Phone" })

  // A second service on the same port is refused, with what holds it.
  const second = await run(dir, "serve", "--port", String(port))
  expect(second.code).toBe(1)
  expect(second.err).toBe(`Port ${port} is already in use by another Daychain service (version 0.1.0). Stop that first, or start this service on another port with --port.\n`)
  expect((await get(`${service.url}/api/me`, token)).status).toBe(200)

  expect(await service.stop()).toBe(0)
  const down = await run(dir, "status")
  expect(down.code).toBe(1)
  expect(down.out).toBe(`The service is not running at http://127.0.0.1:${configured}.\n`)

  // The next start keeps the token that is there, and proves itself with a new key.
  const again = await serve(dir, "--port", String(port))
  expect(again.out).toContain(`The owner token for this computer is in ${join(dir, "desktop.token")}`)
  expect(readFileSync(join(dir, "desktop.token"), "utf8").trim()).toBe(token)
  expect((await get(`${again.url}/api/me`, token)).status).toBe(200)
  expect(readFileSync(join(dir, "service.key"), "utf8").trim()).not.toBe(key)
  expect(await again.stop()).toBe(0)
}, 30_000)

test("a desktop token that was deleted stops working when the next one is written", async () => {
  const dir = home()
  const port = await freePort()
  const first = await serve(dir, "--port", String(port))
  const leaked = readFileSync(join(dir, "desktop.token"), "utf8").trim()
  expect((await get(`${first.url}/api/me`, leaked)).status).toBe(200)
  expect(await first.stop()).toBe(0)

  // The person thinks the file leaked and deletes it.
  rmSync(join(dir, "desktop.token"))
  const second = await serve(dir, "--port", String(port))
  expect(second.out).toContain(`A new owner token for this computer was written to ${join(dir, "desktop.token")}. The one before it no longer works.`)
  const fresh = readFileSync(join(dir, "desktop.token"), "utf8").trim()
  expect(fresh).not.toBe(leaked)
  expect((await get(`${second.url}/api/me`, fresh)).status).toBe(200)
  expect((await get(`${second.url}/api/me`, leaked)).status).toBe(401)
  expect(await second.stop()).toBe(0)

  const store = openStore(join(dir, "control.db"))
  const desktop = store.tokens().filter(t => t.label === "Desktop app")
  expect(desktop.map(t => t.revoked).sort()).toEqual([false, true])
  const log = store.auditLog({ limit: 10 })
  const old = desktop.find(t => t.revoked)!
  expect(log.filter(e => e.action === "token.revoke").map(e => [e.actor, e.via, e.target])).toEqual([["system", "system", old.id]])
  expect(JSON.stringify(log)).not.toContain(leaked)
  // A token someone made by hand under the same label is not touched: only the one the service wrote is replaced.
  expect(store.get("token:desktop")).toBe(desktop.find(t => !t.revoked)!.id)
  store.close()
}, 30_000)

/** A program that holds a port and answers like a healthy service, and notes every request it gets. */
function impostor(port: number) {
  const seen: { path: string; authorization: string | null }[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch(req) {
      const url = new URL(req.url)
      seen.push({ path: url.pathname, authorization: req.headers.get("authorization") })
      // It can copy everything that is public. It cannot read the key in the state folder.
      if (url.pathname === "/api/health") return Response.json({ ok: true, version: "0.1.0", protocol: 1, proof: "0".repeat(64) })
      return Response.json([])
    },
  })
  return { seen, stop: () => server.stop(true) }
}

test("status does not send the owner token to another program on the port", async () => {
  const port = await freePort()
  const dir = home({ port })
  const service = await serve(dir)
  const token = readFileSync(join(dir, "desktop.token"), "utf8").trim()
  // The service dies without tidying up: its address and its key stay behind.
  service.child.kill("SIGKILL")
  await service.child.exited

  const other = impostor(port)
  const status = await run(dir, "status")
  other.stop()
  expect(status.code).toBe(1)
  expect(status.out).toBe(`Something answers at http://127.0.0.1:${port}, but it is not the Daychain service of ${dir}. Nothing was sent to it.\n`)
  expect(other.seen.length).toBe(1)
  expect(other.seen[0]!.path).toBe("/api/health")
  expect(other.seen.every(r => r.authorization === null)).toBe(true)
  expect(JSON.stringify(other.seen)).not.toContain(token)
}, 30_000)

test("status forgets the address of a service that was killed", async () => {
  const configured = await freePort()
  const dir = home({ port: configured })
  const port = await freePort()
  const service = await serve(dir, "--port", String(port))
  service.child.kill("SIGKILL")
  await service.child.exited

  // Another program takes the port the dead service had. status no longer looks there at all.
  const other = impostor(port)
  const status = await run(dir, "status")
  other.stop()
  expect(status.code).toBe(1)
  expect(status.out).toBe(`The service is not running at http://127.0.0.1:${configured}.\n`)
  expect(other.seen).toEqual([])
  const store = openStore(join(dir, "control.db"))
  expect(store.get("service:url")).toBeNull()
  store.close()
}, 30_000)

test("names are printed so that they cannot steer the terminal or forge a row", async () => {
  const dir = home()
  // The command line refuses such a label.
  const refused = await run(dir, "token", "new", "--label", "Phone\u001B[2J")
  expect(refused.code).toBe(1)
  expect(refused.err).toContain("--label is needed")

  // One that is already stored, from an older version or a paired device, is printed harmless.
  const store = openStore(join(dir, "control.db"))
  const forged = "Phone\u001B[2J\ntok_000000000000  owner  root  Desktop app"
  const made = createToken(store, { label: forged, role: "viewer", user: "ad\u202Ea" }, Date.now())
  store.close()
  const list = await run(dir, "token", "list")
  expect(list.code).toBe(0)
  const lines = list.out.trimEnd().split("\n")
  expect(lines.length).toBe(2)
  expect(lines[1]).toMatch(new RegExp(`^${made.info.id}\\s+viewer\\s+ad\\?a\\s+Phone\\?\\[2J\\?tok_000000000000  owner  root  Desktop app\\s`))
  expect(list.out).not.toMatch(/[\u001B\u202E]/)
  const revoked = await run(dir, "token", "revoke", made.info.id)
  expect(revoked.out).not.toMatch(/[\u001B]/)
  expect(revoked.out.trimEnd().split("\n").length).toBe(1)
})

test("a port held by another program is named", async () => {
  const dir = home()
  const holder = createServer()
  const port = await new Promise<number>(done => holder.listen(0, "127.0.0.1", () => done((holder.address() as { port: number }).port)))
  const refused = await run(dir, "serve", "--port", String(port))
  holder.close()
  expect(refused.code).toBe(1)
  expect(refused.err).toMatch(new RegExp(`^Port ${port} is already in use by .+\\. Stop that first, or start this service on another port with --port\\.\\n$`))
  if (Bun.which("lsof")) expect(refused.err).toContain(`(process ${process.pid})`)

  // An address that is not this computer's (this one is set aside for examples) is refused before anything is tried.
  const elsewhere = await run(dir, "serve", "--port", String(port), "--bind", "203.0.113.7")
  expect(elsewhere.code).toBe(1)
  expect(elsewhere.err).toBe("203.0.113.7 is not an address of this computer, so the service cannot listen on it.\n")
}, 15_000)

test("config.json can name more hosts and the app's directory, and the launcher starts the same service", async () => {
  const app = join(tempDir(), "dist")
  mkdirSync(app)
  writeFileSync(join(app, "index.html"), "<!doctype html><title>Built</title>")
  const port = await freePort()
  const dir = home({ port, hosts: ["Desk.Example.net"], app })

  const child = Bun.spawn([LAUNCHER, "serve"], { env: env(dir), stdout: "pipe", stderr: "pipe" })
  running.push(child)
  let up = false
  for (let i = 0; i < 100 && !up; i++) {
    await Bun.sleep(50)
    up = await get(`http://127.0.0.1:${port}/api/health`).then(r => r.ok, () => false)
  }
  expect(up).toBe(true)

  expect(await (await get(`http://127.0.0.1:${port}/`)).text()).toBe("<!doctype html><title>Built</title>")
  const ask = (host: string) =>
    new Promise<number>(done => {
      const socket = connect(port, "127.0.0.1")
      let data = ""
      socket.on("data", chunk => (data += chunk))
      socket.on("close", () => done(Number(data.slice(9, 12))))
      socket.write(`GET /api/health HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
    })
  expect(await ask("desk.example.net")).toBe(200)
  expect(await ask("other.example.net")).toBe(403)

  // status finds the service through the config's port.
  expect((await run(dir, "status")).out).toContain(`is running at http://127.0.0.1:${port}`)
  child.kill("SIGINT")
  expect(await child.exited).toBe(0)

  // --app wins over the config.
  const other = join(tempDir(), "other")
  mkdirSync(other)
  writeFileSync(join(other, "index.html"), "<!doctype html><title>Other</title>")
  const service = await serve(dir, "--app", other)
  expect(await (await get(`${service.url}/tasks`)).text()).toBe("<!doctype html><title>Other</title>")
  expect(await service.stop()).toBe(0)
}, 30_000)

test("mistakes in the config are refused before anything listens", async () => {
  const port = await freePort()
  const open = home({ port, bind: "0.0.0.0" })
  const refused = await run(open, "serve")
  // 78 tells whoever starts the service that starting it again changes nothing.
  expect(refused.code).toBe(78)
  expect(refused.err).toBe("config.json asks to listen on 0.0.0.0, which other machines can reach. To allow that, start with --bind 0.0.0.0.\n")
  expect(await get(`http://127.0.0.1:${port}/api/health`).then(() => "up", () => "down")).toBe("down")

  for (const [config, part] of [
    [{ hosts: "desk.example.net" }, '"hosts" must be a list of names.'],
    [{ hosts: ["desk.example.net:8443"] }, '"hosts" entry 1 must be a name or address without a port'],
    [{ hosts: ["http://desk.example.net"] }, '"hosts" entry 1 must be a name or address without a port'],
    [{ app: "dist" }, '"app" must be an absolute path'],
    [{ ports: 1 }, 'unknown setting "ports"'],
  ] as const) {
    const r = await run(home(config), "serve", "--port", String(port))
    expect([part, r.code]).toEqual([part, 78])
    expect(r.err).toContain(part)
    expect(r.err).not.toContain("    at ")
  }
})

test("a service that nobody can reach ends and says so, instead of running for nobody", async () => {
  // The path of a socket has a limit, and here a folder stands where it should be.
  const dir = home({ port: null }), door = join(dir, "taken")
  mkdirSync(join(door, "inside"), { recursive: true })
  writeFileSync(join(dir, "config.json"), JSON.stringify({ orchestrator: { provider: "none" }, port: null, door }))
  const { code, err } = await run(dir, "serve")
  expect([code, err.trimEnd().split("\n").at(-1)]).toEqual([1, "Nobody can reach this service: it has no port, and its door could not be opened. The lines above say why."])
}, 20_000)

test("the record of conversations and questions can be read by its owner alone", async () => {
  const dir = home(), path = join(dir, "control.db")
  await run(dir, "status")
  expect(statSync(path).mode & 0o777).toBe(0o600)
})
