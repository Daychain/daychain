// daychaind on the command line: serve, token, pair, status. Two more words are only for the service itself, which starts itself again as the engine
// of one project and as the tools of a chat. The service with everything in it is loaded by "serve" alone, so that the other words answer at once.

import { readFileSync, rmSync } from "node:fs"
import { connect } from "node:net"
import { networkInterfaces, userInfo } from "node:os"
import { join, resolve } from "node:path"
import { DESKTOP_TOKEN_KEY, record } from "./audit"
import { createToken, ROLES, startPairing } from "./auth"
import { ConfigError, loadConfig, stateHome } from "./config"
import { openBook } from "./people/book"
import type { Workstream } from "./protocol"
import { askProof } from "./proof"
import type { Service } from "./service"
import { lastResort } from "./steady"
import { openStore, type Store } from "./store"
import { nameHasUnseen, printable } from "./text"
import { LEAVES, watched } from "./update/line"
import { carried, itself, ofNewer } from "./update/program"
// Imported, not read from disk, so the version is also there in a compiled program.
import pkg from "../package.json"

const USAGE = `Usage: daychaind <command>

  serve [--port N] [--bind ADDR] [--app DIR]   Start the service.
  token new --label L [--role R]               Make an access token. It is shown once. Roles: viewer, member (default), owner.
  token list                                   List the tokens.
  token revoke ID                              Take a token's access away.
  pair                                         Show a code that signs in a phone or another browser.
  status                                       Ask the running service how it is doing.

State lives in DAYCHAIN_HOME (default ~/.local/state/daychain/control).`

/** Where the running service says it can be reached and which process it is, kept in the store for `status`. */
const URL_KEY = "service:url"
const PID_KEY = "service:pid"
const OWNER_KEY = "owner"

/** A mistake in how the command was called. Shown without a stack. */
class UsageError extends Error {}

const VERSION: string = pkg.version
const SETTINGS_WRONG = 78

const isLoopback = (bind: string) => bind === "localhost" || bind === "::1" || /^127\.\d+\.\d+\.\d+$/.test(bind)
/** Splits arguments into "--name value" pairs and the rest. A flag that is not in `known` is a mistake. */
function parseArgs(args: string[], known: string[]): { flags: Record<string, string>; rest: string[] } {
  const flags: Record<string, string> = {}
  const rest: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (!arg.startsWith("--")) {
      rest.push(arg)
      continue
    }
    const name = arg.slice(2)
    const value = args[++i]
    if (!known.includes(name)) throw new UsageError(`There is no option ${arg} here.`)
    if (value === undefined) throw new UsageError(`${arg} needs a value.`)
    flags[name] = value
  }
  return { flags, rest }
}

/** The name of the person this installation belongs to: the account that first started it. */
function ownerName(store: Store): string {
  const known = store.get(OWNER_KEY)
  if (known) return known
  const name = userInfo().username || "owner"
  store.set(OWNER_KEY, name)
  return name
}

/** The address to reach a service on this machine that listens on `bind`. The same as in service.ts, which only "serve" loads. */
const reach = (bind: string) => (bind === "0.0.0.0" ? "127.0.0.1" : bind === "::" ? "[::1]" : bind.includes(":") ? `[${bind}]` : bind)

/** True when something accepts connections there. */
function answers(host: string, port: number): Promise<boolean> {
  return new Promise(done => {
    const socket = connect({ host: host.replace(/^\[|\]$/g, ""), port, timeout: 1000 })
    const finish = (yes: boolean) => {
      socket.destroy()
      done(yes)
    }
    socket.on("connect", () => finish(true))
    socket.on("timeout", () => finish(false))
    socket.on("error", () => finish(false))
  })
}

/** Says in a few words what listens on a port that this service wanted. Null when nothing does. */
async function holderOf(bind: string, port: number): Promise<string | null> {
  if (!(await answers(reach(bind), port))) return null
  try {
    const health = (await (await fetch(`http://${reach(bind)}:${port}/api/health`, { signal: AbortSignal.timeout(2000) })).json()) as { ok?: unknown; version?: unknown }
    if (health.ok === true) return typeof health.version === "string" && /^[\w.+-]{1,32}$/.test(health.version) ? `another Daychain service (version ${health.version})` : "another Daychain service"
  } catch {}
  try {
    const out = Bun.spawnSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"]).stdout.toString()
    const pid = /^p(\d+)$/m.exec(out)?.[1]
    const command = /^c(.+)$/m.exec(out)?.[1]?.replace(/[^\x20-\x7e]/g, "")
    if (pid && command) return `${command} (process ${pid})`
  } catch {}
  return "another program"
}

async function serve(args: string[]) {
  const { flags, rest } = parseArgs(args, ["port", "bind", "app"])
  if (rest.length) throw new UsageError(`serve takes no "${rest[0]}".`)
  // Who exchanges the program or the data has put everything right itself. Everybody else comes through the gate first.
  const watch = watched()
  if (!watch) try { await (await import("./update/gate")).gate(stateHome(), VERSION, ["serve", ...args], line => console.log(`update: ${line}`)) } catch (error) { throw new UsageError((error as Error).message) }
  const config = loadConfig()
  const port = flags.port === undefined ? config.port : Number(flags.port)
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new UsageError("--port must be a whole number from 1 to 65535.")
  const bind = flags.bind ?? config.bind
  if (!/^[0-9A-Za-z.:-]+$/.test(bind)) throw new UsageError("--bind must be an address such as 127.0.0.1.")
  if (port !== null && !isLoopback(bind) && flags.bind === undefined)
    throw new ConfigError(`config.json asks to listen on ${bind}, which other machines can reach. To allow that, start with --bind ${bind}.`)
  const everywhere = bind === "0.0.0.0" || bind === "::"
  if (port !== null && !isLoopback(bind) && !everywhere && !Object.values(networkInterfaces()).some(list => list?.some(i => i.address === bind)))
    throw new UsageError(`${bind} is not an address of this computer, so the service cannot listen on it.`)
  // One program has its pages inside. They are laid out for as long as it runs. From the sources they are where they were built.
  const pages = flags.app === undefined && carried.pages ? await carried.pages() : null, appDir = resolve(flags.app ?? pages ?? config.app ?? join(import.meta.dir, "../../app/dist"))
  const hosts = config.hosts ?? []

  const { ListenError, RunsAlready, startService } = await import("./service"), { modelPrograms } = await import("./engines/programs")
  // An app or a login service starts this without the folders that a shell knows. Docker and the model programs are often in one of those.
  process.env["PATH"] = modelPrograms({ home: config.home }).path
  let service: Service
  try {
    service = startService({ config, port, bind, appDir, version: VERSION, print: ({ level, part, line }) => (level === "info" ? console.log : console.error)(`${part}: ${line}`), quietEnd: () => void stop(), leave: () => void stop(LEAVES) })
  } catch (e) {
    if (e instanceof RunsAlready) throw new UsageError(e.message)
    if (!(e instanceof ListenError) || port === null) throw e
    // Bun gives the same error for every reason, so look at what is really there.
    const holder = await holderOf(bind, port)
    throw new UsageError(
      holder
        ? `Port ${port} is already in use by ${holder}. Stop that first, or start this service on another port with --port.`
        : `The service could not listen on ${bind}, port ${port}, although nothing else holds that port.`,
    )
  }
  const { store, url, settings, people, work } = service
  const signIn = () => {
    const before = store.get(DESKTOP_TOKEN_KEY), what = people.signInHere(config.desktopToken, settings.now().localSignIn ? "on" : "off")
    if (before && (what === "replaced" || what === "none")) record(store, { actor: "system", via: "system", action: "token.revoke", target: before, detail: `The sign-in of the app on this computer${what === "replaced" ? `, replaced by ${store.get(DESKTOP_TOKEN_KEY)}` : " was switched off"}.` }, Date.now())
    return what
  }
  const token = signIn()
  settings.follow(changed => { if (changed.includes("localSignIn")) signIn() })
  store.set(URL_KEY, url)
  store.set(PID_KEY, String(process.pid))

  const shown = work.projects()
  console.log(url ? `Daychain ${VERSION} is running at ${url}` : `Daychain ${VERSION} is running without a port${settings.now().door ? `. Its door is ${settings.now().door}` : ""}`)
  console.log(shown.length ? `Projects: ${shown.map(({ name }) => name).join(", ")}` : `There is no project yet. Make one in the app or with: daychain projects:create --name "My project" --starter web. To look at an example first, put "demo": true into ${config.home}/config.json.`)
  console.log(`State: ${config.home}`)
  if (token !== "none") console.log(
    token === "kept"
      ? `The owner token for this computer is in ${config.desktopToken}`
      : `A new owner token for this computer was written to ${config.desktopToken}${token === "replaced" ? ". The one before it no longer works." : ""}`,
  )
  if (port !== null && !isLoopback(bind)) {
    console.log("")
    console.log(`Warning: the service listens on ${bind}, not only on this computer.`)
    console.log(`Every machine that can reach this one on port ${port} can connect and try to sign in.`)
    console.log("The connection is not encrypted. Tokens, chat and everything shown can be read on the way.")
    const names = ["localhost", "127.0.0.1", "[::1]", ...(everywhere ? [] : [reach(bind)]), ...hosts]
    console.log(`Requests are answered only under these names: ${names.join(", ")}. Add the name or address other machines use under "hosts" in config.json.`)
    console.log("A private network in front of 127.0.0.1 is the safer way to reach the service from elsewhere.")
  }

  let stopping = false
  async function stop(code = 0) {
    if (stopping) return
    stopping = true
    // Engines put their work away first. That can take minutes, and a second Ctrl-C must not leave them behind, so it changes nothing.
    try {
      store.unset(URL_KEY)
      store.unset(PID_KEY)
    } catch { /* With a full disk the address stays behind. `status` looks whether the process is there. */ }
    try { await service.stop() } catch (error) {
      console.error(`The service did not end in good order: ${(error as Error).message}`)
      process.exit(1)
    }
    // Whoever watches this service exchanges it. Without one, this process becomes that one, so that it stays the same for whoever started it.
    if (code === LEAVES && !watch) {
      if (pages) rmSync(pages, { recursive: true, force: true })
      const [program, ...words] = itself()
      process.execve!(program!, [program!, ...words, "keep:change", ...args], process.env as Record<string, string>)
    }
    process.exit(code)
  }
  lastResort(process, { tell: line => service.log.add("error", "service", line), end: () => stop(1) })
  process.on("SIGINT", () => void stop())
  process.on("SIGTERM", () => void stop())
  if (watch) { watch.tell(service.standing); void watch.ended.then(() => stop()) }
  // Without a port and without its door it would run for nobody. Whoever started it sees that it failed, and starts it again.
  await service.up
  if (!service.reachable()) {
    console.error("Nobody can reach this service: it has no port, and its door could not be opened. The lines above say why.")
    await stop(1)
  }
}

function token(args: string[]) {
  const [verb, ...more] = args
  const store = openStore(loadConfig().db)
  try {
    if (verb === "new") {
      const { flags, rest } = parseArgs(more, ["label", "role"])
      if (rest.length) throw new UsageError(`token new takes no "${rest[0]}".`)
      const label = flags.label?.trim()
      if (!label || label.length > 60 || nameHasUnseen(label)) throw new UsageError("--label is needed: a name for the token in plain text of at most 60 characters, such as the device it is for.")
      const role = ROLES.find(r => r === (flags.role ?? "member"))
      if (!role) throw new UsageError(`--role must be one of: ${ROLES.join(", ")}.`)
      const owner = openBook(store, Date.now).firstOwner(ownerName(store)).person, user = owner.name
      const made = createToken(store, { label, role, user }, Date.now(), owner.id, { surface: "command", way: "here" })
      record(store, { actor: user, via: "cli", action: "token.create", target: made.info.id, detail: `${role} token "${label}" for ${user}` }, Date.now())
      console.log(`Token ${made.info.id} for "${label}" with the ${role} role. It is shown only this once:`)
      console.log("")
      console.log(made.token)
    } else if (verb === "list" && !more.length) {
      const day = (at: number | null) => (at === null ? "never" : new Date(at).toISOString().slice(0, 16).replace("T", " "))
      // Names were chosen by people and paired devices. Nothing in them may steer the terminal or forge a row.
      const rows = store.tokens().map(t => [t.id, t.role, printable(t.user), printable(t.label), day(t.created), day(t.used), t.revoked ? "revoked" : "active"])
      const table = [["ID", "ROLE", "USER", "LABEL", "CREATED (UTC)", "LAST USED (UTC)", "STATE"], ...rows]
      const widths = table[0]!.map((_, i) => Math.max(...table.map(row => row[i]!.length)))
      for (const row of table) console.log(row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd())
    } else if (verb === "revoke" && more.length === 1) {
      const found = store.tokens().find(t => t.id === more[0] && !t.revoked)
      if (!found) throw new UsageError(`There is no active token with the id "${more[0]}". See "daychaind token list".`)
      store.revokeToken(found.id)
      record(store, { actor: ownerName(store), via: "cli", action: "token.revoke", target: found.id, detail: `${found.role} token "${found.label}" of ${found.user}` }, Date.now())
      console.log(`Token ${found.id} ("${printable(found.label)}") no longer works.`)
    } else throw new UsageError(USAGE)
  } finally {
    store.close()
  }
}

function pair(args: string[]) {
  if (args.length) throw new UsageError(`pair takes no "${args[0]}".`)
  const store = openStore(loadConfig().db)
  try {
    const user = ownerName(store)
    const { code } = startPairing(store, user, Date.now())
    record(store, { actor: user, via: "cli", action: "pair.start", target: "", detail: "" }, Date.now())
    console.log(`Pairing code: ${code}`)
    console.log("Type it on the other device within five minutes. It works once.")
  } finally {
    store.close()
  }
}

/** True while a process with this id exists. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // No permission to signal it still means it is there.
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

async function status(args: string[]) {
  if (args.length) throw new UsageError(`status takes no "${args[0]}".`)
  const config = loadConfig()
  const store = openStore(config.db)
  // An address left behind by a service that was killed says nothing about where a service is now.
  const pid = Number(store.get(PID_KEY) ?? NaN)
  if (store.get(URL_KEY) !== null && !(Number.isInteger(pid) && alive(pid))) {
    store.unset(URL_KEY)
    store.unset(PID_KEY)
  }
  const said = store.get(URL_KEY), url = said || (config.port === null ? "" : `http://${reach(config.bind)}:${config.port}`)
  store.close()
  if (!url) {
    console.log(said === null ? `The service of ${config.home} is not running.` : `Daychain runs without a port (process ${pid}). Its door says more: ${config.door ?? join(config.home, "door.sock")}`)
    if (said === null) process.exitCode = 1
    return
  }

  // The token goes only to a program that shows it is the service of this state folder.
  const service = await askProof(url, config.home)
  if (service.state === "down") {
    console.log(`The service is not running at ${url}.`)
    process.exitCode = 1
    return
  }
  if (service.state === "other") {
    console.log(`Something answers at ${url}, but it is not the Daychain service of ${config.home}. Nothing was sent to it.`)
    process.exitCode = 1
    return
  }
  console.log(`Daychain ${service.version} is running at ${url} (protocol ${service.protocol}).`)
  try {
    const res = await fetch(`${url}/api/workstreams`, { headers: { authorization: `Bearer ${readFileSync(config.desktopToken, "utf8").trim()}` }, signal: AbortSignal.timeout(5000), redirect: "error" })
    if (!res.ok) throw new Error(`status ${res.status}`)
    const workstreams = (await res.json()) as Workstream[]
    if (!workstreams.length) console.log("There is no project yet.")
    for (const w of workstreams) {
      const c = w.counts
      console.log(`${w.name} (${w.engine}): ${w.state}. ${w.reason}`.trimEnd())
      console.log(`  ${w.waiting} waiting on you, ${c.in_review} in review, ${c.in_progress} in progress, ${c.todo} to do, ${c.done} done, ${c.canceled} canceled.`)
    }
  } catch {
    console.log(`The workstreams could not be read with the token in ${config.desktopToken}.`)
    process.exitCode = 1
  }
}

async function main(args: string[]) {
  const [command, ...rest] = args
  try {
    if (command === "serve") await serve(rest)
    else if (command === "token") token(rest)
    else if (command === "pair") pair(rest)
    else if (command === "status") await status(rest)
    // Not for people: the engine of one project. See engines/child.ts.
    else if (command === "engine") process.exit(await (await import("./engines/child")).engineProcess(rest))
    // Nor these: the process that makes a copy beside the service, and the one that exchanges its program or its data. See update/machine.ts and change.ts.
    else if (command === "keep:copy") process.exit(await (await import("./backup/copy")).copyNow(rest))
    else if (command === "keep:change") await (await import("./update/change")).change(rest, VERSION)
    else if (command === undefined || command === "help" || command === "--help") console.log(USAGE)
    else throw new UsageError(`There is no command "${command}".\n\n${USAGE}`)
  } catch (e) {
    // It stays that way however often this version is started again, like a mistake in the settings.
    if (ofNewer(e)) {
      console.error(`This factory was last used by a newer Daychain than this one, which is ${VERSION} and would not understand its data. Nothing was changed. Start the newer one again, or go back to a copy that ${VERSION} has made. What says so: ${(e as Error).message}`)
      process.exit(SETTINGS_WRONG)
    }
    if (!(e instanceof UsageError) && !(e instanceof ConfigError)) throw e
    console.error(e.message)
    // A mistake in the settings stays one however often the service is started again. Whoever starts it sees that by this number: linux/contract.
    process.exit(e instanceof ConfigError ? SETTINGS_WRONG : 1)
  }
}

await main(process.argv.slice(2))
