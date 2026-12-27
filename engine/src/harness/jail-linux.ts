// The fence on Linux: Landlock for files and ports, and a filter on system calls
// for what Landlock leaves open. A program puts both around itself and needs no
// rights for it, so this also works inside the hardened service, and in Ubuntu
// 24.04, where user namespaces are closed. That is why it is not bubblewrap, and
// not a unit of systemd, which only an administrator can start.
//
// Where it is weaker than on macOS: the kernel tells ports apart, not addresses.
// An open port is therefore open on every machine. When the models are not served
// here, names have to be looked up, and then every address can be reached by UDP.

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { release } from "node:os"
import { basename, dirname, join } from "node:path"
import type { Fence } from "./jail.ts"
import script from "./jail-linux.pl" with { type: "text" }

const perl = "/usr/bin/perl"

// What a program needs from the system. In /etc only what has no secrets.
const system = [
  ...["/usr", "/bin", "/sbin", "/lib", "/lib64"],
  ...["alternatives", "ca-certificates", "gai.conf", "group", "host.conf", "hosts", "ld.so.cache", "localtime", "nsswitch.conf", "passwd", "protocols", "resolv.conf", "services", "ssl", "timezone"].map((name) => `/etc/${name}`),
  ...["/sys/devices/system", "/sys/fs/cgroup", "/sys/kernel/mm", "/dev/random", "/dev/urandom", "/dev/zero"],
]

/** What has to stand before a command so that it runs inside the fence. */
export function linuxFence({ dir, own, program, model, tools }: Fence): string[] {
  check()
  const calls = numbers[process.arch as string]
  if (calls === undefined) throw new Error(`Model programs are not started, because the fence around them is not made for this processor (${process.arch}).`)
  const mine = own.flatMap((path) => (existsSync(dirname(path)) ? readdirSync(dirname(path)).filter((name) => name.startsWith(basename(path))).map((name) => join(dirname(path), name)) : []))
  // 53 is where names are looked up when the answer is too long for UDP.
  const ports = new Set([...(tools === null ? [] : [tools]), model.port, ...(model.local ? [] : [53])])
  return [
    ...[perl, "-e", script, String(calls.prctl), filterOf(calls, !model.local)],
    ...[...system, ...facts(), ...program].map((path) => `read=${path}`),
    ...[dir, ...mine, "/dev/null"].map((path) => `write=${path}`),
    ...[...ports].map((port) => `port=${port}`),
    "--",
  ]
}

let checked = false
function check(): void {
  if (checked) return
  if (!existsSync(perl)) throw new Error("Model programs are not started, because the fence that keeps them away from the other files on this machine needs Perl: install the package perl-base.")
  const version = Number(Bun.spawnSync([perl, "-e", "print syscall 444, 0, 0, 1"]).stdout.toString())
  if (!(version >= 4)) throw new Error(`Model programs are not started, because this kernel (${release()}) cannot keep them away from the other files on this machine: install Linux 6.7 or newer with Landlock switched on, as Debian 13 and Ubuntu 24.04 have it.`)
  checked = true
}

/**
 * What /proc says about the machine. It also has the command lines of other programs, unless it is mounted to hide them, as it is inside
 * the service: then a fenced program finds only itself and what it started there. Elsewhere it gets itself alone, and the few programs
 * that look themselves up in /proc do not run as its helpers.
 */
function facts(): string[] {
  const mounted = readFileSync("/proc/self/mountinfo", "utf8").split("\n").filter((line) => line.split(" ")[4] === "/proc").at(-1) ?? ""
  if (/\bhidepid=(invisible|ptraceable|2|4)\b/.test(mounted)) return ["/proc"]
  return ["cpuinfo", "filesystems", "loadavg", "meminfo", "stat", "sys", "uptime", "version"].map((name) => `/proc/${name}`)
}

// ── The filter ──────────────────────────────────────────────────────────────

type Calls = { machine: number; prctl: number; socket: number; pair: number; sendto: number; sendmsg: number; sendmmsg: number; rights: number[] }
/** `rights` are the calls that change who may use a file, given its name. */
const numbers: Record<string, Calls> = {
  x64: { machine: 0xc000003e, prctl: 157, socket: 41, pair: 53, sendto: 44, sendmsg: 46, sendmmsg: 307, rights: [90, 268, 452, 188, 189, 463] },
  arm64: { machine: 0xc00000b7, prctl: 167, socket: 198, pair: 199, sendto: 206, sendmsg: 211, sendmmsg: 269, rights: [53, 452, 5, 6, 463] },
}
const ioUring = 425

type Step = [code: number, yes: number, no: number, value: number]
const load = (at: number): Step => [0x20, 0, 0, at]
const argument = (index: number) => load(16 + 8 * index)
const kind: Step = [0x54, 0, 0, 0xf]
const answer = (value: number): Step => [0x06, 0, 0, value]
const yes = answer(0x7fff0000), pretend = answer(0x00050000), no = answer(0x00050000 | 13)
/** Runs the steps when the loaded value is one of these. */
const when = (values: number[], steps: Step[]): Step[] => [...values.map((value, i): Step => [0x15, values.length - 1 - i, i === values.length - 1 ? steps.length : 0, value]), ...steps]
/** Refuses data that goes out together with the request to connect, which Landlock does not see. */
const early: Step[] = [[0x45, 0, 1, 0x20000000], no, yes]

/**
 * Landlock knows nothing of UDP, of other protocols and of sockets that are files, and the socket of Docker is one of those. So a program
 * gets TCP, UDP only to look up names, and pairs of sockets to talk to what it starts. The rest is refused, also through io_uring.
 */
function filterOf(calls: Calls, names: boolean): string {
  const steps: Step[] = [
    ...[load(4), ...when([calls.machine], [[0x05, 0, 0, 1]]), no],
    // The second set of numbers that x64 has.
    ...[load(0), [0x35, 0, 1, 0x40000000] as Step, no],
    ...when(calls.rights, [pretend]),
    ...when([ioUring], [no]),
    ...when([calls.socket], [
      argument(0),
      ...when([2, 10], [
        argument(1), kind,
        ...when([1], [argument(2), ...when([0, 6], [yes]), no]),
        ...(names ? when([2], [argument(2), ...when([0, 17], [yes]), no]) : []),
        no,
      ]),
      // Asks the kernel which addresses this machine has.
      ...when([16], [argument(2), ...when([0], [yes])]),
      no,
    ]),
    ...when([calls.pair], [argument(1), kind, ...when([1, 5], [yes]), no]),
    ...when([calls.sendto, calls.sendmmsg], [argument(3), ...early]),
    ...when([calls.sendmsg], [argument(2), ...early]),
    yes,
  ]
  const bytes = Buffer.alloc(8 * steps.length)
  steps.forEach(([code, yes, no, value], i) => {
    bytes.writeUInt16LE(code, 8 * i)
    bytes.writeUInt8(yes, 8 * i + 2)
    bytes.writeUInt8(no, 8 * i + 3)
    bytes.writeUInt32LE(value, 8 * i + 4)
  })
  return bytes.toString("hex")
}
