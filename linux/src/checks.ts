// What a server needs before a factory can live there. It only looks, and names for each thing that is missing the command that brings it.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { serverKeys } from "./commands/code"
import { diskOf, gigabytes } from "./commands/disk"
import { type Machine, SILENT } from "./commands/machine"
import type { CheckLine, Places } from "./contract"
import { compare } from "../../factory/src/versions"

/** Debian 13 has 257 and Ubuntu 24.04 has 255. The growing waits between starts came with 254. */
const SYSTEMD = 254
const GIT = "2.40.0"
const DOCKER = 26
/** A server that is sold with 4 GB shows a little less. */
const MEMORY_MB = 3_500
const DISK_MB = 15 * 1024
/** One sealed computer with a browser product in it. Less than this and some projects cannot be tried at all. */
export const LEAST_COMPUTERS_MB = 1_536

export async function checkServer(server: Machine, where: Places): Promise<CheckLine[]> {
  return Promise.all([system(server), processor(server), systemd(server), git(server), docker(server), ssh(server), memory(server), disk(server), browser(where)])
}

type Found = { ok: boolean; found: string; fix?: string | null }
const line = (what: string, needs: string, { ok, found, fix = null }: Found, must = true): CheckLine => ({ what, ok, must, found, needs, fix: ok ? null : fix })
/** The first number with a dot, or the first number, that a program says about itself. */
const versionIn = (text: string): string | null => /\d+(?:\.\d+)+|\d+/.exec(text)?.[0] ?? null
const read = (server: Machine, path: string): string => { try { return readFileSync(server.at(path), "utf8") } catch { return "" } }

/** A rented server often starts without the lists that apt-get looks in. */
const bring = (what: string): string => `sudo apt-get update && sudo apt-get install ${what}`

async function system(server: Machine): Promise<CheckLine> {
  const said = Object.fromEntries(read(server, "/etc/os-release").split("\n").map((one) => { const [key = "", value = ""] = one.split("=", 2); return [key, value.replace(/^"|"$/g, "")] })) as Record<string, string | undefined>
  const { ID: id, VERSION_ID: version, PRETTY_NAME: name } = said
  return line("System", "Debian 13 or Ubuntu 24.04", { ok: (id === "debian" && version === "13") || (id === "ubuntu" && version === "24.04"), found: name ?? "not known" })
}

async function processor(server: Machine): Promise<CheckLine> {
  const { out } = await server.look(["uname", "-m"])
  return line("Processor", "x64 or arm64", { ok: ["x86_64", "aarch64", "arm64"].includes(out), found: out || "not known" })
}

async function systemd(server: Machine): Promise<CheckLine> {
  const { code, out } = await server.look(["systemctl", "--version"]), version = Number(versionIn(out) ?? 0), runs = existsSync(server.at("/run/systemd/system"))
  return line("systemd", `${SYSTEMD} or newer, and it runs this server`, { ok: code === 0 && runs && version >= SYSTEMD, found: code !== 0 ? "not here" : `${version}${runs ? "" : ", but it does not run this server"}` })
}

async function git(server: Machine): Promise<CheckLine> {
  const { code, out } = await server.look(["git", "--version"]), version = code === 0 ? versionIn(out) : null
  return line("git", "2.40 or newer", { ok: version !== null && compare(version, GIT) >= 0, found: version ?? "not installed", fix: bring("git") })
}

async function docker(server: Machine): Promise<CheckLine> {
  const { code, out } = await server.look(["docker", "version", "--format", "{{.Server.Version}}"]), version = code === 0 ? versionIn(out) : null, needs = `${DOCKER} or newer, and it runs`
  if (code === 127) return line("Docker", needs, { ok: false, found: "not installed", fix: bring("docker.io") })
  if (code === SILENT) return line("Docker", needs, { ok: false, found: "it runs and does not answer", fix: "sudo systemctl restart docker" })
  if (!version) return line("Docker", needs, { ok: false, found: "installed, but it does not run", fix: "sudo systemctl enable --now docker" })
  return line("Docker", needs, { ok: Number(version.split(".")[0]) >= DOCKER, found: version, fix: bring("docker.io") })
}

async function ssh(server: Machine): Promise<CheckLine> {
  const keys = await serverKeys(server)
  return line("SSH server", "one with a key, because the app comes in over SSH", { ok: keys.length > 0, found: keys.length ? keys.map(({ type }) => type).join(", ") : "none", fix: bring("openssh-server") })
}

export const memoryOf = (server: Machine): number => Math.floor(Number(/^MemTotal:\s+(\d+) kB$/m.exec(read(server, "/proc/meminfo"))?.[1] ?? 0) / 1024)
async function memory(server: Machine): Promise<CheckLine> {
  const mb = memoryOf(server)
  return line("Memory", "4 GB or more", { ok: mb >= MEMORY_MB, found: mb ? gigabytes(mb) : "not known" })
}

/** The data and Docker's images are often on one disk. The fuller of the two counts. */
async function disk(server: Machine): Promise<CheckLine> {
  const { code, out } = await server.look(["docker", "info", "--format", "{{.DockerRootDir}}"]), places = [server.at("/var/lib"), ...(code === 0 && out.startsWith("/") ? [server.at(out)] : [])]
  const found = (await Promise.all(places.map((place) => diskOf(server, place)))).flatMap((one) => one ?? []).sort((a, b) => a.freeMb - b.freeMb)[0]
  return line("Disk", `${gigabytes(DISK_MB)} free, and more than 15% of it`, { ok: found !== undefined && found.freeMb >= DISK_MB && found.freeMb > found.totalMb * 0.15, found: found ? `${gigabytes(found.freeMb)} free of ${gigabytes(found.totalMb)}` : "not known", fix: "sudo du -xh --max-depth=2 / | sort -h | tail" })
}

async function browser(where: Places): Promise<CheckLine> {
  let found = false
  try { found = readdirSync(join(where.data, "home/.cache/ms-playwright")).some((name) => /^chromium-\d+$/.test(name)) } catch { /* None yet. */ }
  return line("Browser", "only to try a web product as a visitor would. Everything else works without it", { ok: found, found: found ? "here" : "none" }, false)
}
