// The whole service in one place: settings, log, projects and their engines, the store, sync, the Orchestrator, people and the HTTP surface.
// main.ts starts it from the command line; tests start it with their own clock, their own engines and a made-up harness.
//
// startService() gives back a service that already answers. Everything that takes time or can fail for a while, such as the vault, Docker and the
// engines, comes up behind it, and what goes wrong there is in the list of what is wrong and not the end of the service.

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import type { Api, ApiOptions, Handlers } from "../../api/contract"
import { createApi, type Joined, type More } from "../../api/src/index"
import type { HarnessProvider, HoldReason } from "../../engine/src/contract"
import { LockedError, lockRepository } from "../../engine/src/git/lock"
import type { KeyPlace, Vault } from "../../vault/contract"
import { keyPlaceHere, openVault } from "../../vault/src/index"
import { forApi, secretsIn } from "./api"
import type { EngineAdapter } from "./adapters/adapter"
import { createHost } from "./adapters/host"
import { createFixture } from "./adapters/fixture"
import { fitWord, keysHere, wordHandlers } from "./backup/word"
import { createBus } from "./bus"
import { checksOf } from "./checks"
import type { Config, WorkstreamConfig } from "./config"
import { identityHandlers, openDoors, openIdentity, openUploads } from "./doors"
import { factoryHolds } from "./doors/holds"
import { shapes } from "./doors/shapes"
import { engineAdapter } from "./engines/adapter"
import { dockerImages, type Images } from "./engines/images"
import { type EngineOf, engineFolder, type Engines, openEngines } from "./engines/index"
import { keyRing } from "./engines/keys"
import { modelPrograms, type Programs } from "./engines/programs"
import type { Pace } from "./engines/run"
import { engineSocket, plainActor } from "./engines/socket"
import { createApp, listen } from "./http"
import { type Joined as Improvements, joinLoop } from "./loop"
import { sealerIn } from "./loop/their-keys"
import type { TrackerKind } from "./loop/github-tracker"
import { openLog, type ServiceLog } from "./log"
import { type MessagesHere, openMessages } from "./messages"
import { lookIn } from "./messages/joint"
import { no } from "./no"
import { openNotices } from "./notices"
import { openThings } from "./messages/things"
import { goalNews } from "./notices/goals"
import { type Chat, openChat } from "./orchestrator/chat"
import { type Given, openModels } from "./orchestrator/models"
import { openOutside } from "./outside"
import type { Doors, Jobs, LogLine, Own, SentFile, Settings, Troubles, Work, WorkMore } from "./parts"
import { openPeople, type PeopleHere } from "./people"
import { HERE_KEY } from "./people/book"
import { changeHandlers } from "./projects/change"
import { extendHandlers } from "./projects/extend"
import { factoryHandlers } from "./projects/factory"
import { keptHandlers, openKept } from "./projects/kept"
import { projectHandlers } from "./projects/handlers"
import { DEMO, openProjects, type Projects } from "./projects/index"
import { openReach, type Reach } from "./projects/reach"
import { ownJobs } from "./projects/jobs"
import { repositoryHandlers } from "./projects/repository"
import { openRegistry } from "./projects/registry"
import { openServiceDb } from "./projects/db"
import { startProof } from "./proof"
import type { Id, Millis } from "./protocol"
import { openSettings, type ServiceSettings } from "./settings/index"
import { searchHandlers } from "./search"
import { settingHandlers } from "./settings/handlers"
import { openShares } from "./shares"
import { openStore, type Store } from "./store"
import { createSync, type Sync } from "./sync"
import { openTroubles } from "./trouble"
import { type Keeping, openKeeping } from "./update"
import type { Line } from "./update/line"
import { ofNewer } from "./update/program"

export type ServiceOptions = {
  config: Config
  /** 0 takes any free port. Null: no port at all. */
  port: number | null
  bind: string
  /** The directory of the built app. It may not exist. */
  appDir: string
  version: string
  /** One clock for the demo engine, sync, chat and the routes. Tests move it by hand. */
  now?: () => Millis
  /** Models for the Orchestrator in projects without factory files. Left out: what config.json says. */
  models?: Given | null
  /** Programs that take the place of the installed ones in the Orchestrator's answers, by their name. For tests. */
  harnesses?: HarnessProvider[]
  /** Time between two sync passes. Default 3 seconds. */
  syncEveryMs?: number
  /** What the command line said. It counts more than config.json for as long as the service runs. */
  given?: Partial<Settings>
  /** Every line of the log, as it comes. Left out: it is only kept. */
  print?: (line: LogLine) => void
  /** Called once when no step runs after restartWhenQuiet(). Whoever keeps the service running starts it again. */
  quietEnd?: () => void
  /** Ends the service in good order, so that another process can exchange its program or its data: update/change.ts. Left out: neither is offered. */
  leave?: () => void
  /** The environment of the service, in which programs and the keys of before the vault are looked for. */
  env?: Record<string, string | undefined>

  // For tests: what starts an engine, how fast it is looked at, and stand-ins for what is outside.
  engineCommand?: string[]
  pace?: Partial<Pace>
  images?: Images
  programs?: Programs
  /** Stand-ins for the places where issues are kept. */
  trackers?: Record<string, TrackerKind>
  /** False: no vault is opened, and keys come from where they were before. */
  vault?: boolean
  createApi?: (o: ApiOptions & Partial<More>) => Api & Partial<Joined>
}

export type Service = {
  /** Where the service answers from this machine. Empty when it has no port. */
  url: string
  store: Store
  settings: ServiceSettings
  log: ServiceLog
  troubles: Troubles
  projects: Projects
  engines: Engines
  people: PeopleHere
  work: Work & WorkMore
  /** How it is at this moment, for the process that watches it after an exchange: update/line.ts. */
  standing(): Line
  /** The operations of api/operations that the service answers itself. api/ takes them beside its own. */
  own: Own
  jobs: ReturnType<typeof ownJobs>
  /** Once api/ is there: where its jobs are and where the files are that came with files.send. */
  join(api: { jobs?: Jobs; sent?: SentFile }): void
  /** To be called after a key was given, changed or removed in the vault. */
  keysChanged(): Promise<void>
  /** Null until it is open, and when it could not be opened. */
  vault(): Vault | null
  /** The connectors and the growing of each factory. */
  extend: Reach
  /** Resolves when everything behind the first answer has come up once. */
  up: Promise<void>
  /** Whether anybody can reach it: on its port or on its private socket. To be asked after `up`. */
  reachable(): boolean
  /** Ends sync, running chat turns, every event stream, the engines in good order and the listener, then closes the store. */
  stop(): Promise<void>
}

/** The service could not listen on its address. Nothing is left open. */
export class ListenError extends Error {}
/** Another service works with the same state folder. */
export class RunsAlready extends Error {}

/** The address to reach a service on this machine that listens on `bind`. */
export const reach = (bind: string) => (bind === "0.0.0.0" ? "127.0.0.1" : bind === "::" ? "[::1]" : bind.includes(":") ? `[${bind}]` : bind)

/** What only this run needs. A backup leaves the folder out because of the mark in it. */
function runFolder(home: string): string {
  const folder = join(home, "run"), mark = join(folder, "CACHEDIR.TAG")
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!existsSync(mark)) writeFileSync(mark, "Signature: 8a477f597d28d172789f06886806bc55\n# This folder is only for the running service. It can be removed when none runs.\n")
  return folder
}
/** Without a port nothing else would keep two services from working with the same folder, and then two engines would want each project. */
function oneOnly(home: string, now: () => Millis): { release(): void } {
  try { return lockRepository({ common: runFolder(home), owner: "service", now }) } catch (error) {
    if (error instanceof LockedError) throw new RunsAlready(`A Daychain service runs already with ${home} (process ${error.holder.pid}, since ${new Date(error.holder.since).toISOString()}). Stop that first.`)
    throw error
  }
}

export function startService(o: ServiceOptions): Service {
  const { config } = o, { home } = config, now = o.now ?? Date.now, env = o.env ?? process.env
  const store = openStore(config.db), closing: (() => unknown)[] = [() => store.close()]
  const release = () => { for (const close of closing.splice(0).reverse()) try { close() } catch {} }
  try { return build() } catch (error) { release(); throw error }

  function build(): Service {
    const bus = createBus(), adapters = new Map<Id, EngineAdapter>(), db = openServiceDb(join(home, "service.db"))
    closing.push(() => db.close())
    let vault: Vault | null = null, jobsNow: Jobs, sentNow: SentFile = () => null, ending = false
    const log = openLog({ db, now, print: o.print, hides: () => (vault ? text => vault!.hide(text) : null) })
    // Keys that somebody put into the environment are in no line, also those that no project uses.
    for (const [name, value] of Object.entries(env)) if (value && value.length >= 8 && !value.startsWith("/") && /key|token|secret|passw|credential/i.test(name)) log.hide(value)
    const troubles = openTroubles({ db, now, clean: log.clean }), settings = openSettings(config, { ...(o.port === config.port ? {} : { port: o.port }), ...(o.bind === config.bind ? {} : { bind: o.bind }), ...o.given })
    const programs = o.programs ?? modelPrograms({ home, env, now }), images = o.images ?? dockerImages({ env: programs.childEnv })
    const keys = keyRing({ vault: () => vault, env, hide: log.hide }), jobs = ownJobs(now)
    jobsNow = jobs
    closing.push(() => programs.close())

    // ── The way in ───────────────────────────────────────────────────────────

    const people = openPeople({ store, now, home, settings, log })
    closing.push(() => people.close())
    const uploads = openUploads(home, now), run = crypto.randomUUID(), identity = openIdentity(home)
    const options: Parameters<typeof createApp>[0] & Record<string, unknown> = {
      store, bus, adapters, orchestrator: { unavailable: "Chat is still starting. Try again in a moment." }, version: o.version, bind: o.bind, hosts: settings.now().hosts, appDir: o.appDir, now,
      people, settings, troubles, log, home, run,
    }
    const app = createApp(options)
    let server: ReturnType<typeof listen> | null = null
    if (o.port !== null) try { server = listen(app, o.bind, o.port) } catch { throw new ListenError(`The service could not listen on ${o.bind}, port ${o.port}.`) }
    closing.push(() => server?.stop(true))
    const url = server ? `http://${reach(o.bind)}:${server.port}` : "", lock = oneOnly(home, now)
    closing.push(() => lock.release())
    // Only now, with the port and the folder in hand: a start that fails must not take the secret of the service that holds them.
    options.prove = startProof(home)
    options.identity = identity
    settings.follow((changed, to) => { if (changed.includes("hosts") || changed.includes("address")) options.hosts = to.hosts })

    // ── The work ─────────────────────────────────────────────────────────────

    /** The image of a project's computer, once an owner has said yes to it. It can take long, and the engine starts after it. */
    async function prepare({ id, name, part, factory }: EngineOf, signal: AbortSignal): Promise<void> {
      const image = factory.approved.projects.find(project => project.id === part)?.profile.recipe.image, trouble = `image:${id}`
      const there = image ? await images.has(image, signal) : true
      signal.throwIfAborted()
      // The engine looks for Docker by itself, says what is wrong, and goes on when it is back. Until it has done so, this says it.
      if (there === null) {
        log.add("warning", `engine ${id}`, "Docker does not answer. The engine starts without it.")
        troubles.put({ id: `environment:${id}`, kind: "computers", project: id, what: `${name}: Docker does not answer.`, next: "The engine starts all the same. Work that needs a computer waits, and goes on by itself.", fix: "Look whether Docker runs on the factory's computer.", fixes: "factory" })
      }
      if (!image || there !== false) return troubles.clear(trouble)
      const put = (next: string, fix: string | null): void => troubles.put({ id: trouble, kind: "computers", project: id, what: `The computer image ${image} for ${name} is not here yet.`, next, fix, fixes: fix ? "person" : "factory" })
      put("It is being fetched. Work starts after that.", null)
      log.add("info", `engine ${id}`, `Fetching the computer image ${image}.`)
      try { await images.fetch(image, signal) } catch (error) {
        if (!signal.aborted) put(`${(error as Error).message} It is tried again.`, `Fetch it on the factory's computer: docker pull ${image}`)
        throw error
      }
      troubles.clear(trouble)
      log.add("info", `engine ${id}`, `The computer image ${image} is here.`)
    }
    const seenOf = new Map<Id, string>()
    const rowsOf = (tree: string) => projects.rows().filter(row => row.tree === tree && row.part !== null && row.archived === null && row.state === "set")
    // Whoever is signed in by themselves in the app of this computer owns it. On a server nobody is, and what it was given is changed by whoever runs it.
    const isHere = (by: string): boolean => { const mine = settings.now().localSignIn !== false ? people.book.getDevice(store.get(HERE_KEY) ?? "")?.person : undefined; return mine !== undefined && by === `person:${plainActor(mine)}` }
    const kept = openKept(store), extend = openReach({
      home, vault: () => vault, inside: config.inside, log, terms: kept.terms,
      beside: tree => improvements.uses(rowsOf(tree).flatMap(({ id, part }) => (part === null ? [] : [{ id, part }]))),
      idle: tree => { const all = rowsOf(tree).map(({ id }) => engines.view(id)); return all.length > 0 && all.every(view => view?.is === "up" && view.snapshot?.working === 0) },
      grew(tree, { title }) { const [row] = rowsOf(tree); if (row) void projects.took(row.id, title).catch((error: Error) => log.add("warning", "growing", error.message)) },
    })
    const engines = openEngines({ home, settings, log, troubles, keys, extend: extend.line, programs, prepare, now, tries: id => store.lastAttempts(id, 50), ...(o.engineCommand ? { command: o.engineCommand } : {}), ...(o.pace ? { pace: o.pace } : {}) })
    const projects = openProjects({
      home, registry: openRegistry(db), engines, programs, images, settings, log, troubles, now, reach: extend,
      jobs: { start: (...given) => jobsNow.start(...given) }, sent: (id, by) => sentNow(id, by) ?? uploads.path(id),
      taken: id => config.workstreams.some(item => item.id === id) || store.workstream(id) !== null, forget: forgetAll,
    })

    /** Today's screens list what the store has. A project that is put away leaves that list, and comes back with the next pass of its sync. */
    function unlist(id: Id): void { store.sql.run("DELETE FROM workstream WHERE id=?", id) }
    function forgetAll(id: Id): void {
      store.transaction(() => {
        store.clearEngineData(id)
        // Whoever makes a project with the same id later finds nothing of this one: no conversation, no role, no notice and nothing shown outside. What left
        // the factory and who did what stay on record.
        for (const chat of store.chatSessions(id)) store.removeChatSession(chat.id)
        for (const table of ["project_role", "turn", "looked", "notice", "share"]) store.sql.run(`DELETE FROM ${table} WHERE project=?`, id)
        store.sql.run("DELETE FROM mute WHERE about=?", id)
        store.sql.run("DELETE FROM aside WHERE substr(item, 1, ?)=?", id.length + 1, `${id}:`)
        unlist(id)
      })
      improvements.forget(id)
      messages.forget(id)
      things.forget(id)
      looks.forget(id)
    }

    // Engines that somebody else runs stand in config.json. They are only looked at.
    const outside = config.workstreams.map(w => ({ id: w.id, name: w.name, adapter: adapterFor(w) }))
    function adapterFor(w: WorkstreamConfig): EngineAdapter {
      if (w.engine === "host") return createHost({ ...w, now: o.now })
      if (w.engine === "fixture") return createFixture({ now: o.now })
      return engineAdapter({ socket: engineSocket(() => w.socket), epoch: () => w.socket, repo: () => w.name, branch: () => "", silent: () => ({ state: "unreachable", reason: "Its engine does not answer. Somebody else starts it." }), now })
    }
    closing.push(() => { for (const { adapter } of outside) adapter.close() })

    // A project that cannot be followed is not shown as it was: what it does now is not known. Memory remembers that, because the disk may be full.
    const failing = new Map<Id, Error>()
    function unfollowed(id: Id, name: string, error: Error | null): void {
      if (error) failing.set(id, error); else failing.delete(id)
      const writing = [...failing.values()].find(isRecordFault), alone = error !== null && !isRecordFault(error)
      if (writing) troubles.put({
        id: "record", kind: "record", project: null, what: `The record of this factory cannot be written: ${recordFault(writing)}.`, next: "The engines go on working and keep records of their own. What is shown here is old until it can be written again.",
        fix: "Make room on the disk of the factory's computer, and look whether its folder can be written.", fixes: "person",
      })
      else troubles.clear("record")
      if (alone) troubles.put({ id: `sync:${id}`, kind: "record", project: id, what: `What ${name} does cannot be read. ${error.message}`, next: "It is tried again every few seconds. Its engine is not touched by this.", fix: null, fixes: "factory" })
      else troubles.clear(`sync:${id}`)
      store.unsure(id, error === null ? null : alone ? "What it does now is not known, because it cannot be read." : "What it does now is not known, because the record of this factory cannot be written.")
      if (error) log.add("error", "service", `${name} cannot be followed: ${error.message}`); else log.add("info", "service", `${name} can be followed again.`)
      const shown = store.workstream(id)
      if (shown) bus.publish({ type: "workstream", workstream: shown })
    }
    const syncs = new Map<Id, { name: string; adapter: EngineAdapter; sync: Sync }>()
    /** Each project that is shown is read by a sync of its own. */
    function joinAll(): void {
      if (ending) return
      const shown = [...outside, ...projects.shown().filter(({ id }) => !outside.some(item => item.id === id))]
      for (const [id, { name, adapter, sync }] of syncs) if (!shown.some(item => item.id === id && item.name === name && item.adapter === adapter)) { sync.stop(); syncs.delete(id); adapters.delete(id); if (failing.has(id)) unfollowed(id, name, null); if (!shown.some(item => item.id === id)) unlist(id) }
      for (const { id, name, adapter } of shown) if (!syncs.has(id)) {
        const sync = createSync({ store, bus, adapter, workstream: { id, name }, now: o.now, ...(projects.rows().some(row => row.id === id) ? { zone: () => settings.now().zone } : {}), failing: error => { if (!ending) unfollowed(id, name, error) } })
        adapters.set(id, adapter)
        syncs.set(id, { name, adapter, sync })
        sync.start(o.syncEveryMs)
      }
    }
    // What the store still has of a project that nobody shows any more.
    for (const { id } of store.workstreams()) if (!outside.some(item => item.id === id) && !projects.shown().some(item => item.id === id)) unlist(id)
    joinAll()
    projects.follow(joinAll)

    const active = () => projects.rows().filter(({ archived, state }) => archived === null && state === "set"), snapshots = () => active().flatMap(({ id }) => { const view = projects.view(id); return view?.snapshot ? [{ id, view, snapshot: view.snapshot }] : [] })
    const holdsOf = (project: Id): HoldReason[] => { const found = projects.view(project); return found?.is === "up" ? [...new Set(found.snapshot!.holds.map(({ reason }) => reason))] : [] }
    let leaving = false
    // The list of improvements is opened further down, and it asks for the projects itself.
    let improving: Improvements["waiting"] = () => null
    const things = openThings({ nameOf: (project, seat) => messages.nameOf(project, seat), now })
    const toApi = forApi({
      home, version: o.version, store, bus, adapters, engines, projects, people, settings, log, now, orchestrator: () => options.orchestrator,
      shape: shapes({ o: options, store, bus, people, now }), listed: () => work.projects(), improving: project => improving(project) !== null, nameOf: (project, seat) => messages.nameOf(project, seat), things,
      sockets: new Map(config.workstreams.flatMap(w => (w.engine === "engine" ? [[w.id, w.socket] as const] : []))),
    })
    const work: Work & WorkMore = {
      projects: () => [...outside, ...projects.shown().filter(({ id }) => !outside.some(item => item.id === id))].map(({ id, name }) => ({ id, name })),
      ready: () => active().every(({ id }) => { const view = projects.view(id); return view === null || view.is === "up" }),
      working: () => snapshots().reduce((sum, { view, snapshot }) => sum + (view.is === "up" ? snapshot.working : 0), 0),
      waiting: () => store.workstreams().filter(({ id }) => adapters.has(id)).reduce((sum, { id, waiting }) => sum + waiting + Number(improving(id) !== null), 0),
      holds: () => [...new Set(active().flatMap(({ id }) => holdsOf(id)))],
      restartWhenQuiet() {
        if (leaving) return
        leaving = true
        log.add("info", "service", "Nothing new starts now. The service ends when no step runs any more.")
        void engines.quiet().then(() => { if (!ending) o.quietEnd?.() })
      },
      holdsOf, ...toApi.more,
    }

    let chat: Chat | null = null, api: (Api & Partial<Joined>) | null = null
    // ── What the service answers itself ──────────────────────────────────────

    const notices = openNotices({ store, people, bus, now, zone: () => settings.now().zone, troubles, log }), left = openOutside(store, now)
    const shares = openShares({ store, people, home, now, address: () => settings.now().address, goal: work.goal, log })
    closing.push(() => notices.close())
    // What people and agents say to each other. In service.db, because an engine that gets a new record must not take it along.
    let started = false
    const epochOf = (id: Id): string => { const factory = projects.factory(id)?.factory.id, part = projects.part(id)?.id; return factory && part ? basename(engineFolder(home, factory, part)) : `new-${id}` }
    const looks = lookIn({
      socket: id => engines.socket(id), view: id => projects.view(id), epoch: epochOf, factory: id => projects.factory(id)?.inForce ?? null,
      // Before the projects are read nobody knows whether an engine comes. It is waited for, and nobody is told that there is none.
      awaited: id => projects.rows().some(row => row.id === id && row.archived === null && row.state === "set") && (!started || projects.factory(id)?.inForce != null),
    })
    const messages: MessagesHere = openMessages({
      ...looks, steps: (project, after) => store.sql.all("SELECT rowid n, id, thread, body, at FROM message WHERE workstream = ? AND rowid > ? ORDER BY rowid LIMIT 5000", project, after), db, now, log: line => log.add("warning", "messages", line), projects: () => work.projects(), programs: () => false, factory: () => ({ name: settings.now().name, zone: settings.now().zone }),
      people: { all: () => people.book.people().map(({ id, name, added }) => ({ id, name, added })), role: (id, project) => people.book.role(id, project), isHere: id => people.presence.looks(id) },
      tell: event => api?.tell?.(event), notice: news => notices.tell(news), chat: () => chat, api: () => api, things,
    })
    closing.push(() => messages.close(), bus.subscribe(({ event }) => { if (event.type === "messages") void messages.catchUp(event.workstream) }))
    // The conversations from before there were rooms. When they cannot be moved they stay where they are, and the next start tries again.
    try { messages.move(store.sql, { rows: () => store.forgetChats() }) } catch (error) { log.add("error", "messages", `The conversations of before could not be moved: ${(error as Error).message}`) }
    Object.assign(store, messages.chats)
    const tellGoals = goalNews({ notices, name: id => work.projects().find(item => item.id === id)?.name ?? id, now })

    const vaultFolder = join(home, "vault"), vaultKey = (): KeyPlace => keyPlaceHere(vaultFolder, env)
    // What should be better, and the window on a tracker. It works on what the engines tell, and asks them for goals like anybody else.
    const improvements: Improvements = joinLoop({
      db, now, ...(o.trackers ? { trackers: o.trackers } : {}),
      projects: () => [...work.projects(), ...projects.rows().filter(({ id }) => !work.projects().some(item => item.id === id)).map(({ id, name }) => ({ id, name }))],
      behind(id) {
        const row = projects.rows().find(row => row.id === id), engine = row && row.archived === null && row.state === "set" ? engines.socket(id) : null
        if (!engine) return null
        // Only what an owner approved counts. What stands in the files and waits for a yes is no rule yet.
        const part = projects.part(id), approved = projects.factory(id)?.inForce?.projects.find(project => project.id === part?.id) ?? null
        return { engine, profile: approved?.profile ?? null, folder: part?.path ?? null }
      },
      people: () => people.all().map(({ name }) => name),
      tell: {
        notice: ({ kind, project, id, says, news }) => notices.tell({ kind, project, about: { kind: "improvement", id }, says, news }),
        event: event => api?.tell?.(event),
        trouble: (id, what) => (what ? troubles.put({ id, kind: "other", project: what.project, what: what.what, next: "It is tried again by itself, more and more rarely. The list of improvements goes on without it.", fix: what.fix, fixes: what.fix ? "person" : "factory" }) : troubles.clear(id)),
        log: (level, line) => log.add(level, "improvements", line),
      },
      permit: () => projects.refresh(),
      async hasKey(id, name) {
        const factory = projects.factory(id)?.factory.id, part = projects.part(id)?.id
        if (!vault || !factory || !part) return null
        // A key of a person is never used for a project, and that of another project not for this one.
        return vault.see({ person: "person:daychain", role: "owner" }, factory).some(({ name: is, owner, state }) => is === name && state !== "missing" && owner.kind !== "person" && (owner.kind !== "project" || owner.project === part))
      },
      async send(id, secret, request) {
        const factory = projects.factory(id)?.factory.id, part = projects.part(id)?.id
        if (!vault || !factory || !part) throw Object.assign(new Error("The vault is not open."), { why: "closed", says: vault ? "Nobody has approved the factory of this project yet." : "The vault with the keys is not open." })
        return vault.door.send({ factory, project: part, secret, by: { kind: "forge", project: part }, role: null, task: null, attempt: null, person: null }, request)
      },
      left: ({ project, host, why, allowedBy, bytes }) => left.add({ project, host, why, allowedBy, bytes }),
      inlets: {
        secrets: secretsIn(join(home, "api.secrets.json"), log), takes: id => projects.rows().find(row => row.id === id)?.archived == null, address: () => settings.now().address, here: () => url,
        sealer: sealerIn(vaultFolder, vaultKey, log.hide),
        trouble: (inlet, what) => (what ? troubles.put({ id: `inlet-key:${inlet}`, kind: "other", ...what, next: "What that service sends is not read until then. The rest of the factory works as usual.", fixes: "person" }) : troubles.clear(`inlet-key:${inlet}`)),
      },
    })
    improving = improvements.waiting
    closing.push(() => void improvements.close())
    engines.follow((id, view) => {
      // What is new at an engine is shown at once. The rounds of sync are for what was missed.
      const mark = `${view.is} ${view.snapshot?.cursor ?? ""} ${view.snapshot?.working ?? ""}`
      if (seenOf.get(id) !== mark) { seenOf.set(id, mark); syncs.get(id)?.sync.soon() }
      if (view.is === "up" && view.snapshot) { tellGoals(id, view.snapshot); improvements.see(id, view.snapshot); void messages.catchUp(id) }
    })
    closing.push(() => shares.close())
    // Copies of all of it, newer versions, and the way back.
    const standing = (): Line => ({ key: identity.key, name: settings.now().name, version: o.version, run, ready: work.ready(), working: work.working(), waiting: work.waiting(), holds: [...new Set([...work.holds(), ...factoryHolds(home)])], url: url || null, door: settings.now().door ?? null })
    const keysNow = keysHere({ folder: vaultFolder, key: vaultKey }), tried = Promise.withResolvers<void>()
    const keeping: Keeping = openKeeping({
      home, version: o.version, key: identity.key, now, settings, log, troubles, outside: left, engines, jobs: { start: (...given) => jobsNow.start(...given) }, records: { store: store.sql, service: db },
      keys: { now: async () => { await tried.promise; return await keysNow() }, async fit() { await improvements.inlets.keys(); await fitWord({ folder: vaultFolder, key: vaultKey, log }) } },
      state: () => ({ ...standing(), trouble: null, owners: [] }), calls: () => (api?.busy && api.pause ? { busy: api.busy, pause: api.pause } : null), leave: o.leave ?? null,
    })
    const own: Own = {
      ...toApi.own, ...people.handlers, ...notices.handlers, ...shares.handlers, ...left.handlers, ...improvements.handlers, ...messages.handlers, ...searchHandlers({ ports: toApi.ports, messages }), ...identityHandlers({ identity, home, change: to => settings.change(to) }),
      ...projectHandlers({ home, projects, images, programs, troubles, now }), ...repositoryHandlers({ home, projects, log, hide: text => (vault ? vault.hide(text) : text) }), ...changeHandlers({ projects }), ...extendHandlers({ projects, reach: extend, jobs: { start: (...given) => jobsNow.start(...given) }, lists: join(home, "lists"), searched: kept.lists, keysChanged: async () => { await projects.refresh(); await engines.keysChanged() }, now }), ...factoryHandlers({ projects, programs, keys, images, socket: engines.socket }),
      ...settingHandlers({ settings, log, troubles, projects, engines, images, jobs: { start: (...given) => jobsNow.start(...given) }, version: o.version, home }),
      ...keeping.handlers, ...wordHandlers({ folder: vaultFolder, key: vaultKey, log, keysChanged: async () => { await improvements.inlets.keys(); await projects.refresh(); await engines.keysChanged(); await keeping.keysChanged() } }),
    } satisfies Handlers
    Object.assign(own, keptHandlers({ projects, kept, whole: async id => { const where = projects.where(id); return where ? await extend.of(where) : null }, inner: { ...own } }))
    // api/ keeps the list of long work as soon as it is joined. Until then an app asks for it here.
    const withJobs: Own = {
      ...own, "jobs.get": { run: async ({ job }) => jobs.get(job) ?? no("not-found", "There is no such job. Jobs are forgotten when the service starts again.", { at: "job" }) },
      "jobs.stop": { async run({ job }) { const found = jobs.get(job) ?? no("not-found", "There is no such job.", { at: "job" }); jobs.stop(job); return found } },
    }
    Object.assign(options, { work, notices, shares, inlets: improvements.inlets, improving: improvements.waiting })
    Object.defineProperty(options, "own", { get: () => (jobsNow === jobs ? withJobs : own), enumerable: true })

    // The calls for programs. When they cannot be opened, the app and the engines go on without them.
    let doors: Doors | null = null
    try {
      api = options.api = (o.createApi ?? createApi)(Object.assign(toApi.options(own), { name: () => settings.now().name, key: () => identity.key, here: () => url || null, log: (line: string) => log.add("warning", "api", line), outside: left, stayed: keeping.stayed, checks: (signal: AbortSignal) => checksOf({ home, ports: toApi.ports(), programs, signal }) }))
      // It keeps the list of long work over a restart and the files that programs send, and it knows whose programs there are.
      if (api.jobs) jobsNow = api.jobs
      if (api.sent) sentNow = api.sent
      if (api.endPrograms) work.endPrograms = api.endPrograms
      troubles.clear("api")
    } catch (error) {
      // A record of a newer version is no fault that one can work around: this version must not go on beside it.
      if (ofNewer(error)) throw error
      log.add("error", "api", `The calls for programs could not be opened: ${(error as Error).message}`)
      troubles.put({ id: "api", kind: "other", project: null, what: "Other programs cannot use this factory: their calls could not be opened.", next: "The app, the projects and their engines work as usual.", fix: "Read the log of the service, and start it again when the cause is gone.", fixes: "person" })
    }

    // What no engine tells and only the service sees: programs that follow the events of api/ hear of it as well. Nothing that was said is in it.
    const tell = api?.tell, writing = new Set<Id>()
    if (tell) {
      closing.push(troubles.follow(({ is, trouble }) => { if (is !== "changed") tell({ type: is === "began" ? "trouble.began" : "trouble.ended", project: trouble.project, id: trouble.id, says: trouble.what }) }))
      closing.push(bus.subscribe(({ event }) => {
        if (event.type !== "chat" || event.message.role === "user") return
        const { id, state } = event.message
        if (state === "streaming") return void writing.add(id)
        if (!writing.delete(id) || state !== "done") return
        const chat = store.chatSession(event.session), row = store.chatRow(event.session)
        if (chat && row) tell({ type: "chat.answered", project: chat.workstream, id: chat.id, says: `Quin has answered in "${chat.title}".`, only: row.private ? { people: row.person ? [row.person] : [], program: null, closed: true } : null })
      }))
    }

    // Zone and memory are given to an engine at its start. So all of them start again, one after its steps are done, without anybody asking for it.
    let again: Promise<void> | null = null
    settings.follow(changed => {
      if (changed.includes("demo")) queueMicrotask(joinAll)
      follow(changed)
      // A socket is opened once, at the start.
      return changed.filter(name => name === "door" || name === "admin")
    })
    function follow(changed: string[]): void {
      if (!changed.some(name => name === "zone" || (name === "computersMb" && settings.said("computersMb"))) || again || ending) return
      again = engines.allAgain().catch((error: Error) => log.add("error", "service", error.message)).finally(() => { again = null })
    }

    // Who speaks for the factory. When that fails to start, there are no conversations and the rest of the service still runs.
    try {
      const said = config.orchestrator, approved = (id: Id) => { const ours = projects.rows().some(row => row.id === id), found = ours ? projects.factory(id) : null, part = ours ? projects.part(id) : null; return found?.inForce && found.factory.id && part ? { id: found.factory.id, factory: found.inForce, part } : null }
      const models = openModels({ home, approved, keys, programs, given: o.models ?? (said && said.provider !== "none" ? { picks: [{ harness: said.provider, model: said.model, effort: "" }] } : null), ...(o.harnesses ? { harnesses: o.harnesses } : {}) })
      chat = openChat({
        store, bus, models, now, version: o.version, off: said?.provider === "none", api: () => api, log: line => log.add("error", "chat", line), settings: () => settings.now(),
        purse: messages.purse, decided: messages.decided,
        project: id => work.projects().find(item => item.id === id) ?? null,
        crew(id) { const found = approved(id); return found && { manner: found.factory.manner, seat: found.factory.crew.orchestrator } },
        person(id, project) { const found = people.get(id); return found && { name: found.name, role: people.roleOf({ person: id, role: found.role }, project) } },
      })
      options.orchestrator = chat
    } catch (error) {
      log.add("error", "chat", `Conversations could not be started: ${(error as Error).message}`)
      options.orchestrator = { unavailable: "Conversations could not be started. The log of the service says why." }
    }

    // ── What comes up behind it ──────────────────────────────────────────────

    const up = (async () => {
      try { doors = await openDoors({ home, store, settings, fetch: app.fetch, people, identity, work, troubles, log, version: o.version, run }); troubles.clear("door") } catch (error) {
        log.add("error", "door", `The private socket could not be opened: ${(error as Error).message}`)
        troubles.put({ id: "door", kind: "other", project: null, what: "The private way in for the app on this computer could not be opened.", next: `${url ? "The service still answers on its port." : "Nobody can reach the service this way."}`, fix: `${(error as Error).message} Start the service again after that.`, fixes: "person" })
      }
      // Before the vault opens: see Inlets.keys().
      await improvements.inlets.keys().catch((error: Error) => log.add("error", "improvements", `The keys of other services could not be looked at: ${error.message}`))
      if (o.vault !== false) try {
        vault = await openVault({ folder: vaultFolder, key: vaultKey(), given: env["CREDENTIALS_DIRECTORY"] ?? null, inside: config.inside ?? [], now, machineOwner: isHere })
        troubles.clear("vault")
      } catch (error) {
        log.add("error", "vault", `The vault could not be opened: ${(error as Error).message}`)
        troubles.put({ id: "vault", kind: "model-key", project: null, what: "The vault with the keys could not be opened.", next: "Keys are taken from where they were kept before. Work that needs another one waits.", fix: (error as Error).message, fixes: "person" })
      }
      tried.resolve()
      if (ending) return
      await projects.start()
      started = true
      keeping.begin()
      messages.begin()
      // Answers that the last stop cut off. By now the projects are known that they are about.
      chat?.resume()
      // Docker can be slow to answer, and nothing waits for this number.
      if (!settings.said("computersMb")) void images.memoryMb().then(all => { if (all && !ending) settings.usually({ computersMb: Math.max(512, Math.floor(all * 0.4)) }) }).catch(() => {})
    })().catch((error: Error) => log.add("error", "service", `The projects could not be read: ${error.message}`))

    log.add("info", "service", `Daychain ${o.version} started.`)
    return {
      url, store, settings, log, troubles, projects, engines, people, work, own, jobs, up, standing, extend, vault: () => vault, reachable: () => server !== null || doors !== null,
      join({ jobs, sent }) { if (jobs) jobsNow = jobs; if (sent) sentNow = sent },
      async keysChanged() { await projects.refresh(); await engines.keysChanged(); await keeping.keysChanged() },
      async stop() {
        if (ending) return
        ending = true
        // Whoever started it may end it before it is through, for example when an engine takes long to put its work away. Then everything is in the
        // files already, and somebody who copies the folder by hand has all of it.
        for (const settle of [() => store.settle(), () => db.exec("PRAGMA wal_checkpoint(PASSIVE)")]) try { settle() } catch { /* The closing does it as well. */ }
        for (const { sync } of syncs.values()) sync.stop()
        messages.close()
        chat?.close()
        app.close()
        // Nothing new comes in. What reads a stream gets its last line before the connections are cut.
        void server?.stop()
        await up
        // A copy that is being made ends here: it is thrown away, and the next start makes a new one.
        await keeping.close()
        await doors?.close()
        await api?.close()
        await server?.stop(true)
        await jobs.close()
        await improvements.close()
        await projects.close()
        await engines.close()
        await messages.idle()
        engines.release()
        log.add("info", "service", "Daychain has ended.")
        // Before the vault, because it takes its rules out of there.
        await extend.close()
        await vault?.close()
        release()
      },
    }
  }
}
/** bun:sqlite gives its errors a code. Those that say that the file itself cannot be written or read are about every project at once. */
const codeOfFault = (error: Error): string => String((error as { code?: unknown }).code ?? "")
const isRecordFault = (error: Error): boolean => /^SQLITE_(FULL|IOERR|READONLY|CANTOPEN|CORRUPT|NOTADB|PERM)/.test(codeOfFault(error))
const recordFault = (error: Error): string => (/FULL/.test(codeOfFault(error)) ? "the disk is full" : /READONLY|PERM|CANTOPEN/.test(codeOfFault(error)) ? "its file must not be written" : /CORRUPT|NOTADB/.test(codeOfFault(error)) ? "its file is damaged" : "the disk does not take it")
export { DEMO }
