// The only file that speaks to Docker for products. Every command is a list of
// words. Nothing is ever published on a port of the server, and nothing without
// our label is touched.

import { createReadStream, createWriteStream } from "node:fs"
import { pipeline } from "node:stream/promises"
import { docker, DockerError, finish, spawnDocker } from "../../../engine/src/computer/docker"
import { type Digest, type HowItStarts, LABELS, type LiveLimits, type Millis } from "../../contract"
import { digestOf, Later, Stop } from "../words"

export type Mount = { volume: string; to: string; read?: true } | { file: string; to: string; read?: true }
export type BoxSpec = {
  name: string
  image: string
  /** The place it belongs to, and what it is there for. */
  place: string
  what: string
  network: { name: string; address: string } | null
  command: string[]
  user: string
  settings: Record<string, string>
  mounts: Mount[]
  /** A folder in memory with one file for each secret. Its content never shows in what Docker knows about the container. */
  handed: string | null
  workdir: string
  limits: Pick<LiveLimits, "memoryMb" | "cpus" | "pids">
  /** Only for our own short step that gives a new volume to its user. Never for a product. */
  rights?: ["CHOWN"]
  /** Folders in memory besides /tmp. */
  memory?: string[]
}
export type BoxState = {
  running: boolean
  /** Docker is waiting before it starts it again. */
  restarting: boolean
  code: number
  outOfMemory: boolean
  restarts: number
  started: Millis
  /** Docker's own long name, for reading what it uses. */
  id: string
}
export type ImageFacts = { content: Digest; how: HowItStarts; bytes: number; processor: string }
export type Ended = { code: number; timedOut: boolean; output: string }

export interface Box {
  /** Null when there is none, or when it was not made by us. */
  image(name: string): Promise<ImageFacts | null>
  dropImage(name: string): Promise<void>
  /** Makes sure that the image of a database is there, by its exact content. Docker gets it from where the recipe says, if it has to. */
  fetch(image: string): Promise<void>
  network(name: string, o: { subnet: string; gateway: string; bridge: string; place: string }): Promise<void>
  dropNetwork(name: string): Promise<void>
  volume(name: string, place: string): Promise<void>
  dropVolume(name: string): Promise<void>
  /** Makes it, or uses the one that is there when it was made in exactly this way. */
  create(spec: BoxSpec): Promise<void>
  start(name: string): Promise<void>
  /** Asks it to end, and ends it after `seconds`. Finding nothing is fine. */
  stop(name: string, seconds: number): Promise<void>
  remove(name: string): Promise<void>
  /** Whether Docker starts it again when it crashes. Never after a start of the server: only the keeper does that. */
  keepAlive(name: string, times: number): Promise<void>
  state(name: string): Promise<BoxState | null>
  /** Waits for one that ends by itself. The last lines of what it said come with it. */
  ended(name: string, ms: number): Promise<Ended>
  /** A command in one that runs. A file can be its input or take its output. */
  exec(name: string, command: string[], o?: { user?: string; from?: string; to?: string; ms?: number }): Promise<string>
  logs(name: string, since: string): Promise<{ out: string; err: string }>
  /** What Docker saw end in this time, also when it started it again at once. */
  happened(since: Millis, until: Millis): Promise<{ name: string; at: Millis; outOfMemory: boolean; code: number }[]>
  names(place: string | null): Promise<{ name: string; place: string; what: string; running: boolean }[]>
}

const SPEC = "dev.daychain.live.made"
export const HOW = "dev.daychain.live.how"
const missing = (error: unknown): boolean => error instanceof DockerError && /no such|not found/i.test(error.message)
const quietly = async (work: Promise<unknown>): Promise<void> => { try { await work } catch (error) { if (!missing(error)) throw error } }

/** Hands the files over as settings of the program, which then takes the place of the shell. The command arrives as words and is never read by the shell. */
const HAND_OVER = 'for f in /run/handed/*; do [ -f "$f" ] || continue; v=$(cat "$f"; printf x); export "${f##*/}=${v%x}"; done; exec "$@"'

/** What the image holds and how it starts. Docker's own number holds the date of making and differs for the same content. */
export const contentOf = (layers: string[], how: unknown, env: string[]): Digest => digestOf({ v: 1, layers, how, env })

/** With times Docker writes one into the middle of a line after every 16 KB. So whoever needs a long line whole asks without them. */
async function said(args: string[]): Promise<{ out: string; err: string }> {
  const child = spawnDocker(args), parts = { out: [] as Buffer[], err: [] as Buffer[] }
  child.stdin.end()
  let size = 0
  // The product decides how much it says, so there is an end to what is taken at once.
  const take = (which: "out" | "err") => (part: Buffer) => { if ((size += part.length) <= 8 * 1024 * 1024) parts[which].push(part) }
  child.stdout.on("data", take("out"))
  child.stderr.on("data", take("err"))
  await new Promise<void>(resolve => { child.on("close", () => resolve()); child.on("error", () => resolve()) })
  return { out: Buffer.concat(parts.out).toString("utf8"), err: Buffer.concat(parts.err).toString("utf8") }
}

export function dockerBox(): Box {
  const box: Box = {
    async image(name) {
      const raw = await docker(["image", "inspect", "--format", "{{json .}}", name]).catch(error => { if (missing(error)) return null; throw error })
      if (raw === null) return null
      const facts = JSON.parse(raw) as { RootFS: { Layers: string[] }; Config: { Labels: Record<string, string> | null; Env: string[] | null }; Size: number; Architecture: string }
      const written = facts.Config.Labels?.[HOW]
      if (!written) return null
      const how = JSON.parse(written) as HowItStarts
      return { content: contentOf(facts.RootFS.Layers, how, facts.Config.Env ?? []), how, bytes: facts.Size, processor: facts.Architecture }
    },
    dropImage: name => quietly(docker(["image", "rm", name])),
    async fetch(image) {
      if (await docker(["image", "inspect", "--format", "{{.Id}}", image]).catch(error => { if (missing(error)) return null; throw error })) return
      await docker(["pull", "--quiet", image], 15 * 60_000).catch((error: Error) => { throw new Later(`The program for the database is not on this server and could not be fetched. ${error.message}`) })
    },

    async network(name, { subnet, gateway, bridge, place }) {
      const there = await docker(["network", "inspect", "--format", "{{range .IPAM.Config}}{{.Subnet}}{{end}} {{.Internal}}", name]).catch(error => { if (missing(error)) return null; throw error })
      if (there === `${subnet} true`) return
      if (there !== null) throw new Stop("The closed network of this place is there, but it is not the one that Daychain made.")
      await docker(["network", "create", "--internal", "--subnet", subnet, "--gateway", gateway, "--opt", `com.docker.network.bridge.name=${bridge}`, "--label", `${LABELS.place}=${place}`, name])
    },
    dropNetwork: name => quietly(docker(["network", "rm", name])),
    volume: async (name, place) => void (await docker(["volume", "create", "--label", `${LABELS.place}=${place}`, name])),
    dropVolume: name => quietly(docker(["volume", "rm", name])),

    async create(spec) {
      const made = digestOf(spec)
      const there = await docker(["inspect", "--type", "container", "--format", `{{index .Config.Labels "${SPEC}"}}`, spec.name]).catch(error => { if (missing(error)) return null; throw error })
      if (there === made) return
      if (there !== null) await box.remove(spec.name)
      const { memoryMb, cpus, pids } = spec.limits
      const mounts = spec.mounts.flatMap(mount => ["--mount", "volume" in mount ? `type=volume,src=${mount.volume},dst=${mount.to},volume-nocopy${mount.read ? ",readonly" : ""}` : `type=bind,src=${mount.file},dst=${mount.to}${mount.read ? ",readonly" : ""}`])
      await docker([
        "create", "--name", spec.name, "--pull", "never", "--init", "--label", `${LABELS.place}=${spec.place}`, "--label", `${LABELS.what}=${spec.what}`, "--label", `${SPEC}=${made}`,
        ...(spec.network ? ["--network", spec.network.name, "--ip", spec.network.address] : ["--network", "none"]),
        "--read-only", "--cap-drop", "ALL", ...(spec.rights ?? []).flatMap(right => ["--cap-add", right]), "--security-opt", "no-new-privileges", "--user", spec.user, "--ulimit", "core=0", "--no-healthcheck",
        "--memory", `${memoryMb}m`, "--memory-swap", `${memoryMb}m`, "--cpus", String(cpus), "--pids-limit", String(pids),
        "--log-driver", "local", "--log-opt", "max-size=10m", "--log-opt", "max-file=3",
        "--tmpfs", `/tmp:size=${Math.max(16, Math.floor(memoryMb / 4))}m,mode=1777`, ...(spec.memory ?? []).flatMap(path => ["--tmpfs", `${path}:size=16m,mode=1777`]), "--env", "HOME=/tmp", ...Object.entries(spec.settings).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
        ...mounts, ...(spec.handed ? ["--mount", `type=bind,src=${spec.handed},dst=/run/handed,readonly`] : []), "--workdir", spec.workdir,
        ...(spec.handed ? ["--entrypoint", "sh", spec.image, "-c", HAND_OVER, "daychain", ...spec.command] : ["--entrypoint", spec.command[0]!, spec.image, ...spec.command.slice(1)]),
      ]).catch((error: Error) => { throw new Stop(`Docker could not make ${spec.what} of this place. ${error.message}`) })
    },
    async start(name) { await docker(["start", name]) },
    stop: (name, seconds) => quietly(docker(["stop", "-t", String(seconds), name], (seconds + 30) * 1000)),
    remove: name => quietly(docker(["rm", "--force", "--volumes=false", name])),
    keepAlive: async (name, times) => void (await docker(["update", "--restart", times ? `on-failure:${times}` : "no", name])),

    async state(name) {
      const raw = await docker(["inspect", "--type", "container", "--format", "{{json .State}}\t{{.RestartCount}}\t{{.Id}}", name]).catch(error => { if (missing(error)) return null; throw error })
      if (raw === null) return null
      const [state, restarts, id] = raw.split("\t"), s = JSON.parse(state!) as { Running: boolean; Restarting: boolean; ExitCode: number; OOMKilled: boolean; StartedAt: string }
      return { running: s.Running && !s.Restarting, restarting: s.Restarting, code: s.ExitCode, outOfMemory: s.OOMKilled, restarts: Number(restarts), started: Math.max(0, Date.parse(s.StartedAt)), id: id! }
    },
    async ended(name, ms) {
      let timedOut = false
      const code = await docker(["wait", name], ms).then(Number, async (error: Error) => {
        if (!/did not finish/.test(error.message)) throw error
        timedOut = true
        await docker(["kill", name]).catch(() => {})
        return 137
      })
      const { out, err } = await said(["logs", name])
      return { code, timedOut, output: out + err }
    },
    // A copy of much data may take its time.
    async exec(name, command, { user, from, to, ms = from || to ? 30 * 60_000 : 120_000 } = {}) {
      const args = ["exec", ...(from ? ["-i"] : []), ...(user ? ["--user", user] : []), name, ...command], child = spawnDocker(args)
      const input = from ? pipeline(createReadStream(from), child.stdin) : (child.stdin.end(), Promise.resolve())
      if (!to) { const out = finish(child, args, ms); await Promise.all([out, input.catch(() => {})]); return out }
      // Straight into the file, because it can be larger than the memory.
      let complaint = "", late = false
      child.stderr.on("data", (part: Buffer) => { complaint = (complaint + part.toString("utf8")).slice(-2000) })
      const ended = new Promise<number | null>(resolve => { child.on("close", resolve); child.on("error", () => resolve(null)) }), timer = setTimeout(() => { late = true; child.kill("SIGKILL") }, ms)
      try { await Promise.all([pipeline(child.stdout, createWriteStream(to, { mode: 0o600 })), input]) } finally { clearTimeout(timer) }
      if ((await ended) !== 0) throw new DockerError(late ? `docker exec did not finish within ${ms / 1000} seconds.` : `docker exec failed: ${complaint.trim()}`)
      return ""
    },
    logs: (name, since) => said(["logs", "--timestamps", ...(since === "0" ? [] : ["--since", since]), name]),
    async happened(since, until) {
      const raw = await docker(["events", "--since", (since / 1000).toFixed(3), "--until", (until / 1000).toFixed(3), "--filter", `label=${LABELS.place}`, "--filter", "event=die", "--filter", "event=oom", "--format", "{{json .}}"])
      const seen = raw.split("\n").filter(Boolean).map(line => JSON.parse(line) as { Action?: string; status?: string; timeNano: number; Actor: { Attributes: Record<string, string> } })
      const named = seen.map(one => ({ name: one.Actor.Attributes.name ?? "", what: one.Action ?? one.status, at: Math.floor(one.timeNano / 1e6), code: Number(one.Actor.Attributes.exitCode ?? 0) }))
      return named.filter(one => one.what === "die").map(({ name, at, code }) => ({ name, at, code, outOfMemory: named.some(other => other.what === "oom" && other.name === name && other.at <= at && at - other.at < 10_000) }))
    },
    async names(place) {
      const raw = await docker(["ps", "-a", "--filter", place ? `label=${LABELS.place}=${place}` : `label=${LABELS.place}`, "--format", `{{.Names}}\t{{.Label "${LABELS.place}"}}\t{{.Label "${LABELS.what}"}}\t{{.State}}`])
      return raw.split("\n").filter(Boolean).map(line => { const [name, of, what, state] = line.split("\t"); return { name: name!, place: of!, what: what!, running: state === "running" } })
    },
  }
  return box
}
