// `server:uninstall`: takes a factory off this server again, its services and its program. What was made in it stays, unless the administrator asks
// for that to go as well and types the factory's short name. As with the installation, each step looks at the server itself, so it can be run again
// after any interruption, and on a setup that never finished.

import { existsSync, lstatSync, readdirSync, readlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { poolOf } from "../../server/src/engines/index"
import { readManifest } from "./backup/manifest"
import { agreed, typed } from "./commands/ask"
import { entry, Stop } from "./commands/entry"
import { isOff, removedNote } from "./commands/factories"
import { alone, aloneOnServer } from "./commands/lock"
import type { Machine } from "./commands/machine"
import { unitOf } from "./commands/service"
import { secretNames } from "./commands/settings"
import { settleFirst } from "./commands/settle"
import { FACTORY_NAME, places, type Places, SERVER_COMMAND, type ServerContext } from "./contract"
import type { Step } from "./install/steps"
import { looksFor, serviceFiles, startsWithMachine } from "./unit"

export const uninstall = (makeServer: () => Machine) => entry({
  name: "server:uninstall", takes: "", about: "Take a factory off this server",
  more: "It shows what it will take away and asks once. The service and the program go. The data, the backups and the secrets stay, and it says where they are. With --delete-data they go too, after you type the factory's short name. Run it again when it was interrupted.",
  options: { "delete-data": { about: "Also delete the data, the backups and the secrets of the factory, for good" } },
  examples: ["sudo daychain server:uninstall", "sudo daychain server:uninstall --factory acme --delete-data"],
}, makeServer, async (context, server) => {
  const { terminal, flags } = context, drop = context.options["delete-data"] === true
  const short = which(context, server), where = short === null ? null : places(short, server.root)
  const there = where ? valuable(where, short!) : [], keeps = drop || !there.length ? [] : [...there, `The user ${where!.user}, which owns the data.`]
  const all = steps(server, where, keeps.length > 0), open: Step[] = []
  for (const step of all) if (!(await step.done())) open.push(step)
  const data = { factory: short, will: open.map(({ will }) => will), keeps, done: false }

  if (!open.length) {
    terminal.say(keeps.length ? `\nThe factory "${short}" is taken off this server already.` : "\nThere is nothing of Daychain to take away on this server.")
    if (keeps.length) sayKept(terminal, server, short!, keeps)
    return { data: { ...data, done: true } }
  }
  terminal.say(short === null ? "\nThis takes away what Daychain left on this server:" : `\nThis takes the factory "${short}" off this server:`)
  data.will.forEach((line, i) => terminal.say(`${i + 1}. ${line}`, 4))
  if (keeps.length) say(terminal, "It keeps:", keeps)
  if (drop && there.length) say(terminal, "All of this is deleted, and it cannot be undone:", there)

  if (drop && where) {
    // Neither --yes nor a program says this for a person.
    if (!terminal.interactive) {
      terminal.say("\nNothing was changed. Only a person deletes data: at a terminal, where they type the short name of the factory.")
      return { code: 3, data }
    }
    if (await typed(terminal, `Type ${short} to delete it, or anything else to stop`) !== short) {
      terminal.say("\nNothing was changed.")
      return { code: 1, data }
    }
  } else if (!flags.yes && !(terminal.interactive && await agreed(terminal, "Go ahead?"))) {
    terminal.say(terminal.interactive ? "\nNothing was changed." : "\nNothing was changed. Add --yes to go ahead.")
    return { code: terminal.interactive ? 1 : 3, data }
  }
  terminal.say()

  const work = async (): Promise<void> => {
    // An update or a restore that broke off is ended first, so that the data which stays is whole.
    if (where && keeps.length) await settleFirst(server, where, terminal.say)
    for (const step of all) if (!(await step.done())) await step.act()
  }
  const any = places("a", server.root)
  await server.folder(dirname(any.admin), 0o700, "root", "root")
  if (where) await server.folder(where.admin, 0o700, "root", "root")
  await aloneOnServer(any, () => (where ? alone(where, work) : work()))

  if (where && (await computersOf(server, where)) === null) terminal.say(`Docker did not answer, so a sealed computer of this factory may still be there. When it answers: sudo docker volume ls --filter label=dev.daychain.pool=${pool(where)}`)
  terminal.say(short === null ? "\nWhat Daychain left on this server is gone." : `\nThe factory "${short}" is taken off this server.`)
  if (keeps.length) sayKept(terminal, server, short!, keeps)
  return { data: { ...data, done: true } }
})

function say(terminal: ServerContext["terminal"], head: string, lines: string[]): void {
  terminal.say(`\n${head}`)
  for (const line of lines) terminal.say(line, 4)
}

function sayKept(terminal: ServerContext["terminal"], server: Machine, short: string, keeps: string[]): void {
  say(terminal, "This is still on this server:", keeps)
  // With the last factory the command goes too. Then the file that it was installed from does the same.
  const own = existsSync(places(short, server.root).command), command = own ? "sudo daychain" : `sudo ./daychain-linux-${process.arch === "arm64" ? "arm64" : "x64"}`
  terminal.say(`\nTo set the factory up again, with all of that: ${command} server:install --factory ${short}`)
  terminal.say(`To delete it for good: ${command} server:uninstall --factory ${short} --delete-data`)
  if (!own) terminal.say("The daychain command is gone with the program, so type these with the Daychain file that you installed from.")
}

// ── Which factory ──

/** The one that --factory names, or the only one that is set up, or the only one of which something is left. Null: there is none. */
function which(context: ServerContext, server: Machine): string | null {
  const { factory } = context.flags, all = traces(server), on = all.filter(short => !isOff(server, short))
  if (factory !== undefined) {
    if (!FACTORY_NAME.test(factory) || (all.length && !all.includes(factory))) throw new Stop(`There is no factory "${factory}" on this server.${all.length ? ` There is ${all.join(", ")}.` : ""}`, 2)
    return factory
  }
  const meant = on.length ? on : all
  if (meant.length > 1) throw new Stop(`${on.length ? `There are ${meant.length} factories on this server` : `This server has the data of ${meant.length} factories that were taken off`}: ${meant.join(", ")}. Say which one with --factory <name>.`, 2)
  return meant[0] ?? null
}

const foldersIn = (folder: string): string[] => { try { return readdirSync(folder, { withFileTypes: true }).flatMap(item => (item.isDirectory() && FACTORY_NAME.test(item.name) ? [item.name] : [])) } catch { return [] } }
const isEmpty = (folder: string): boolean => { try { return readdirSync(folder).length === 0 } catch { return false } }

/** Every factory of which something is here, also one of which the setup or the removal broke off. */
function traces(server: Machine): string[] {
  const any = places("a", server.root)
  const folders = [any.settings, any.admin, any.data, any.program].flatMap(path => foldersIn(dirname(path)))
  // A folder of backups with only copies of other factories is theirs.
  const backups = foldersIn(dirname(any.backups)).filter(short => isEmpty(places(short, server.root).backups) || ownBackups(places(short, server.root), short).length > 0)
  // "bin" is where the command of the server lies, beside the factories.
  return [...new Set([...folders, ...backups])].filter(short => short !== "bin").sort()
}

// ── What is worth keeping ──

/** What in the folder of its backups is its own. Copies of other factories can lie on the same disk. */
function ownBackups(where: Places, short: string): string[] {
  let names: string[]
  try { names = readdirSync(where.backups) } catch { return [] }
  return names.filter(name => {
    try { const { factory } = readManifest(join(where.backups, name)); return factory === undefined || factory === short } catch { return true }
  })
}

/** Whether a file is in it. Links are not followed, and what cannot be read counts. */
function holdsFiles(folder: string): boolean {
  let items
  try { items = readdirSync(folder, { withFileTypes: true }) } catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT" }
  return items.some(item => (item.isDirectory() ? holdsFiles(join(folder, item.name)) : item.isFile()))
}

/** What a person would miss, in words. */
function valuable(where: Places, short: string): string[] {
  const backups = ownBackups(where, short).length, secrets = secretNames(where)
  const found = [
    ...(holdsFiles(where.data) ? [`Its data, with the record, the conversations, the projects and the sign-ins of model programs: ${where.data}`] : []),
    ...(backups ? [`${backups} ${backups === 1 ? "backup" : "backups"}: ${where.backups}`] : []),
    ...(secrets.length ? [`The secrets ${secrets.join(", ")}: ${join(where.settings, "secrets")}`] : []),
  ]
  // The key alone is worth nothing: it opens what lies in the data and in the backups.
  return found.length && existsSync(where.vaultKey) ? [...found, `The key of its vault, without which what the vault holds cannot be read: ${where.vaultKey}`] : found
}

// ── The steps ──

function steps(server: Machine, where: Places | null, keeping: boolean): Step[] {
  const short = where && where.user.slice("daychain-".length)
  // What factories share goes with the last one that is set up.
  const others = traces(server).filter(other => other !== short && !isOff(server, other))
  return [
    ...(where ? [
      stopService(server, where, short!), removeComputers(server, where), removeProgram(server, where), removeCard(server, where, keeping),
      ...(keeping ? [] : [removeData(server, where, short!), removeUser(server, where), removeAdmin(server, where)]),
    ] : []),
    ...(others.length ? [] : [removeShared(server)]),
    removeEmpty(server),
  ]
}

function stopService(server: Machine, where: Places, short: string): Step {
  const names = startsWithMachine(short), asked = [looksFor(short), `daychain-asked@${short}.service`]
  const running = async (): Promise<boolean> => ["running", "starting"].includes((await unitOf(server, where)).is)
  return {
    will: "Stop the factory and take its service off this server. A step that runs gets up to five minutes to end.",
    async done() {
      // Without the file of the service nothing of it can be loaded or start with the server.
      if (!existsSync(server.at(serviceFiles[0].path))) return true
      const { out } = await server.look(["systemctl", "is-enabled", ...names]), path = await server.look(["systemctl", "show", "--property", "ActiveState", looksFor(short)])
      return !out.split("\n").includes("enabled") && !path.out.includes("ActiveState=active") && !(await running())
    },
    async act() {
      // First what would start something again.
      await server.change(["systemctl", "stop", ...asked]).catch(() => {})
      await server.change(["systemctl", "disable", "--now", ...names])
      // For one that had failed. systemd says no when there is nothing to forget.
      await server.change(["systemctl", "reset-failed", where.service]).catch(() => {})
      if (await running()) throw new Stop(`The factory does not stop. See why with: sudo systemctl status ${where.service}`)
    },
  }
}

const pool = (where: Places): string => poolOf(join(where.data, "live"))

/** The sealed computers of this factory by the names of their disks. Null: Docker is there and does not answer. */
async function computersOf(server: Machine, where: Places): Promise<string[] | null> {
  const found: string[] = []
  for (const label of ["dev.daychain.pool", "dev.daychain.waits"]) {
    const { code, out } = await server.look(["docker", "volume", "ls", "--filter", `label=${label}=${pool(where)}`, "--format", "{{.Name}}"])
    if (code === 127) return []
    if (code !== 0) return null
    found.push(...out.split("\n").filter(Boolean))
  }
  return found
}

function removeComputers(server: Machine, where: Places): Step {
  return {
    will: "Remove the sealed computers that it left in Docker.",
    async done() { return !(await computersOf(server, where))?.length },
    async act() {
      for (const name of (await computersOf(server, where)) ?? []) {
        // Only a computer has containers. What waits for room is a volume alone.
        if (/^daychain-[0-9a-f]{12}$/.test(name)) await server.change(["docker", "rm", "--force", "--volumes", name, `${name}-disk`, `${name}-copy`]).catch((error: Error) => { if (!/no such/i.test(error.message)) throw error })
        await server.change(["docker", "volume", "rm", "--force", name])
      }
    },
  }
}

function removeProgram(server: Machine, where: Places): Step {
  // With the service goes the file that hands the key of the vault to it. The key itself belongs to the data.
  const paths = [where.program, join(where.admin, "way-back.json"), where.run, where.keyDropIn], dropIns = dirname(where.keyDropIn)
  return {
    will: `Delete its program, in ${where.program}.`,
    async done() { return !paths.some(path => existsSync(path)) && !isEmpty(dropIns) },
    async act() {
      for (const path of paths) if (existsSync(path)) await server.remove(path)
      if (isEmpty(dropIns)) await server.change(["rmdir", dropIns])
    },
  }
}

/** The card is what apps and commands find it by. Unless a secret or the key of the vault is to stay, its whole folder of settings goes. */
function removeCard(server: Machine, where: Places, keeping: boolean): Step {
  const goes = (): string => (keeping && (secretNames(where).length || existsSync(where.vaultKey)) ? where.card : where.settings)
  return {
    will: existsSync(where.card) ? "Take it off the list of this server, so that no app and no command finds it." : `Delete what is left of its settings, in ${where.settings}.`,
    async done() { return !existsSync(goes()) && (!keeping || existsSync(removedNote(where))) },
    async act() {
      // Noted first: without its card and without this note it would look like a setup that broke off.
      if (keeping) server.write(removedNote(where), "Taken off with server:uninstall. The data of this factory stays.\n", 0o600)
      if (existsSync(goes())) await server.remove(goes())
    },
  }
}

function removeData(server: Machine, where: Places, short: string): Step {
  return {
    will: "Delete its folders for data and backups.",
    async done() { return !existsSync(where.data) && !isEmpty(where.backups) && !ownBackups(where, short).length },
    async act() {
      if (existsSync(where.data)) await server.remove(where.data)
      for (const name of ownBackups(where, short)) await server.remove(join(where.backups, name))
      if (isEmpty(where.backups)) await server.change(["rmdir", where.backups])
    },
  }
}

function removeUser(server: Machine, where: Places): Step {
  const { user } = where, home = join(where.data, "home")
  /** Null when there is no such user. False: it is not one that Daychain made, and it is left alone. */
  const ours = async (): Promise<boolean | null> => { const { code, out } = await server.look(["getent", "passwd", user]); return code === 0 ? out.split(":")[5] === home : null }
  const group = async (): Promise<boolean> => (await server.look(["getent", "group", user])).code === 0
  return {
    will: `Delete the user ${user}.`,
    async done() { const is = await ours(); return is === false || (is === null && !(await group())) },
    async act() {
      if (await ours()) await server.change(["userdel", user])
      // The group stays with its user when a login is in it.
      if (await group()) await server.change(["groupdel", user])
    },
  }
}

function removeAdmin(server: Machine, where: Places): Step {
  return {
    will: "Delete what was chosen at its setup.",
    async done() { return !existsSync(where.admin) },
    async act() { await server.remove(where.admin) },
  }
}

function removeShared(server: Machine): Step {
  const any = places("a", server.root), files = serviceFiles.map(({ path }) => server.at(path)), command = dirname(any.command)
  // A link of somebody else at that place is not ours to take.
  const linked = (): boolean => (lstatSync(any.onPath, { throwIfNoEntry: false })?.isSymbolicLink() ?? false) && readlinkSync(any.onPath) === SERVER_COMMAND
  return {
    will: "Delete the daychain command and the service files. No other factory of this server uses them.",
    async done() { return !files.some(path => existsSync(path)) && !existsSync(command) && !linked() },
    async act() {
      for (const path of files) if (existsSync(path)) await server.remove(path)
      await server.change(["systemctl", "daemon-reload"])
      if (linked()) await server.remove(any.onPath)
      if (existsSync(command)) await server.remove(command)
    },
  }
}

/** The folders that hold those of the factories, when nothing is left in them. */
function removeEmpty(server: Machine): Step {
  const lock = "install.lock", folders = ["/opt/daychain", "/etc/daychain", "/var/lib/daychain", "/var/backups/daychain", "/run/daychain", "/var/lib/daychain-admin"].map(path => server.at(path))
  const empty = (folder: string): boolean => { try { return readdirSync(folder).every(name => name === lock) } catch { return false } }
  return {
    will: "Delete the empty folders that Daychain made.",
    async done() { return !folders.some(empty) },
    async act() {
      for (const folder of folders.filter(empty)) {
        if (existsSync(join(folder, lock))) await server.remove(join(folder, lock))
        await server.change(["rmdir", folder])
      }
    },
  }
}
