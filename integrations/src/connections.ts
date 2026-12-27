// The factories this person knows, and the sign-ins at each of them. The one on this computer is always found and needs no entry. The app keeps a
// list of its own, which is read here and never written.

import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { CLIENT_FILES, PROGRAM_TOKEN, type Client, type Connections, type Id, type KnownFactory, type ProgramFile, type SignIn, type Surface } from "../../api/contract"
import { makeClient } from "../../api/src/client"
import type { ConnectionRecord, Place } from "../../shell/connect/contract/client-contract"
import { clientHome, type Env, homeOf, readPrivate, rootOf, withLock, writePrivate } from "./files"
import { knownServers, openLineIn } from "./lines"
import { factoriesOfServer, serverPlace } from "./on-server"
import { samePlace, whereOf } from "./places"
import { stateFolder, tokenHere } from "./service"
import { sshLine } from "./ssh"
import { Trouble } from "./trouble"

/** Of the factory on this computer. It is the same for ever, so that its sign-ins are found again. */
export const HERE = "c_here" as const
export const HERE_NAME = "home"
type Kept = Omit<KnownFactory, "app">
type Defaults = { v: 1; usual: string | null; folders: Record<string, string> }
export type PersonFile = { v: 1; factory: string; token: string }

/** Nobody is signed in there yet. */
export class NoSignIn extends Trouble {}

export type Desk = Connections & {
  env: Env
  /** What goes wrong when a named one is not there is said in words. */
  need(named: string | null, folder: string): Promise<KnownFactory>
  add(factory: Omit<Kept, "id" | "added">): Promise<KnownFactory>
  change(id: string, how: (factory: Kept) => void): Promise<KnownFactory>
  remove(id: string): Promise<void>
  usual(folder: string): Promise<{ usual: string | null; here: string | null }>
  use(id: string, folder: string | null): Promise<void>
  /** Without a sign-in, for the calls that need none. */
  bare(factory: KnownFactory): Promise<Client>
  signInOf(factory: KnownFactory, as: string | null): SignIn | null
  keep(factory: KnownFactory, as: string | null, token: string, more?: { program: Id; ends: number }): void
  forget(factory: KnownFactory, as: string | null): void
  /** Under which id the factory has this program, or null when it has no sign-in here. */
  programOf(factory: KnownFactory, as: string): Id | null
  /** Every program that has a sign-in at this factory, on this computer. */
  programs(factory: KnownFactory): string[]
}

/** On a Mac and on Linux: where Tauri keeps the folder of an app with this name. */
const appFolder = (env: Env): string => env["DAYCHAIN_APP_FOLDER"] || join(homeOf(env), process.platform === "darwin" ? "Library/Application Support" : ".local/share", "dev.daychain.app")
const PROGRAM = /^[a-z0-9][a-z0-9._-]{0,59}$/i

export const openConnections = (o: { env: Env; surface?: Surface; timeoutMs?: number; ssh?: string; /** For tests: where a server begins. */ server?: string }): Desk => {
  const { env } = o, folder = clientHome(env), at = (...parts: string[]): string => join(folder, ...parts), list = at(CLIENT_FILES.factories), timeoutMs = o.timeoutMs ?? 15_000

  const read = <T>(file: string, otherwise: T): T => {
    const text = readPrivate(file)
    if (text === null) return otherwise
    try { const found = JSON.parse(text) as T & { v: number }; if (found?.v === 1) return found } catch {}
    // An empty list in the place of one that cannot be read would lose every factory at the next change.
    throw new Trouble(`${file} is damaged, or a newer Daychain wrote it. It was not changed.`, "Correct it, or move it away to begin with an empty list.")
  }
  const kept = (): Kept[] => read<{ v: 1; factories: Kept[] }>(list, { v: 1, factories: [] }).factories
  const write = (factories: Kept[]): void => writePrivate(list, `${JSON.stringify({ v: 1, factories }, null, 2)}\n`)
  const defaults = (): Defaults => read<Defaults>(at(CLIENT_FILES.defaults), { v: 1, usual: null, folders: {} })
  const home = (): Kept => ({ id: HERE, name: HERE_NAME, place: { kind: "here", home: stateFolder(env) }, added: 0, off: false, key: null })

  function ofTheApp(): KnownFactory[] {
    let found
    // It may be written at this moment, or not be there. Both mean that there is nothing to take from it now.
    try { found = JSON.parse(readFileSync(join(appFolder(env), "connections.json"), "utf8")) as { v: number; connections: ConnectionRecord[] } } catch { return [] }
    if (found?.v !== 1 || !Array.isArray(found.connections)) return []
    return found.connections.filter(it => /^c_[\w-]{22}$/.test(it?.id) && typeof it.name === "string" && ["here", "ssh", "https"].includes(it.place?.kind)).map(({ id, name, place, added, off, factory }) => ({ id, name, place, added, off, key: factory, app: true }))
  }

  async function all(): Promise<KnownFactory[]> {
    const own = kept(), here = own.find(it => it.id === HERE), rest = own.filter(it => it.id !== HERE)
    // On a server, nobody has a factory of their own unless they made one.
    const server = await factoriesOfServer(o.server), first = server.length && !here && !existsSync(stateFolder(env)) ? [] : [{ ...home(), ...(here ? { name: here.name, off: here.off } : {}) }]
    const mine: KnownFactory[] = [...first, ...server, ...rest].map(it => ({ ...it, app: false }))
    const taken = (name: string): boolean => mine.some(it => it.name.toLowerCase() === name.toLowerCase())
    for (const it of ofTheApp()) if (!mine.some(other => samePlace(other.place, it.place))) mine.push({ ...it, name: taken(it.name) ? `${it.name} (app)` : it.name })
    return mine
  }
  const named = (factories: KnownFactory[], name: string): KnownFactory | null => factories.find(it => it.id === name) ?? factories.find(it => it.name === name) ?? factories.find(it => it.name.toLowerCase() === name.toLowerCase()) ?? null

  async function find(name: string | null, from: string): Promise<KnownFactory | null> {
    const factories = await all()
    if (name !== null) return named(factories, name)
    const { usual, folders } = defaults(), of = folders[rootOf(from)] ?? usual
    // The usual one was removed: then the one on this computer, as if nobody had chosen.
    return (of ? factories.find(it => it.id === of) : undefined) ?? factories[0] ?? null
  }

  const change = async <T>(how: (factories: Kept[]) => T): Promise<T> => withLock(list, () => { const factories = kept(), given = how(factories); write(factories); return given })
  const fileOf = (factory: KnownFactory, as: string | null): string => {
    if (as === null) return at(CLIENT_FILES.people, `${factory.id}.json`)
    if (!PROGRAM.test(as)) throw new Trouble(`${JSON.stringify(as)} cannot be the name of a program.`, "Use letters, digits, dots and dashes.", 2)
    return at(CLIENT_FILES.programs, factory.id, `${as}.json`)
  }
  function signInOf(factory: KnownFactory, as: string | null): SignIn | null {
    const given = env["DAYCHAIN_TOKEN"]?.trim()
    if (given && as === null) return { kind: PROGRAM_TOKEN.test(given) ? "program" : "person", token: given }
    const text = readPrivate(fileOf(factory, as))
    // A machine that is made anew for each run has no files of ours. There the program's sign-in is given with it.
    if (text === null) return as !== null && given && PROGRAM_TOKEN.test(given) ? { kind: "program", token: given } : null
    try { const { token } = JSON.parse(text) as { token?: unknown }; if (typeof token === "string" && token) return { kind: as === null ? "person" : "program", token } } catch {}
    return null
  }
  const lineTo = (factory: KnownFactory) => {
    if (factory.off) throw new Trouble(`The connection to ${factory.name} is switched off.`, `Switch it on with daychain factories:switch ${JSON.stringify(factory.name)} --on`)
    // For a factory from the app's list, the server's key was compared in the app.
    if (factory.app && factory.place.kind === "ssh") return sshLine(factory.place, factory.place.factory, { env, known: join(appFolder(env), "servers"), timeoutMs, ...(o.ssh ? { program: o.ssh } : {}) })
    return openLineIn(env, factory.place, { timeoutMs, ...(o.ssh ? { ssh: o.ssh } : {}) })
  }

  const desk: Desk = {
    env, all, find, signInOf,
    async need(name, from) {
      const found = await find(name, from)
      if (found) return found
      throw new Trouble(name === null ? "No factory is known." : `There is no factory named ${JSON.stringify(name)} in your list.`, `daychain factories:list shows them: ${(await all()).map(it => it.name).join(", ")}.`, 2)
    },
    async client(factory, as) {
      let signIn = signInOf(factory, as), line = null
      // The line first: a factory that is off, or was never there, gets no sign-in. Making one would begin a new state folder.
      if (!signIn && as === null && factory.place.kind === "here" && !serverPlace(factory.place)) { line = await lineTo(factory); signIn = await signInHere(desk, factory) }
      if (!signIn) throw as === null
        ? new NoSignIn(`You are not signed in at ${factory.name}.`, `${serverPlace(factory.place) ? "The administrator gets a code with sudo daychain server:invite, and the app gives one as well. Then" : "Get a code there, then"}: daychain sign-in --at ${JSON.stringify(factory.name)}`)
        : new NoSignIn(`${as} has no sign-in at ${factory.name}.`, `daychain connect ${as} makes one.`)
      return makeClient(line ?? await lineTo(factory), signIn, { surface: o.surface ?? (as === null ? "command" : "agent") })
    },
    async bare(factory) { return makeClient(await lineTo(factory), null, { surface: o.surface ?? "command" }) },
    keep(factory, as, token, more) {
      const file = fileOf(factory, as)
      writePrivate(file, `${JSON.stringify(as === null ? { v: 1, factory: factory.id, token } satisfies PersonFile : { v: 1, factory: factory.id, program: more?.program ?? as, token, ends: more?.ends ?? 0 } satisfies ProgramFile)}\n`)
    },
    forget(factory, as) { rmSync(fileOf(factory, as), { force: true }) },
    programOf(factory, as) { try { const { program } = JSON.parse(readPrivate(fileOf(factory, as)) ?? "null") as ProgramFile; return typeof program === "string" ? program : null } catch { return null } },
    programs(factory) { try { return [...new Bun.Glob("*.json").scanSync(at(CLIENT_FILES.programs, factory.id))].map(file => file.replace(/\.json$/, "")).sort() } catch { return [] } },
    async add(factory) {
      const known = await all(), same = known.find(it => samePlace(it.place, factory.place))
      if (same) return same
      if (named(known, factory.name)) throw new Trouble(`You already have a factory named ${JSON.stringify(factory.name)}.`, "Give this one another name with --name.", 2)
      const made: Kept = { ...factory, id: `c_${randomBytes(16).toString("base64url")}`, added: Date.now() }
      await change(factories => void factories.push(made))
      return { ...made, app: false }
    },
    async change(id, how) {
      const before = (await all()).find(it => it.id === id)!
      return change(factories => {
        let own = factories.find(it => it.id === id)
        if (!own) { if (id !== HERE) throw serverPlace(before.place) ? new Trouble(`${before.name} is found on this server by itself, so there is nothing to change in your list.`, "Its administrator changes it with sudo daychain server:install.") : new Trouble(`${before.name} is in the list of the app.`, "Change it there."); own = home(); factories.push(own) }
        how(own)
        if (!own.name.trim() || own.name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(own.name)) throw new Trouble("That cannot be a name.", "Use one line of at most 120 characters.", 2)
        if (factories.some(it => it !== own && it.name.toLowerCase() === own.name.toLowerCase())) throw new Trouble(`You already have a factory named ${JSON.stringify(own.name)}.`, "Choose another name.", 2)
        return { ...own, app: false }
      })
    },
    async remove(id) {
      await change(factories => { const place = factories.findIndex(it => it.id === id); if (place >= 0) factories.splice(place, 1) })
      rmSync(at(CLIENT_FILES.people, `${id}.json`), { force: true })
      rmSync(at(CLIENT_FILES.programs, id), { recursive: true, force: true })
      await withLock(at(CLIENT_FILES.defaults), () => {
        const now = defaults()
        writePrivate(at(CLIENT_FILES.defaults), `${JSON.stringify({ v: 1, usual: now.usual === id ? null : now.usual, folders: Object.fromEntries(Object.entries(now.folders).filter(([, of]) => of !== id)) }, null, 2)}\n`)
      })
    },
    async usual(from) { const { usual, folders } = defaults(); return { usual, here: folders[rootOf(from)] ?? null } },
    async use(id, from) {
      await withLock(at(CLIENT_FILES.defaults), () => {
        const now = defaults()
        writePrivate(at(CLIENT_FILES.defaults), `${JSON.stringify(from === null ? { ...now, usual: id } : { ...now, folders: { ...now.folders, [rootOf(from)]: id } }, null, 2)}\n`)
      })
    },
  }
  return desk
}

/** The person's own sign-in at the factory on this computer. It is made once, the first time somebody needs it. */
export async function signInHere(desk: Desk, factory: KnownFactory): Promise<SignIn> {
  const place = factory.place as Extract<Place, { kind: "here" }>
  return withLock(join(clientHome(desk.env), "sign-in"), () => {
    const before = desk.signInOf(factory, null)
    if (before) return before
    const token = tokenHere(desk.env, place.home)
    desk.keep(factory, null, token)
    return { kind: "person", token }
  })
}
/** Another one in its place. The factory asks for that before a first word is chosen, and the old one is ended there. */
export async function signInAnew(desk: Desk, factory: KnownFactory): Promise<void> {
  const before = desk.signInOf(factory, null)
  let old: string | null = null
  if (before) try { const client = await desk.client(factory, null); try { old = (await client.call("me.get", {})).device?.id ?? null } finally { client.close() } } catch {}
  desk.forget(factory, null)
  try { await signInHere(desk, factory) } catch (error) { if (before) desk.keep(factory, null, before.token); throw error }
  if (old) try { const client = await desk.client(factory, null); try { await client.ask("tokens.revoke", { token: old }) } finally { client.close() } } catch {}
}
export { knownServers, whereOf }
