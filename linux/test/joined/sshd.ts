// Copies of this computer's own sshd, run by the ordinary user on 127.0.0.1. This is not Remote Login: nothing of the system is used or changed.
// One made-up key may log in, with nothing else. A login gets no terminal and no forwarding, and can start nothing but the bridge of the test's factories.

import { chmodSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { userInfo } from "node:os"
import { join } from "node:path"
import { SERVER_COMMAND } from "../../src/contract"

const SSHD = "/usr/sbin/sshd"
type Running = { process: Bun.Subprocess; port: number }

const run = (...words: string[]) => { const { exitCode, stderr } = Bun.spawnSync(words); if (exitCode) throw new Error(`${words[0]}: ${stderr}`) }
/** Every process below these, from the outside in. */
export function below(pids: number[]): number[] {
  const all = Bun.spawnSync(["/bin/ps", "-axo", "pid=,ppid="]).stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number])
  const found: number[] = []
  for (let next = pids; next.length; found.push(...next)) next = all.filter(([, parent]) => next.includes(parent)).map(([pid]) => pid)
  return found
}
const signal = (pids: number[], how: NodeJS.Signals) => { for (const pid of pids) try { process.kill(pid, how) } catch { /* It went by itself. */ } }
const freePort = () => new Promise<number>((done) => { const one = createServer().listen(0, "127.0.0.1", () => { const { port } = one.address() as { port: number }; one.close(() => done(port)) }) })

export class Servers {
  private running = new Map<string, Running>()
  constructor(private folder: string) {}
  private at = (name: string) => join(this.folder, name)

  /** Made up when it is first asked for. */
  key(name: string, type = "ed25519"): string {
    if (!existsSync(this.at(name))) run("/usr/bin/ssh-keygen", "-q", "-t", type, "-N", "", "-C", "made up", "-f", this.at(name))
    return this.at(name)
  }

  /** What a login may start: the bridge of these factories, after what the login prints by itself. */
  onlyBridge(name: string, root: string, shorts: string[], prints = ""): string {
    writeFileSync(this.at(`${name}.prints`), prints)
    const main = join(import.meta.dir, "../bridge/bridge-main.ts"), bridge = `exec '${process.execPath}' '${main}' '${root}'`
    const calls = [["--list"], ...shorts.map((short) => ["--factory", short])].map((words) => `  "${SERVER_COMMAND} bridge ${words.join(" ")}") ${bridge} ${words.join(" ")} ;;`)
    return this.script(`${name}.only`, `cat '${this.at(`${name}.prints`)}'\ncase "$SSH_ORIGINAL_COMMAND" in\n${calls.join("\n")}\n  *) echo "Only the bridge can be started here." >&2; exit 1 ;;\nesac`)
  }
  /** A server on the way: a login there gets a pipe to one other server of this test, and no choice. */
  onlyThrough(name: string, port: number): string {
    return this.script(`${name}.only`, `exec /usr/bin/nc 127.0.0.1 ${port}`)
  }
  private script(name: string, does: string): string {
    writeFileSync(this.at(name), `#!/bin/sh\n# The words of whoever logs in are compared here and never used.\n${does}\n`)
    chmodSync(this.at(name), 0o700)
    return this.at(name)
  }

  /** Starts, or starts again on the same port. `keys` are its own, `person` is the key that may log in, `banner` is shown to everybody who calls. */
  async start(name: string, only: string, keys: string[], person: string, port?: number, banner = ""): Promise<number> {
    port ??= await freePort()
    writeFileSync(this.at(`${name}.lets-in`), readFileSync(`${this.key(person)}.pub`), { mode: 0o600 })
    writeFileSync(this.at(`${name}.banner`), banner)
    writeFileSync(this.at(`${name}.sshd`), [
      `Port ${port}`, "ListenAddress 127.0.0.1", ...keys.map((key) => `HostKey ${this.key(key, key.split("-")[0])}`), "PidFile none",
      `AllowUsers ${userInfo().username}`, `AuthorizedKeysFile ${this.at(`${name}.lets-in`)}`, "AuthenticationMethods publickey", "PubkeyAuthentication yes",
      "PasswordAuthentication no", "KbdInteractiveAuthentication no", "HostbasedAuthentication no", "UsePAM no",
      // The folder of the test is below one that everybody may write in, and is itself private.
      "StrictModes no",
      "DisableForwarding yes", "PermitTTY no", "PermitUserRC no", "PermitUserEnvironment no", `ForceCommand ${only}`, ...(banner ? [`Banner ${this.at(`${name}.banner`)}`] : []),
      // At this level it writes down each way to log in that somebody tries.
      "LogLevel DEBUG1",
    ].join("\n") + "\n")
    const log = openSync(this.at(`${name}.log`), "a")
    const child = Bun.spawn([SSHD, "-D", "-e", "-f", this.at(`${name}.sshd`)], { stdin: "ignore", stdout: "ignore", stderr: log })
    this.running.set(name, { process: child, port })
    for (const end = Date.now() + 5_000; !(await answers(port)); await Bun.sleep(10)) if (child.exitCode !== null || Date.now() > end) throw new Error(`sshd did not start: ${readFileSync(this.at(`${name}.log`), "utf8").slice(-600)}`)
    return port
  }

  /** The processes of those who are logged in. */
  logins = (name: string): number[] => { const one = this.running.get(name); return one ? below([one.process.pid]) : [] }
  /** Cuts or holds up every line to it. The server itself goes on. */
  all = (name: string, how: "SIGKILL" | "SIGSTOP"): number => { const now = this.logins(name); signal(now, how); return now.length }

  /** `lines: false` leaves those who are logged in alone, as a restart of an SSH server does. */
  async stop(name: string, lines = true): Promise<void> {
    const one = this.running.get(name)
    if (!one) return
    const now = lines ? this.logins(name) : []
    one.process.kill("SIGKILL")
    await one.process.exited
    signal(now, "SIGKILL")
    this.running.delete(name)
  }
  async close(): Promise<void> {
    for (const name of [...this.running.keys()]) await this.stop(name)
    // The made-up keys go as well.
    rmSync(this.folder, { recursive: true, force: true })
  }
}

const answers = async (port: number): Promise<boolean> => {
  try { (await Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {} } })).end(); return true } catch { return false }
}
