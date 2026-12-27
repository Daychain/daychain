// What is on this server, only read. Nothing is installed or changed to find out.

import { existsSync, readFileSync, statfsSync } from "node:fs"
import { totalmem } from "node:os"
import { docker } from "../../../engine/src/computer/docker"
import type { Millis, TargetCan, TargetFacts } from "../../contract"

export const KEEPER_VERSION = "1"
const OLDEST_DOCKER = 26, LEAST_MB = 1024
export const SERVER_CAN: TargetCan = { trial: true, withoutGap: true, goBack: "at_once", copyData: true, domains: false, logs: true, watch: true }

/** `folders`: where the keeper writes, and where Docker does. Often that is one disk, and the fuller one counts. */
export function machine(folders: string[]): { memoryMb: number; freeMemoryMb: number; freeDiskMb: number } {
  const free = existsSync("/proc/meminfo") ? Number(/MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"))?.[1] ?? 0) / 1024 : totalmem() / 1024 ** 2
  const disks = folders.flatMap(folder => { try { const disk = statfsSync(folder); return [(disk.bavail * disk.bsize) / 1024 ** 2] } catch { return [] } })
  return { memoryMb: Math.floor(totalmem() / 1024 ** 2), freeMemoryMb: Math.floor(free), freeDiskMb: Math.floor(Math.min(...disks)) }
}
/** Where Docker keeps images and data. Null: it does not say. */
export const dockerFolder = (): Promise<string | null> => docker(["info", "--format", "{{.DockerRootDir}}"], 10_000).then(text => text.trim() || null, () => null)

/** Ports on which some program of this server listens for others, from the kernel's own lists. */
export function listening(read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "")): Set<number> {
  const ports = new Set<number>()
  for (const file of ["/proc/net/tcp", "/proc/net/tcp6"]) for (const line of read(file).split("\n").slice(1)) {
    const [, local, , state] = line.trim().split(/\s+/)
    if (state === "0A" && local) ports.add(parseInt(local.split(":")[1]!, 16))
  }
  return ports
}

export async function lookHere(o: { folders: string[]; now: () => Millis; wall: () => Promise<boolean>; front: () => Promise<boolean> }): Promise<TargetFacts> {
  const facts = machine(o.folders), ports = listening(), system = existsSync("/etc/os-release") ? (/^PRETTY_NAME="?([^"\n]*)/m.exec(readFileSync("/etc/os-release", "utf8"))?.[1] ?? "") : process.platform
  const version = await docker(["version", "--format", "{{.Server.Version}}"], 10_000).catch(() => null), [wall, front] = [await o.wall(), await o.front()]
  const lines: TargetFacts["lines"] = [
    { what: "System", ok: process.platform === "linux", found: system, fix: process.platform === "linux" ? null : "Products run on a Linux server." },
    { what: "Docker", ok: version !== null && parseInt(version) >= OLDEST_DOCKER, found: version ?? "It does not answer.", fix: version !== null && parseInt(version) >= OLDEST_DOCKER ? null : `Docker ${OLDEST_DOCKER} or newer is needed.` },
    { what: "Free memory", ok: facts.freeMemoryMb >= LEAST_MB, found: `${(facts.freeMemoryMb / 1024).toFixed(1)} of ${(facts.memoryMb / 1024).toFixed(1)} GB`, fix: facts.freeMemoryMb >= LEAST_MB ? null : "At least 1 GB has to be free." },
    { what: "Free disk", ok: facts.freeDiskMb >= 5 * 1024, found: `${Math.floor(facts.freeDiskMb / 1024)} GB`, fix: facts.freeDiskMb >= 5 * 1024 ? null : "At least 5 GB should be free for releases and copies." },
    { what: "Wall between products and the server", ok: wall, found: wall ? "It stands." : "It is missing.", fix: wall ? null : "The keeper puts it up when it starts, and needs the right to change the firewall." },
    { what: "Receiving visitors", ok: front, found: front ? "The front answers." : "The front does not answer.", fix: front ? null : "Start the service daychain-front." },
  ]
  return {
    at: o.now(), ok: lines.every(line => line.ok), lines,
    system: { processor: process.arch === "arm64" ? "arm64" : "amd64", ...facts, docker: version, keeper: KEEPER_VERSION },
    ports: ([80, 443] as const).map(port => ({ port, by: ports.has(port) ? "another program" : null })), can: SERVER_CAN,
  }
}
