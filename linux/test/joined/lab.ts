// A whole server on this computer, for a test in another language: factories that server:install has made, the project's service in each, and an sshd in
// front. It takes one JSON object on each line and answers with one. When its input ends, everything it has started ends too.
//   bun lab.ts <a folder for keys, settings and logs>

import { chownSync, cpSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { type CodeShown, type InstallPlan, places } from "../../src/contract"
import { install } from "../../src/install"
import { invite } from "../../src/invite"
import { context } from "../server/context"
import { change, finished, newServer, removeServer, standIn } from "../server/stand-in"
import { below, Servers } from "./sshd"

const folder = process.argv[2]!, servers = new Servers(folder), root = newServer(), only: { [name: string]: string } = {}, ports: { [name: string]: number } = {}
change(root, (now) => { now.service = join(import.meta.dir, "service.ts") })
const home = (short: string) => join(places(short, root).data, "live"), server = () => standIn(root)
const systemctl = async (word: string, short: string) => { const { code, err } = await server().look(["systemctl", word, places(short, root).service]); if (code) throw new Error(err) }
const shown = async (made: Promise<{ code?: number; data: object }>, said: () => string): Promise<CodeShown> => {
  const { code = 0, data } = await made
  if (code) throw new Error(said())
  return "shown" in data ? (data as InstallPlan).shown! : (data as CodeShown)
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, "latin1") : ""), heard = (short: string) => read(join(root, `heard-${short}.jsonl`))

const does: { [word: string]: (of: { short: string; name: string; keys: string[]; person?: string; shorts?: string[]; to?: string; prints?: string; banner?: string; how: "SIGKILL" | "SIGSTOP"; lines?: boolean; path?: string; words?: string }) => unknown } = {
  async install({ short, name }) {
    const person = context({ yes: true, factory: short, options: { name, zone: "Europe/Amsterdam", memory: "2" } })
    const code = await shown(install(server, () => finished(root)).run(person), person.said)
    // The stand-in only remembers who was given what. The bridge looks at the folder itself, and this login is in this group.
    chownSync(places(short, root).settings, process.getuid!(), process.getgid!())
    return code
  },
  invite({ short }) { const person = context({ factory: short }); return shown(invite(server).run(person), person.said) },
  start: ({ short }) => systemctl("start", short),
  stop: ({ short }) => systemctl("stop", short),
  /** Gone at once, as after a power cut. What stands in for systemd starts it again. */
  crash({ short }) { const [pid] = below([JSON.parse(readFileSync(join(root, `unit-${short}.json`), "utf8")).pid]); process.kill(pid!, "SIGKILL") },
  /** Each of the two factories answers where the other one should. */
  swap() {
    const [one, two] = ["one", "two"].map((short) => join(places(short, root).run, "door.sock")) as [string, string]
    renameSync(one, `${one}.away`); renameSync(two, one); renameSync(`${one}.away`, two)
  },
  /** An sshd called `name` with these keys. `shorts`: the bridge to these factories is behind it. `to`: another server is. */
  async listen({ name, keys, person = "person", shorts, to, prints, banner }) {
    if (shorts) only[name] = servers.onlyBridge(name, root, shorts, prints)
    if (to) only[name] = servers.onlyThrough(name, ports[to]!)
    ports[name] = await servers.start(name, only[name]!, keys, person, ports[name], banner)
    // The keys that server:install and server:invite print are read from here.
    if (shorts) { rmSync(join(root, "etc/ssh"), { recursive: true }); for (const key of keys) cpSync(join(folder, `${key}.pub`), join(root, `etc/ssh/ssh_host_${key}_key.pub`)) }
    return { port: ports[name] }
  },
  hush: ({ name, lines }) => servers.stop(name, lines),
  lines: ({ name, how }) => ({ processes: servers.all(name, how) }),
  logins: ({ name }) => ({ pids: servers.logins(name) }),
  /** The next answers to this path stop halfway. Without a path they come whole again. */
  half({ short, path }) { for (const file of ["half", "halfway"]) rmSync(join(home(short), file), { force: true }); if (path) writeFileSync(join(home(short), "half"), path) },
  halfway: ({ short }) => ({ yes: existsSync(join(home(short), "halfway")) }),
  /** Every call that this factory was ever sent. */
  heard: ({ short }) => ({ lines: heard(short).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) }),
  /** Whether these words ever came to this factory, or are in its record. */
  has: ({ short, words }) => ({ yes: [heard(short), ...["control.db", "control.db-wal"].map((file) => read(join(home(short), file)))].some((all) => all.includes(words!)) }),
}

try {
  for await (const line of createInterface({ input: process.stdin })) {
    const { do: word, ...of } = JSON.parse(line)
    try { console.log(JSON.stringify((await does[word]!(of)) ?? {})) } catch (error) { console.log(JSON.stringify({ error: String(error) })) }
  }
} finally {
  await servers.close()
  await removeServer(root)
}
