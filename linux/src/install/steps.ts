// The steps of an installation, in order. Each one can say whether it is done, by looking at the server itself and not at a list of its own,
// so an installation that was interrupted anywhere goes on where it was.

import { randomBytes } from "node:crypto"
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { compare } from "../../../factory/src/versions"
import { readCard } from "../bridge/door"
import { gigabytes } from "../commands/disk"
import { Stop } from "../commands/entry"
import type { Machine } from "../commands/machine"
import { restartGently, stateOf, unitOf, untilItAnswers } from "../commands/service"
import { asUser, holds, readSettings, settingsFor, writeSettings } from "../commands/settings"
import { places, type Places, SERVER_COMMAND, type ServerCard } from "../contract"
import { keyDropIn, looksFor, serviceFiles, startsWithMachine } from "../unit"
import { type Choices, type Kept, keptIn, readKept } from "./choices"

export type Step = { /** In words for the plan. */ will: string; done(): Promise<boolean>; act(): Promise<void> }
/** The finished program that is being installed. */
export type Program = { file: string; version: string }
type Tell = (text: string) => void

export function steps(server: Machine, short: string, choices: Choices, program: Program, tell: Tell): Step[] {
  const where = places(short, server.root), { user, service } = where
  return [bringProgram(server, where, program), makeUser(server, where), makeFolders(server, where), giveSettings(server, where, short, choices), giveVaultKey(server, where, choices), addService(server, short), startService(server, where, tell), ...(choices.login === "root" ? [] : [allowLogin(server, user, choices.login)])].map((step) => ({ ...step, will: step.will.replace("{service}", service) }))
}

export const keep = (server: Machine, where: Places, kept: Kept): void => server.write(keptIn(where), `${JSON.stringify(kept, null, 2)}\n`, 0o600)

async function versionOf(server: Machine, file: string): Promise<string | null> {
  if (!existsSync(file)) return null
  try { return (JSON.parse((await server.look([file, "--version", "--json"])).out) as { data: { version: string } }).data.version } catch { return null }
}

function bringProgram(server: Machine, where: Places, program: Program): Step {
  const own = join(where.program, "versions", program.version, "daychain"), current = join(where.program, "current")
  const linked = (): boolean => {
    const there = lstatSync(where.onPath, { throwIfNoEntry: false })
    if (there && !there.isSymbolicLink()) throw new Stop("There is another program at /usr/local/bin/daychain, which Daychain did not put there. Move it away first.", 1)
    return there !== undefined && readlinkSync(where.onPath) === SERVER_COMMAND
  }
  return {
    will: `Put Daychain ${program.version} in /opt/daychain, with a link in /usr/local/bin.`,
    async done() {
      const shared = await versionOf(server, where.command)
      if (shared && compare(shared, program.version) > 0) throw new Stop(`This server has Daychain ${shared} already, which is newer than this file. Use that one: sudo /opt/daychain/bin/daychain server:install`, 2)
      return shared === program.version && existsSync(join(current, "daychain")) && linked()
    },
    async act() {
      for (const folder of [dirname(dirname(where.command)), dirname(where.command), where.program, dirname(dirname(own)), dirname(own)]) await server.folder(folder, 0o755, "root", "root")
      // A factory that runs another version already keeps it: only server:update changes that.
      if (!existsSync(join(current, "daychain"))) {
        if (!existsSync(own)) server.copy(program.file, own, 0o755)
        server.link(current, `versions/${program.version}`)
      }
      if (await versionOf(server, where.command) !== program.version) server.copy(program.file, where.command, 0o755)
      if (!linked()) server.link(where.onPath, SERVER_COMMAND)
    },
  }
}

function makeUser(server: Machine, where: Places): Step {
  const { user } = where, home = join(where.data, "home"), missing = async (kind: "passwd" | "group") => (await server.look(["getent", kind, user])).code !== 0
  return {
    will: `Make a user ${user} that runs this factory and nothing else.`,
    async done() {
      const { code, out } = await server.look(["getent", "passwd", user])
      if (code === 0 && out.split(":")[5] !== home) throw new Stop(`There is a user ${user} on this server that Daychain did not make. Choose another short name: --factory <name>.`, 2)
      return code === 0
    },
    async act() {
      if (await missing("group")) await server.change(["groupadd", "--system", user])
      await server.change(["useradd", "--system", "--gid", user, "--no-create-home", "--home-dir", home, "--shell", "/usr/sbin/nologin", user])
    },
  }
}

function makeFolders(server: Machine, where: Places): Step {
  const { user } = where, live = join(where.data, "live")
  const folders: [path: string, mode: number, user: string, group: string][] = [
    [dirname(where.settings), 0o755, "root", "root"],
    // Its group tells the bridge which logins may know of this factory.
    [where.settings, 0o755, "root", user],
    [join(where.settings, "secrets"), 0o700, "root", "root"],
    [dirname(where.data), 0o755, "root", "root"],
    [where.data, 0o700, user, user],
    [dirname(where.backups), 0o700, "root", "root"],
    [where.backups, 0o700, "root", "root"],
  ]
  return {
    will: `Make folders for its settings (${server.at("/etc/daychain")}), its data (${server.at("/var/lib/daychain")}) and its backups (${server.at("/var/backups/daychain")}).`,
    async done() {
      const { code, out } = await server.look(["stat", "-c", "%U:%G %a", ...folders.map(([path]) => path)])
      return code === 0 && out === folders.map(([, mode, owner, group]) => `${owner}:${group} ${mode.toString(8)}`).join("\n") && existsSync(live) && existsSync(join(where.data, "home"))
    },
    async act() {
      for (const folder of folders) await server.folder(...folder)
      await asUser(server, where, 'umask 077; mkdir -p "$1/home"; [ -L "$1/live" ] || { mkdir -p "$1/data-1" && ln -s data-1 "$1/live"; }', [where.data])
    },
  }
}

function giveSettings(server: Machine, where: Places, short: string, choices: Choices): Step {
  const wanted = settingsFor(short, choices), card: ServerCard = { v: 1, short, name: choices.name, updating: false }
  return {
    will: `Call it "${choices.name}". Its computers get ${gigabytes(choices.computersMb)} of memory together, and its day, for the daily limit, follows the time zone ${choices.zone}.`,
    async done() { return holds(await readSettings(server, where), wanted) && readCard(short, server.root)?.name === choices.name },
    async act() {
      // Noted before the change: a service that runs already has to read it, also when this is interrupted right after.
      if (!holds(await readSettings(server, where), wanted)) { keep(server, where, { ...choices, open: true, restart: true }); await writeSettings(server, where, wanted) }
      server.write(where.card, `${JSON.stringify(card)}\n`, 0o644)
    },
  }
}

/** Also for a factory from before: run again, the setup makes both files, and at its next start the vault moves to this key. */
function giveVaultKey(server: Machine, where: Places, choices: Choices): Step {
  return {
    will: "Make the key of its vault of secrets, which only this server can open, and give it to the service.",
    async done() { return existsSync(where.vaultKey) && same(where.keyDropIn, keyDropIn) },
    async act() {
      // Never a second one: the vault may be locked with the first. The key goes to systemd-creds on its input, and is stored only encrypted.
      if (!existsSync(where.vaultKey)) server.write(where.vaultKey, `${await server.change(["systemd-creds", "encrypt", "--with-key=host", "--name=vault.key", "-", "-"], randomBytes(32))}\n`, 0o600)
      keep(server, where, { ...choices, open: true, restart: true })
      await server.folder(dirname(where.keyDropIn), 0o755, "root", "root")
      server.write(where.keyDropIn, keyDropIn, 0o644)
      await server.change(["systemctl", "daemon-reload"])
    },
  }
}

function addService(server: Machine, short: string): Step {
  const names = startsWithMachine(short), files = serviceFiles.map(({ path, text }) => ({ path: server.at(path), text }))
  return {
    will: "Add the service {service}, which starts with this server.",
    async done() {
      if (!files.every(({ path, text }) => same(path, text))) return false
      const { out } = await server.look(["systemctl", "is-enabled", ...names]), { out: stale } = await server.look(["systemctl", "show", "--property", "NeedDaemonReload", "--value", ...names])
      return out.split("\n").every((line) => line === "enabled") && !stale.includes("yes")
    },
    async act() {
      for (const { path, text } of files) if (!same(path, text)) server.write(path, text, 0o644)
      await server.change(["systemctl", "daemon-reload"])
      await server.change(["systemctl", "enable", ...names])
      // It comes along with the service. One that runs already, from before this file was there, is not started again for it.
      await server.change(["systemctl", "start", looksFor(short)])
    },
  }
}
const same = (path: string, text: string): boolean => { try { return lstatSync(path).isFile() && readFileSync(path, "utf8") === text } catch { return false } }

function startService(server: Machine, where: Places, tell: Tell): Step {
  return {
    will: "Start it, and check that it answers.",
    async done() { return !readKept(where)?.restart && (await unitOf(server, where)).is === "running" && (await stateOf(where)) !== null },
    async act() {
      if ((await unitOf(server, where)).is === "running") await restartGently(server, where, tell)
      else {
        await server.change(["systemctl", "reset-failed", where.service])
        // When it fails, the service's own log says more than systemctl does.
        await server.change(["systemctl", "start", where.service]).catch(() => {})
        await untilItAnswers(server, where)
      }
      const kept = readKept(where)
      if (kept?.restart) keep(server, where, { ...kept, restart: false })
    },
  }
}

function allowLogin(server: Machine, group: string, login: string): Step {
  return {
    will: `Let your login ${login} reach it over SSH, by adding ${login} to the group ${group}.`,
    async done() { return (await server.look(["id", "-nG", login])).out.split(/\s+/).includes(group) },
    async act() { await server.change(["usermod", "--append", "--groups", group, login]) },
  }
}
