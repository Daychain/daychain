// Stands in for a Linux server under a folder on this machine: its programs that make users and services are answered here, and remember what they did.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { type Machine, machine, type Run, runHere, SILENT } from "../../src/commands/machine"
import { onlyOne } from "../../src/update/files"

export type Facts = { git: string | null; docker: string | null; dockerRuns: boolean | "silent"; systemd: string; arch: string; freeMb: number; totalMb: number; hostname: string }
type Known = { facts: Facts; users: Record<string, { home: string; group: string; groups: string[] }>; groups: string[]; owners: Record<string, string>; enabled: string[]; loaded: string | null; asked: string[]; /** The file that is run as the service, when it is not service.ts. */ service?: string; /** The sealed computers that Docker has: each volume with its labels. */ volumes?: Record<string, Record<string, string>> }

const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMlA8KmlWmywOM+teKhxaW3Z1By/Tkh43i26GTAMC62W"
const file = (root: string) => join(root, "known.json")
export const known = (root: string): Known => JSON.parse(readFileSync(file(root), "utf8"))
const remember = (root: string, now: Known) => { writeFileSync(`${file(root)}.next`, JSON.stringify(now)); renameSync(`${file(root)}.next`, file(root)) }
export const change = (root: string, how: (now: Known) => void) => {
  const lock = onlyOne(join(root, "known.lock"), new Error("The stand-in is busy."), 5_000)
  try { const now = known(root); how(now); remember(root, now) } finally { lock.release() }
}

export function newServer(facts: Partial<Facts> = {}, memoryKb = 8_000_000): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dc-"))), put = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text) }
  put("etc/os-release", 'PRETTY_NAME="Debian GNU/Linux 13 (trixie)"\nID=debian\nVERSION_ID="13"\n')
  put("proc/meminfo", `MemTotal:       ${memoryKb} kB\n`)
  put("etc/ssh/ssh_host_ed25519_key.pub", `${HOST_KEY} root@build-01\n`)
  for (const folder of ["run/systemd/system", "etc/systemd/system", "opt", "usr/local/bin", "var/lib", "var/backups"]) mkdirSync(join(root, folder), { recursive: true })
  symlinkSync("/usr/share/zoneinfo/Etc/UTC", join(root, "etc/localtime"))
  put("daychain", `#!/bin/sh\necho '{"ok":true,"data":{"version":"0.1.0"}}'\n`); chmodSync(join(root, "daychain"), 0o755)
  remember(root, {
    facts: { git: "2.47.3", docker: "26.1.5", dockerRuns: true, systemd: "257", arch: "aarch64", freeMb: 60_000, totalMb: 80_000, hostname: "build-01", ...facts },
    users: { root: { home: "/root", group: "root", groups: [] }, anna: { home: "/home/anna", group: "anna", groups: ["sudo"] } }, groups: ["root", "anna", "sudo", "docker"], owners: {}, enabled: [], loaded: null, asked: [],
  })
  return root
}
export const finished = (root: string, version = "0.1.0") => ({ file: join(root, "daychain"), version })

const units = (root: string) => { const folder = join(root, "etc/systemd/system"); return readdirSync(folder).filter((name) => name.endsWith(".service")).sort().map((name) => readFileSync(join(folder, name), "utf8")).join("\0") }
type Unit = { pid: number; state: string; status: number; restarts: number }
export const unitNow = (root: string, short: string): Unit | null => {
  try {
    const unit = JSON.parse(readFileSync(join(root, `unit-${short}.json`), "utf8")) as Unit
    if (unit.state !== "failed" && unit.state !== "inactive") process.kill(unit.pid, 0)
    return unit
  } catch { return null }
}

export function standIn(root: string, administrator = true): Machine {
  const ok = (out = "") => ({ code: 0, out, err: "" }), no = (err = "", code = 1) => ({ code, out: "", err })
  const run: Run = async (words, input) => {
    const [program = "", ...args] = words, now = known(root), { facts } = now, last = args.at(-1) ?? ""
    const short = /^daychaind@(.+)\.service$/.exec(last)?.[1] ?? /daychaind@(.+?)\.service/.exec(args.join(" "))?.[1] ?? ""
    if (program === "sh" || program.startsWith(root)) return runHere(words, input)
    if (!["getent", "stat", "id", "systemctl"].includes(program) || ["start", "stop", "enable"].includes(args[0]!)) change(root, (at) => at.asked.push(words.join(" ")))
    switch (program) {
      case "uname": return ok(facts.arch)
      case "hostname": return ok(facts.hostname)
      case "sshd": return ok(["port 22", ...readdirSync(join(root, "etc/ssh")).filter((name) => name.endsWith(".pub")).sort().map((name) => `hostkey /etc/ssh/${name.slice(0, -4)}`)].join("\n"))
      case "git": return facts.git ? ok(`git version ${facts.git}`) : no("", 127)
      case "docker": return !facts.docker ? no("", 127) : facts.dockerRuns === "silent" ? no("it did not answer within 20 seconds", SILENT) : !facts.dockerRuns ? no("Cannot connect to the Docker daemon") : args[0] === "volume" ? volume(args, now) : args[0] === "rm" ? ok() : ok(args[0] === "info" ? "/var/lib/docker" : facts.docker)
      case "rm": rmSync(last, { recursive: true, force: true }); change(root, (at) => { for (const path of Object.keys(at.owners)) if (path === relative(root, last) || path.startsWith(`${relative(root, last)}/`)) delete at.owners[path] }); return ok()
      case "rmdir": try { rmdirSync(last) } catch (error) { return no(String(error)) } change(root, (at) => { delete at.owners[relative(root, last)] }); return ok()
      // As the real ones: the group of a user goes with it only when nobody else is in it.
      case "userdel": {
        if (!(last in now.users)) return no(`user ${last} does not exist`, 6)
        change(root, (at) => { delete at.users[last]; if (!Object.values(at.users).some((user) => user.group === last || user.groups.includes(last))) at.groups = at.groups.filter((group) => group !== last) })
        return ok()
      }
      case "groupdel": {
        if (!now.groups.includes(last)) return no(`group ${last} does not exist`, 6)
        if (Object.values(now.users).some((user) => user.group === last)) return no("cannot remove the primary group of a user", 8)
        change(root, (at) => { at.groups = at.groups.filter((group) => group !== last); for (const user of Object.values(at.users)) user.groups = user.groups.filter((group) => group !== last) })
        return ok()
      }
      case "df": return ok(`Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/vda1 ${facts.totalMb * 1024} 0 ${facts.freeMb * 1024} 10% /`)
      case "getent": return (args[0] === "group" ? now.groups.includes(last) : last in now.users) ? ok(args[0] === "group" ? `${last}:x:1:` : `${last}:x:1:1::${now.users[last]!.home}:/bin/sh`) : no("", 2)
      case "groupadd": change(root, (at) => at.groups.push(last)); return ok()
      case "useradd": change(root, (at) => { at.users[last] = { home: args[args.indexOf("--home-dir") + 1]!, group: args[args.indexOf("--gid") + 1]!, groups: [] } }); return ok()
      case "usermod": change(root, (at) => at.users[last]!.groups.push(args[args.indexOf("--groups") + 1]!)); return ok()
      case "id": return last in now.users ? ok([now.users[last]!.group, ...now.users[last]!.groups].join(" ")) : no("no such user")
      case "chown": change(root, (at) => { at.owners[relative(root, last)] = args.at(-2)! }); return ok()
      case "chmod": chmodSync(last, parseInt(args[0]!, 8)); return ok()
      case "stat": { const lines = args.slice(2).map((path) => { try { return `${now.owners[relative(root, path)] ?? "root:root"} ${(statSync(path).mode & 0o7777).toString(8)}` } catch { return null } }); return lines.includes(null) ? no("No such file") : ok(lines.join("\n")) }
      case "journalctl": try { return ok(readFileSync(join(root, "log.jsonl"), "utf8").trim().split("\n").slice(-Number(args[args.indexOf("--lines") + 1])).join("\n")) } catch { return ok() }
      // The real one encrypts with a key of the server. This one only keeps what it was given, to show that it came on its input.
      case "systemd-creds": return args[0] === "encrypt" && input !== undefined ? ok(`standin:${Buffer.from(input).toString("base64")}`) : no(`The stand-in does not know systemd-creds ${args[0]}.`)
      case "systemctl": return systemctl(args, short, now)
      default: return no(`The stand-in does not know ${program}.`, 127)
    }
  }
  function volume([, word, ...args]: string[], now: Known) {
    const volumes = now.volumes ?? {}
    if (word === "rm") { change(root, (at) => { delete at.volumes?.[args.at(-1)!] }); return ok() }
    const [, label = "", value = ""] = /^label=([^=]+)=(.*)$/.exec(args[args.indexOf("--filter") + 1]!) ?? []
    return ok(Object.keys(volumes).filter((name) => volumes[name]![label] === value).join("\n"))
  }
  async function systemctl([word = "", ...args]: string[], short: string, now: Known): Promise<{ code: number; out: string; err: string }> {
    const unit = unitNow(root, short), up = unit !== null && !["failed", "inactive"].includes(unit.state)
    switch (word) {
      case "--version": return ok(`systemd ${now.facts.systemd} (257.9)`)
      case "daemon-reload": change(root, (at) => { at.loaded = units(root) }); return ok()
      case "enable": change(root, (at) => { at.enabled = [...new Set([...at.enabled, ...args])] }); return ok()
      case "is-enabled": return ok(args.map((name) => (now.enabled.includes(name) ? "enabled" : "disabled")).join("\n"))
      case "disable": {
        const names = args.filter((name) => name !== "--now")
        change(root, (at) => { at.enabled = at.enabled.filter((name) => !names.includes(name)) })
        return args.includes("--now") ? systemctl(["stop", ...names], short, now) : ok()
      }
      case "reset-failed": if (unit?.state === "failed") rmSync(join(root, `unit-${short}.json`)); return ok()
      case "show": return args.includes("NeedDaemonReload") ? ok(now.loaded === units(root) ? "no\n\nno" : "yes\n\nyes") : ok(`ActiveState=${unit?.state ?? "inactive"}\nSubState=x\nExecMainStatus=${unit?.status ?? 0}\nNRestarts=${unit?.restarts ?? 0}`)
      case "stop": case "restart": case "start": {
        // Nobody looks into the folder of requests here: test/exchange/asked.test.ts plays that.
        if (args.every(name => name.startsWith("daychain-asked@"))) return ok()
        if (up && word !== "start") { process.kill(unit.pid, "SIGTERM"); while (unitNow(root, short)?.state !== "inactive" && unitNow(root, short)) await Bun.sleep(10) }
        if (word === "stop" || (up && word === "start")) return ok()
        rmSync(join(root, `unit-${short}.json`), { force: true })
        Bun.spawn([process.execPath, join(import.meta.dir, "keeper.ts"), root, short], { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true, env: { PATH: process.env["PATH"]! } }).unref()
        while (!existsSync(join(root, `unit-${short}.json`))) await Bun.sleep(5)
        return ok()
      }
      default: return no(`The stand-in does not know systemctl ${word}.`)
    }
  }
  return machine(root, run, administrator)
}

export async function removeServer(root: string): Promise<void> {
  for (const name of readdirSync(root)) { const short = /^unit-(.+)\.json$/.exec(name)?.[1]; if (short) await standIn(root).look(["systemctl", "stop", `daychaind@${short}.service`]) }
  rmSync(root, { recursive: true, force: true })
}

/** Everything that an installation leaves, without what differs from one time to the next. */
export function result(root: string): string {
  const { users, groups, owners, enabled } = known(root), lines: string[] = []
  const walk = (folder: string) => {
    for (const item of readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(folder, item.name), own = `${owners[path] ?? "-"} ${path}`
      if (item.isSymbolicLink()) lines.push(`${own} -> ${readlinkSync(join(root, path))}`)
      else if (item.isDirectory()) { lines.push(`${own}/ ${(statSync(join(root, path)).mode & 0o7777).toString(8)}`); walk(path) }
      // The key of a vault is another one in every installation, so only that it is there counts.
      else if (item.isFile() && !/record\.json$|\.lock$/.test(item.name)) lines.push(`${own} ${(statSync(join(root, path)).mode & 0o7777).toString(8)} ${item.name.endsWith(".cred") ? "" : Bun.hash(readFileSync(join(root, path), "utf8").replaceAll(root, "")).toString(36)}`)
    }
  }
  for (const folder of ["opt", "etc", "usr", "var"]) walk(folder)
  return [JSON.stringify({ users, groups, enabled }).replaceAll(root, ""), ...lines].join("\n")
}
