// Computers as locked-down containers. Each has no network at all: ports are
// reached over docker exec (relay.ts), and allowed hosts through a proxy that
// runs outside it (egress.ts).
import clockArm from "./inside/clock-aarch64.so" with { type: "file" }
import clockIntel from "./inside/clock-x86_64.so" with { type: "file" }
import datedScript from "./inside/dated.pl" with { type: "text" }
import mailScript from "./inside/mail.pl" with { type: "text" }
import passScript from "./inside/pass.pl" with { type: "text" }
import { randomBytes } from "node:crypto"
import { createServer, type Server, type Socket } from "node:net"
import type { Duplex } from "node:stream"
import { pipeline } from "node:stream/promises"
import { alive } from "./alive.ts"
import { Capture } from "./capture.ts"
import type { Computer, ComputerDriver, ComputerState, ExecResult, Recipe, Service } from "./contract.ts"
import { type DiskWatch, watchDisk } from "./disk.ts"
import { localRequestsOnly } from "./door.ts"
import { docker, DockerError, finish, spawnDocker } from "./docker.ts"
import { serveOutgoing } from "./egress.ts"
import type { Limiter } from "./limiter.ts"
import { defaultLimits, validateRecipe } from "./recipe.ts"
import { basisOf, type Copying, keptMs, keptSetups, keyOf, type KeptSetups, type Listing, worthMs } from "./prepared.ts"
import { startRelay, type Relay } from "./relay.ts"
import { run, type Finish, type Running } from "./run.ts"
import { hideSecrets } from "./secrets.ts"
import { deadlineLabel, overdueMs, type SharedMemory } from "./shared.ts"
import setupScript from "./inside/setup.pl" with { type: "text" }
import { packSource, SourceError } from "./source.ts"

const driverName = "container"
const leaseLabel = "dev.daychain.lease"
const namePrefix = "daychain-"
/** Runs everything that comes from the project. */
const productUser = "1000:1000"
/** Runs what keeps the computer going. Product code cannot stop, freeze or open processes of another user. */
const keeperUser = "2000:2000"
const home = "/home/computer"
const streamBytes = 128 * 1024
const logBytes = 1024 * 1024
/** Of what a set-up read and made. A project with more files than fit is prepared each time. */
const reportBytes = 8 * 1024 * 1024
const defaultExecMs = 120_000
/** How long a command may take to go away once it has been told to stop. */
const stopGraceMs = 10_000
const oldestEngine = 26

const newId = () => `${namePrefix}${randomBytes(6).toString("hex")}`

type RunningService = { service: Service; process: Running; finish: Finish | null }

const labelsOf = (lease: string, deadline: number) => ["--label", `${leaseLabel}=${lease}`, "--label", `${deadlineLabel}=${deadline}`]

/** `limiter` holds the computers made here to an amount of memory, `shared` those of every engine on this machine. */
const mailPort = 2525
const clocks: Record<string, string> = { x86_64: clockIntel, aarch64: clockArm }

export function containerDriver(limiter: Limiter, shared?: SharedMemory): ComputerDriver {
  const computers = new Map<string, ContainerComputer>()
  const setups = keptSetups({
    // It bears the lease of the computer it came from. When this engine ends without a word, the next one finds it like any other leftover.
    make: (lease) => docker(["volume", "create", ...labelsOf(lease, Date.now() + keptMs), newId()]),
    drop: remove,
  })
  return {
    name: driverName,
    capabilities: new Set(["allow-hosts"] as const),
    probe,
    async create(options) {
      const recipe = validateRecipe(options.recipe)
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(options.lease)) {
        throw new Error("A lease must be up to 128 letters, digits, dots, colons or dashes.")
      }
      checkHosts(recipe, options.approvedHosts ?? [])
      const secrets = pickSecrets(recipe, options.secrets ?? {})
      const { memoryMb, minutes } = recipe.limits
      const release = await limiter.acquire(memoryMb, options.signal)
      const id = newId()
      // Its time starts when there is room for it.
      let deadline = 0
      const volume = (more: string[] = []) => docker(["volume", "create", ...labelsOf(options.lease, (deadline = Date.now() + minutes * 60_000)), ...more, id])
      try {
        await (shared ? shared.claim(id, memoryMb, volume, options.signal) : volume())
      } catch (error) {
        await remove(id).catch(() => {})
        release()
        throw error
      }
      const computer = new ContainerComputer(id, options.lease, recipe, secrets, deadline, () => {
        computers.delete(id)
        release()
      })
      computers.set(id, computer)
      try {
        await computer.build(options.source, setups, options.clean === true && recipe.secrets.length === 0)
        return computer
      } catch (error) {
        await computer.destroy()
        // It may have been destroyed while docker was still creating something.
        await remove(id)
        throw error
      }
    },
    async sweep(live) {
      const filter = ["--filter", `label=${leaseLabel}`, "--format"]
      const labels = `{{.Label "${leaseLabel}"}}\t{{.Label "${deadlineLabel}"}}`
      const containers = await docker(["ps", "-a", ...filter, `{{.Names}}\t${labels}\t{{.State}}`])
      const volumes = await docker(["volume", "ls", ...filter, `{{.Name}}\t${labels}`])
      const kept = setups.ids(), stale = new Set<string>(), overdue = new Set<string>(), busy = new Set<string>()
      for (const line of `${containers}\n${volumes}`.split("\n")) {
        const [name = "", lease = "", deadline = "", state = ""] = line.split("\t")
        const id = /^(daychain-[0-9a-f]{12})(-disk|-copy)?$/.exec(name)?.[1]
        if (!id || kept.has(id)) continue
        if (state === "running") busy.add(id)
        if (!live.has(lease)) stale.add(id)
        else if (Date.now() > Number(deadline) + overdueMs) overdue.add(id)
      }
      // One that still runs is somebody's: a clock that jumped can make it look old. A computer nobody watches ends by itself soon after its time.
      for (const id of overdue) if (!busy.has(id)) stale.add(id)
      for (const id of stale) await (computers.get(id)?.destroy() ?? remove(id))
      return [...stale]
    },
    // Nobody waits long for this: what stays is found by the next sweep.
    close: () => Promise.race([setups.close(), Bun.sleep(5_000)]),
  }
}

async function probe(): Promise<{ ok: boolean; reason: string }> {
  // By itself Bun looks along the PATH of the start. The service adds the folders that an app is not told about only after that.
  if (!Bun.which("docker", { PATH: process.env["PATH"] ?? "" })) return { ok: false, reason: "Docker is not installed." }
  try {
    const [os, version = ""] = (await docker(["version", "--format", "{{.Server.Os}} {{.Server.Version}}"], 10_000)).split(" ")
    if (os !== "linux") return { ok: false, reason: "Docker is not running Linux containers." }
    if (!(parseInt(version) >= oldestEngine)) return { ok: false, reason: `Docker ${version} is too old. Version ${oldestEngine} or newer is needed.` }
    return { ok: true, reason: `Docker ${version} is running.` }
  } catch (error) {
    return { ok: false, reason: `Docker is not answering. ${(error as Error).message}` }
  }
}

function checkHosts(recipe: Recipe, approved: readonly string[]): void {
  const refused = recipe.allowHosts.filter((host) => !approved.includes(host))
  if (refused.length > 0) throw new Error(`The project asks for access to ${refused.join(", ")}, which nobody has approved on this machine.`)
}

function pickSecrets(recipe: Recipe, given: Record<string, string>): Record<string, string> {
  const secrets: Record<string, string> = {}
  for (const name of recipe.secrets) {
    const value = given[name]
    if (!value) throw new Error(`The secret ${name} has no value on this machine.`)
    if (value.length < 8) throw new Error(`The secret ${name} is too short to be hidden reliably. Use at least 8 characters.`)
    if (value.includes("\0")) throw new Error(`The secret ${name} contains a NUL byte.`)
    secrets[name] = value
  }
  return secrets
}

/** Removes one computer's containers and volume. Finding nothing is fine. */
async function remove(id: string): Promise<void> {
  const ignoreMissing = (error: unknown) => {
    if (!/no such (container|volume)/i.test(String(error))) throw error
  }
  await docker(["rm", "--force", "--volumes", id, `${id}-disk`, `${id}-copy`]).catch(ignoreMissing)
  await docker(["volume", "rm", "--force", id]).catch(ignoreMissing)
}

class ContainerComputer implements Computer {
  readonly driver = driverName
  private current: ComputerState = "creating"
  private endedBecause = "It was destroyed."
  private readonly timer: ReturnType<typeof setTimeout>
  private readonly commands = new Set<Running>()
  private readonly services = new Map<string, RunningService>()
  private readonly captures = new Map<string, Capture>()
  private readonly doors = new Map<string, Promise<{ server: Server; port: number }>>()
  private readonly visitors = new Set<Socket>()
  private relay: Promise<Relay> | null = null
  private disk: Promise<DiskWatch> | null = null
  private restarts = 0
  private restarting: Promise<void> = Promise.resolve()
  private destroying: Promise<void> | null = null

  constructor(
    readonly id: string,
    private readonly lease: string,
    readonly recipe: Recipe,
    private readonly secrets: Record<string, string>,
    private readonly deadline: number,
    private readonly onGone: () => void,
  ) {
    this.timer = setTimeout(() => this.end(`It reached its time limit of ${recipe.limits.minutes} min.`), deadline - Date.now())
    this.timer.unref()
  }

  state(): ComputerState {
    if (this.current === "ready" && [...this.services.values()].some((item) => item.finish)) return "failed"
    return this.current
  }

  // ── Creating ──────────────────────────────────────────────────────────────

  /** Its volume is there already. `clean` is whether what the set-up makes here may serve other computers. With a secret at hand it never may: the set-up could write it down. */
  async build(source: string, setups: KeptSetups, clean: boolean): Promise<void> {
    const { image, limits, workdir, setup } = this.recipe
    const imageId = await checkImage(image)
    const label = labelsOf(this.lease, this.deadline)
    const locked = ["--pull", "never", "--network", "none", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--read-only", "--log-driver", "none"]
    this.assertUsable()

    // A new volume belongs to root, so its directories are made by the container that watches it.
    this.disk = watchDisk(["--name", `${this.id}-disk`, ...label, ...locked], this.id, image, limits.diskMb ?? defaultLimits.diskMb, (reason) => this.end(reason))
    await this.disk
    this.assertUsable()

    const mount = (name: string, path: string) => ["--mount", `type=volume,src=${this.id},dst=${path},volume-subpath=${name},volume-nocopy`]
    await docker([
      "run", "--detach", "--init", "--name", this.id, ...label, ...locked, "--user", keeperUser, "--hostname", "computer",
      "--memory", `${limits.memoryMb}m`, "--memory-swap", `${limits.memoryMb}m`, "--cpus", String(limits.cpus), "--pids-limit", String(limits.pids),
      // When the engine runs out of memory, a computer goes before anything else.
      "--oom-score-adj", "1000", "--ulimit", "core=0", "--no-healthcheck",
      ...mount("work", workdir), ...mount("home", home), ...mount("tmp", "/tmp"), "--mount", `type=volume,src=${this.id},dst=/clock,volume-subpath=clock,volume-nocopy,readonly`, "--workdir", "/",
      // It ends by itself soon after the limit, even if this process is gone.
      "--entrypoint", "sleep", image, String(limits.minutes * 60 + 60),
    ])
    this.assertUsable()

    let listing = await this.copyIn(source)
    if (setup.length > 0) {
      const key = keyOf(imageId, this.recipe), copying: Copying = { name: `${this.id}-copy`, lease: this.lease, image, memoryMb: limits.memoryMb, cpus: limits.cpus, options: [...label, ...locked] }
      const laid = await setups.lay(key, listing, this.id, copying)
      this.assertUsable()
      if (laid && !laid.ok) {
        // Half of it may be there, which is worse for a set-up than nothing.
        await this.exec(["rm", "-rf", "--", ...laid.paths.map((path) => inside(path, workdir))], { cwd: "/", timeoutMs: this.remainingMs() })
        listing = await this.copyIn(source)
      }
      if (!laid?.ok) await this.setUp(setups, key, listing, copying, clean)
    }
    this.current = this.recipe.services.length > 0 ? "stopped" : "ready"
  }

  /** Runs the set-up, and keeps what it made when that may serve others and is worth it. */
  private async setUp(setups: KeptSetups, key: string, listing: Listing, copying: Copying, clean: boolean): Promise<void> {
    const look = async (args: string[], stdin?: string) => (await this.fileCommand(["perl", "-e", setupScript, ...args], "look at what the set-up does", stdin, reportBytes)).toString("utf8")
    // Both looks only spare time, so a computer is made without them when they fail.
    const marked = clean ? await look(["mark"]).then((said) => said.trim().split(" "), () => null) : null
    const started = Date.now()
    for (const command of this.recipe.setup) {
      const result = await this.exec(command, { timeoutMs: this.remainingMs() })
      if (result.exitCode !== 0) {
        throw new Error(`Setup command "${command.join(" ")}" ${result.timedOut ? "ran out of time" : `ended with exit code ${result.exitCode}`}.\n${lastOutput(result)}`)
      }
    }
    // Another computer may have been quicker.
    if (!marked || Date.now() - started < worthMs || setups.has(key, listing)) return
    const [since = "", traced] = marked
    const report = await look(["report", since, home], [...listing.keys()].map((path) => `${path}\0`).join("")).catch(() => "")
    const basis = basisOf(report, listing, traced === "1")
    if (basis) await setups.keep(key, basis, this.id, copying)
    this.assertUsable()
  }

  /** Tells what was copied. */
  private async copyIn(source: string): Promise<Listing> {
    const listing = new Map<string, string>()
    const args = ["exec", "-i", "--user", productUser, this.id, "tar", "-x", "-f", "-", "-C", this.recipe.workdir]
    const tar = spawnDocker(args)
    const extracted = finish(tar, args, Math.min(this.remainingMs(), 600_000))
    // Whichever fails first explains the problem best.
    await Promise.all([pipeline(packSource(source, undefined, (path, version) => listing.set(path, version)), tar.stdin), extracted]).catch(async (error: Error) => {
      tar.kill("SIGKILL")
      this.assertUsable()
      const reason = error instanceof DockerError ? error : await extracted.then(() => error, (cause: Error) => (isPipeError(error) ? cause : error))
      if (reason instanceof SourceError) throw reason
      throw new Error(`Could not copy the project into the computer: ${reason.message}`)
    })
    return listing
  }

  // ── Commands ──────────────────────────────────────────────────────────────

  async exec(command: string[], options: { timeoutMs?: number; cwd?: string; stdin?: string } = {}): Promise<ExecResult> {
    const stdout = new Capture(streamBytes, streamBytes)
    const stderr = new Capture(streamBytes, streamBytes)
    const hidden = Object.values(this.secrets)
    const { finish, timedOut, ms } = await this.runCommand(command, { ...options, stdout, stderr, hidden })
    const { memoryMb, pids } = this.recipe.limits
    if (finish.memoryKills > 0) note(stderr, `The computer ran out of its ${memoryMb} MB of memory and processes were killed.`)
    if (finish.processRefusals > 0) note(stderr, `The computer reached its limit of ${pids} processes.`)
    if (finish.kind === "stuck" || finish.kind === "lost") {
      note(stderr, "The command could not be stopped cleanly, so the computer was restarted. Files were kept. Services have to be started again.")
    }
    return {
      command,
      exitCode: timedOut || finish.kind === "stuck" || finish.kind === "lost" ? null : finish.kind === "signal" ? 128 + finish.code : finish.code,
      stdout: stdout.text(),
      stderr: stderr.text(),
      truncated: stdout.truncated || stderr.truncated,
      timedOut,
      ms,
    }
  }

  private async runCommand(
    command: string[],
    options: { timeoutMs?: number; cwd?: string; stdin?: Uint8Array | string; stdout: Capture; stderr: Capture; hidden: string[] },
  ): Promise<{ finish: Finish; timedOut: boolean; ms: number }> {
    await this.restarting
    const env = await this.environment()
    this.assertUsable()
    const { timeoutMs = defaultExecMs, cwd = "." } = options
    if (!(timeoutMs > 0)) throw new Error("The time limit of a command must be above zero.")
    const restarts = this.restarts
    const started = Date.now()
    const process = this.launch(command, cwd, env, options.stdin, options.stdout, options.stderr, options.hidden)

    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      process.stop()
    }, Math.min(timeoutMs, this.remainingMs()))
    // The process that watches the command answers within a few seconds, unless it was frozen or killed.
    const finish = await Promise.race([process.done, this.givenUp(process, () => timedOut)])
    clearTimeout(timer)
    const ms = Date.now() - started
    this.assertUsable()
    if (finish.kind === "stuck" || finish.kind === "lost") await this.restart(restarts)
    return { finish, timedOut, ms }
  }

  private givenUp(process: Running, stopped: () => boolean): Promise<Finish> {
    return new Promise((resolve) => {
      let waited = 0
      const timer = setInterval(() => {
        if (stopped()) waited += 500
        if (waited < stopGraceMs) return
        clearInterval(timer)
        process.abandon()
        resolve({ kind: "stuck", code: 0, memoryKills: 0, processRefusals: 0 })
      }, 500)
      process.done.then(() => clearInterval(timer))
    })
  }

  private launch(
    command: string[], cwd: string, env: Record<string, string>, stdin: Uint8Array | string | undefined,
    stdout: Capture, stderr: Capture, hidden: string[],
  ): Running {
    const clean = [stdout, stderr].map((capture) => ({ capture, hide: hideSecrets(hidden) }))
    const [out, err] = clean as [(typeof clean)[0], (typeof clean)[0]]
    const process = run({
      container: this.id,
      user: productUser,
      command,
      // Relative paths start at the working directory, also when it is absolute already.
      cwd: cwd.startsWith("/") ? cwd : `${this.recipe.workdir}/${cwd}`,
      env,
      ...(stdin === undefined ? {} : { stdin }),
      onStdout: (chunk) => out.capture.push(out.hide.push(chunk)),
      onStderr: (chunk) => err.capture.push(err.hide.push(chunk)),
    })
    this.commands.add(process)
    const done = process.done.then((finish) => {
      this.commands.delete(process)
      for (const { capture, hide } of clean) capture.push(hide.end())
      return finish
    })
    return { ...process, done }
  }

  private async environment(): Promise<Record<string, string>> {
    const env: Record<string, string> = { HOME: home, SMTP_URL: `smtp://127.0.0.1:${mailPort}`, ...this.recipe.env, ...this.settings, ...this.secrets, ...(this.dated ? { LD_PRELOAD: "/clock/clock.so" } : {}) }
    if (this.recipe.allowHosts.length > 0) {
      const proxy = `http://127.0.0.1:${(await this.reach()).proxyPort}`
      for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) env[name] = proxy
      env.NO_PROXY = env.no_proxy = "localhost,127.0.0.1,::1"
      env.NODE_USE_ENV_PROXY = "1"
    }
    return env
  }

  private readonly settings: Record<string, string> = {}
  configure(name: string, value: string): void { this.settings[name] = value }

  private dated = false
  private away = 0
  /** Something small in the container beside this one, where product code cannot reach. */
  private beside(script: string, args: string[], stdin: Uint8Array = new Uint8Array(), timeoutMs = 20_000): Promise<string> {
    const all = ["exec", "-i", `${this.id}-disk`, "perl", "-e", script, ...args], child = spawnDocker(all), done = finish(child, all, timeoutMs)
    child.stdin.end(stdin)
    return done
  }
  readonly clock = {
    set: async (offset: () => number): Promise<void> => {
      this.assertUsable()
      const machine = (await docker(["exec", this.id, "uname", "-m"])).trim(), library = clocks[machine]
      if (!library) throw new Error(`There is no clock for a computer of the kind ${machine}.`)
      const put = 'binmode STDIN; local $/; my $all = <STDIN>; open my $f, ">:raw", "/volume/clock/$ARGV[0]" or die $!; print $f $all; close $f or die $!'
      await this.beside(put, ["clock.so"], new Uint8Array(await Bun.file(library).arrayBuffer()))
      // The date, the time that went by, and whether it goes by just now, as clock.c reads them.
      const numbers = new Uint8Array(24), away = Math.round(offset())
      new DataView(numbers.buffer).setBigInt64(0, BigInt(away) * 1_000_000n, true)
      await this.beside(put, ["offset"], numbers)
      this.dated = true
      this.away = away
    },
    pass: async (ms: number): Promise<number> => {
      if (!this.dated) throw new Error("This computer lives by the true time.")
      await this.beside(passScript, [String(Math.round(ms / 1000))], undefined, 180_000)
      return (this.away += Math.round(ms / 1000) * 1000)
    },
    programs: async (): Promise<{ name: string; why: string | null }[]> => {
      const { stdout } = await this.exec(["perl", "-e", datedScript], { timeoutMs: 30_000 })
      return stdout.split("\n").filter(Boolean).map((line) => { const [name = "", why = ""] = line.split("\t"); return { name, why: why || null } })
    },
  }

  /** The mails lie here, in the engine. Nothing in the computer can change or take away one that was sent. */
  private readonly mails: string[] = []
  /** Null until somebody wants the mail. */
  private box: "open" | "shut" | null = null
  async mail(): Promise<string[]> {
    if (this.box !== "open") await this.openBox()
    return this.mails
  }
  private openBox(): Promise<void> {
    this.box = "open"
    return new Promise((resolve, reject) => {
      const child = spawnDocker(["exec", "-i", "--user", keeperUser, this.id, "perl", "-e", mailScript, String(mailPort)])
      let said = Buffer.alloc(0), ready = false
      let complaint = ""
      child.stderr.on("data", (chunk: Buffer) => (complaint = (complaint + chunk.toString("utf8")).slice(-500)))
      child.on("close", () => { this.box = "shut"; reject(new Error(`The letter box of the computer did not open. ${complaint.trim()}`)) })
      child.stdout.on("data", (chunk: Buffer) => {
        said = Buffer.concat([said, chunk])
        for (;;) {
          const end = said.indexOf(10)
          if (end < 0) return
          const length = ready ? Number(said.subarray(0, end).toString("latin1")) : 0
          if (said.length < end + 1 + length) return
          if (ready) this.mails.push(said.subarray(end + 1, end + 1 + length).toString("utf8"))
          else resolve()
          ready = true
          said = said.subarray(end + 1 + length)
        }
      })
    })
  }

  /**
   * Starts the container afresh. This ends every process in it, whatever it did
   * to avoid that. Files stay. Does nothing if that already happened since `seen`.
   */
  private restart(seen: number): Promise<void> {
    if (this.restarts !== seen) return this.restarting
    this.restarts++
    const restarting = (async () => {
      this.closeRelay()
      await docker(["kill", this.id]).catch((error: Error) => {
        if (!/is not running/.test(error.message)) throw error
      })
      await docker(["start", this.id])
      if (this.current === "ready" && this.services.size > 0) this.current = "stopped"
    })()
    this.restarting = restarting.catch(() => {})
    return restarting.catch((error: Error) => {
      this.assertUsable()
      this.current = "failed"
      throw new Error(`The computer could not be restarted. ${error.message}`)
    })
  }

  // ── Services ──────────────────────────────────────────────────────────────

  async start(): Promise<void> {
    await this.stopServices()
    // Ending the services ended everything in the container.
    if (this.box === "shut") await this.openBox()
    this.current = "stopped"
    for (const service of this.recipe.services) {
      const failure = await this.startService(service)
      if (failure === null) continue
      await this.stopServices()
      this.assertUsable()
      this.current = "failed"
      throw new Error(`Service "${service.name}" ${failure}\nIts last output:\n${(await this.logs(service.name, 4000)) || "(none)"}`)
    }
    // Without a service nothing has shown yet that it still works.
    if (this.recipe.services.length === 0 && !(await alive(this))) {
      this.assertUsable()
      this.current = "failed"
      throw new Error("The computer does not answer.")
    }
    this.assertUsable()
    this.current = "ready"
  }

  /** Null once the service is ready, otherwise what went wrong. */
  private async startService(service: Service): Promise<string | null> {
    await this.restarting
    const env = await this.environment()
    this.assertUsable()
    const capture = this.captures.get(service.name) ?? new Capture(0, logBytes)
    this.captures.set(service.name, capture)
    const process = this.launch(service.command, ".", env, undefined, capture, capture, Object.values(this.secrets))
    const running: RunningService = { service, process, finish: null }
    this.services.set(service.name, running)
    process.done.then((finish) => {
      running.finish = finish
      note(capture, `${service.name} ${ending(finish)}`)
    })

    const deadline = Date.now() + service.readySeconds * 1000
    while (Date.now() < deadline) {
      // A worker has no port to try, so staying up for a moment has to do.
      const answered = service.port === null ? Bun.sleep(500).then(() => !running.finish) : this.answers(service.port, service.ready)
      const ready = await Promise.race([answered, Bun.sleep(deadline - Date.now()).then(() => false)])
      this.assertUsable()
      if (running.finish) return `${ending(running.finish)} before it was ready.`
      if (ready) return null
      await Bun.sleep(100)
    }
    return `was not ready within ${service.readySeconds} s.`
  }

  /**
   * Asks every service to end, then starts the container afresh. Product code
   * can get rid of whatever watches it, so only that shows that nothing lives on.
   */
  private async stopServices(): Promise<void> {
    const running = [...this.services.values()]
    if (running.length === 0) return
    this.services.clear()
    const restarts = this.restarts
    await Promise.all(running.map(({ process }) => {
      process.stop()
      return Promise.race([process.done, this.givenUp(process, () => true)])
    }))
    if (!this.destroying) await this.restart(restarts)
  }

  /** Whether a port accepts, and when a path is given, answers it below 500. */
  private async answers(port: number, path: string | null): Promise<boolean> {
    let stream: Duplex | null = null
    try {
      stream = await (await this.reach()).connect(port)
      if (path === null) return true
      return await statusBelow500(stream, `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAccept: */*\r\nConnection: close\r\n\r\n`)
    } catch {
      return false
    } finally {
      stream?.destroy()
    }
  }

  async logs(service: string, maxBytes = logBytes): Promise<string> {
    this.find(service)
    const bytes = this.captures.get(service)?.bytes() ?? Buffer.alloc(0)
    return bytes.subarray(Math.max(0, bytes.length - maxBytes)).toString("utf8")
  }

  async open(name: string): Promise<{ url: string; host: string; port: number }> {
    this.assertUsable()
    const { port: inside } = this.find(name)
    if (inside === null) throw new Error(`Service "${name}" has no port to open.`)
    let door = this.doors.get(name)
    if (!door) {
      door = this.listen(inside)
      this.doors.set(name, door)
    }
    const { port } = await door
    this.assertUsable()
    return { url: `http://127.0.0.1:${port}`, host: "127.0.0.1", port }
  }

  private listen(inside: number): Promise<{ server: Server; port: number }> {
    const server = createServer({ allowHalfOpen: true }, async (visitor) => {
      this.visitors.add(visitor)
      visitor.on("error", () => {})
      visitor.on("close", () => this.visitors.delete(visitor))
      try {
        const stream = await (await this.reach()).connect(inside)
        await Promise.all([pipeline(visitor, localRequestsOnly(), stream), pipeline(stream, visitor)])
      } catch {
        visitor.destroy()
      }
    })
    return new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as { port: number }).port }))
    })
  }

  /** The connection to the inside, started again if it was lost. */
  private async reach(): Promise<Relay> {
    await this.restarting
    this.assertUsable()
    const current = this.relay
    if (current) {
      const relay = await current.catch(() => null)
      if (relay?.alive()) return relay
      if (this.relay === current) this.relay = null
      this.assertUsable()
    }
    const allowed = new Set(this.recipe.allowHosts)
    this.relay ??= startRelay(this.id, allowed.size > 0 ? (stream) => void serveOutgoing(stream, allowed) : null)
    return this.relay
  }

  private closeRelay(): void {
    this.relay?.then((relay) => relay.close(), () => {})
    this.relay = null
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  async writeFile(path: string, content: Uint8Array | string): Promise<void> {
    await this.fileCommand(["sh", "-c", 'case "$1" in */*) mkdir -p -- "${1%/*}/";; esac && cat > "$1"', "sh", plainPath(path)], `write ${path}`, content)
  }

  async readFile(path: string, maxBytes = 8 * 1024 * 1024): Promise<Uint8Array> {
    const stdout = await this.fileCommand(["head", "-c", String(maxBytes + 1), "--", plainPath(path)], `read ${path}`, undefined, maxBytes + 1)
    if (stdout.length > maxBytes) throw new Error(`Could not read ${path}: it is larger than ${maxBytes} bytes.`)
    return new Uint8Array(stdout)
  }

  private async fileCommand(command: string[], action: string, stdin?: Uint8Array | string, maxBytes = 0): Promise<Buffer> {
    const stdout = new Capture(maxBytes, 0)
    const stderr = new Capture(0, 2000)
    const { finish } = await this.runCommand(command, { stdout, stderr, hidden: Object.values(this.secrets), ...(stdin === undefined ? {} : { stdin }) })
    if (finish.kind !== "exit" || finish.code !== 0) throw new Error(`Could not ${action}: ${stderr.text().trim() || ending(finish)}`)
    return stdout.bytes()
  }

  // ── Ending ────────────────────────────────────────────────────────────────

  destroy(): Promise<void> {
    this.destroying ??= this.tearDown().catch((error: unknown) => {
      // Leaves the way open for another try.
      this.destroying = null
      throw error
    })
    return this.destroying
  }

  private end(reason: string): void {
    if (this.current !== "destroyed") this.endedBecause = reason
    this.destroy().catch(() => {})
  }

  private async tearDown(): Promise<void> {
    this.current = "destroyed"
    clearTimeout(this.timer)
    for (const door of this.doors.values()) door.then(({ server }) => server.close(), () => {})
    for (const visitor of this.visitors) visitor.destroy()
    this.closeRelay()
    this.disk?.then((disk) => disk.close(), () => {})
    await remove(this.id)
    for (const command of this.commands) command.abandon()
    this.onGone()
  }

  private assertUsable(): void {
    if (this.current === "destroyed") throw new Error(`This computer no longer exists. ${this.endedBecause}`)
  }

  private remainingMs(): number {
    return Math.max(1, this.deadline - Date.now())
  }

  private find(name: string): Service {
    const service = this.recipe.services.find((item) => item.name === name)
    if (!service) throw new Error(`There is no service called "${name}".`)
    return service
  }
}

/** Tells which image the name stands for now. */
async function checkImage(image: string): Promise<string> {
  const format = "{{.Os}}/{{.Architecture}} {{.Id}}"
  const [built, id = ""] = (await docker(["image", "inspect", "--format", format, image]).catch((error: Error) => {
    if (/no such image/i.test(error.message)) throw new Error(`The image ${image} is not on this machine. Get it with: docker pull ${image}`)
    throw error
  })).split(" ")
  const engine = await docker(["version", "--format", "{{.Server.Os}}/{{.Server.Arch}}"])
  // Under emulation the kernel cannot hand us a command's orphans, so a time limit would not hold.
  if (built !== engine) throw new Error(`The image ${image} is not built for ${engine}, which is what runs here. Get the right one with: docker pull --platform ${engine} ${image}`)
  return id
}

/** Where something that a set-up made is inside a computer. */
function inside(path: string, workdir: string): string {
  const [volume, ...rest] = path.split("/")
  return [volume === "work" ? workdir : volume === "home" ? home : "/tmp", ...rest].join("/")
}

function statusBelow500(stream: Duplex, request: string): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = ""
    const settle = (ready: boolean) => {
      clearTimeout(timer)
      resolve(ready)
    }
    const timer = setTimeout(() => settle(false), 5000)
    stream.on("data", (chunk: Buffer) => {
      answer += chunk.toString("latin1")
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(answer)?.[1]
      if (status) settle(Number(status) < 500)
      else if (answer.length > 100) settle(false)
    })
    stream.on("close", () => settle(false))
    stream.on("end", () => settle(false))
    stream.write(request)
  })
}

function plainPath(path: string): string {
  if (path === "" || path.includes("\0")) throw new Error("A file path cannot be empty or contain a NUL byte.")
  // Keeps a name such as "-n" from being read as an option.
  return path.startsWith("/") ? path : `./${path}`
}

function note(capture: Capture, text: string): void {
  capture.push(Buffer.from(`\n[daychain] ${text}\n`))
}

function ending(finish: Finish): string {
  if (finish.kind === "exit") return `stopped with exit code ${finish.code}`
  if (finish.kind === "signal") return `was killed by signal ${finish.code}`
  return "stopped without saying why"
}

function lastOutput(result: ExecResult): string {
  return `${result.stdout}\n${result.stderr}`.trim().slice(-4000)
}

function isPipeError(error: Error): boolean {
  return /EPIPE|premature close|destroyed/i.test(`${(error as NodeJS.ErrnoException).code ?? ""} ${error.message}`)
}
