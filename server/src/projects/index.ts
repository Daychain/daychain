// The projects of this service: how one comes in, what is known of it, when its engine runs, and how it goes again. A row in service.db says where a
// project is. What it is made of stands in its own factory files, which factory/ reads, and those only count after an owner said yes. Nothing of a
// project runs here, and no folder of a person is ever removed.

import { closeSync, existsSync, openSync, readdirSync, readSync, realpathSync, rmdirSync, rmSync, statSync } from "node:fs"
import { basename, dirname, join, sep } from "node:path"
import type { Caller } from "../../../api/contract"
import type { Output } from "../../../api/operations"
import factoryNotes from "../../../cli/src/factory-notes.md" with { type: "text" }
import { choiceOf, firstOf, readModel, sameModel, type Offer } from "../../../cli/src/models"
import { apply, approve, choose as keep, look, name as called, place as placeOf, resolve, setUp, withdraw } from "../../../factory/src/index"
import type { Ask, Change, Choice, ChoiceKey, Found, ModelChoice, Principal, Problem, Provider, Resolution, ResolvedProject, Result, Said, Where } from "../../../factory/src/contract"
import type { EngineAdapter } from "../adapters/adapter"
import { createFixture } from "../adapters/fixture"
import { engineAdapter } from "../engines/adapter"
import type { Images } from "../engines/images"
import { type EngineOf, engineFolder, type Engines, plainly } from "../engines/index"
import type { Programs } from "../engines/programs"
import type { RunView } from "../engines/run"
import { engineSocket } from "../engines/socket"
import { no } from "../no"
import type { Jobs, Log, SentFile, Troubles } from "../parts"
import type { Id, Millis } from "../protocol"
import type { ServiceSettings } from "../settings/index"
import { steady } from "../steady"
import { addressFault, commitAll, copyRepository, folderFault, hasCommit, isRepository, makeRepository, RepositoryFault } from "./git"
import type { Reach } from "./reach"
import { idFor, type Registry, type Row } from "./registry"

/** The example that is built in. It shows what a factory looks like at work, costs nothing and changes nothing. */
export const DEMO = { id: "demo", name: "Example" } as const

export type ProjectsOptions = {
  home: string
  registry: Registry
  engines: Engines
  programs: Programs
  images: Images
  /** Reads the files, and lets the vault and the connectors go by them. */
  reach: Reach
  jobs: Jobs
  sent: SentFile
  settings: ServiceSettings
  log: Log
  troubles: Troubles
  /** Names that a new project must not get: those that config.json gives to engines of somebody else. */
  taken?: (id: Id) => boolean
  /** Removes what control.db keeps of a project that is taken out. */
  forget: (id: Id) => void
  now?: () => Millis
  /** Between two looks at the factory files, which a person can also change by hand. */
  lookEveryMs?: number
}
/** A project as the rest of the service shows it. */
export type Shown = { id: Id; name: string; adapter: EngineAdapter }
export type Setup = { project: Id; about: string; preset: "careful" | "balanced" | "hands-off"; dayUsd: number; maker: string; judge: string | null; check?: string | undefined; start?: string | undefined }

/** What becomes of a factory: its files, or what this machine alone keeps of it. `yes`: whose word it is, and what they were shown. */
export type Shaped = {
  change: Change
  /** For the commit, where the repository is Daychain's own. */
  message: string
  choice?: { key: ChoiceKey; value: Choice["value"] | null; by: Principal }
  name?: { name: string; choice: ModelChoice; provider: Provider | null }
  yes?: { by: Principal; asks: readonly Ask[] } | null
}
export type Projects = {
  /** Every project that is not put away, the example with them when it is shown. The adapter of one stays the same object. */
  shown(): Shown[]
  rows(): Row[]
  row(id: Id): Row
  view(id: Id): RunView | null
  /** What its files say and what is in force, as it was read last. Null: it has no factory yet. */
  factory(id: Id): Resolution | null
  /** Why it does nothing while its engine does not answer, as it is at this moment. */
  silent(id: Id): { state: "stopped" | "unreachable"; reason: string; /** No process of its engine runs, so nobody is at work. */ resting: boolean }
  /** What comes before work can go on and is no fault: somebody answers its questions or says yes to its rules, or its engine starts. Null: nothing. */
  waitsFor(id: Id): { what: "setup" | "yes" | "start"; since: Millis } | null
  /** The same read now. For a page that shows it and for everything that changes it. */
  read(id: Id): Promise<Resolution | null>
  where(id: Id): Where | null
  /** The approved project, or what its files ask for while nothing is approved. */
  part(id: Id): ResolvedProject | null
  /** What a look at its folder shows. Nothing runs. */
  found(id: Id, said?: Said): Promise<Found | null>
  offers(): Offer[]
  /** What was found in a new project, with the models that can be chosen. */
  describe(id: Id): Promise<Output<"projects.found">>
  create(input: { name: string; from?: "empty" | "folder" | "repository" | undefined; file?: string | undefined; repository?: string | undefined; starter?: "web" | "api" | "cli" | "none" | undefined }, by: Caller): Output<"jobs.get">
  setup(answers: Setup): Promise<void>
  /**
   * Changes a factory. `work` runs when its turn comes and sees the files as they are then, so nobody writes over what somebody else wrote a moment
   * before. Null from it: there is nothing to do. The files are kept in a commit where the repository is Daychain's own.
   */
  shape(id: Id, work: (where: Where) => Promise<Shaped | null>): Promise<Resolution>
  write(id: Id, change: Change, message: string): Promise<Resolution>
  /** After somebody else changed its files, as reach.ts does with connectors: they go into a commit where the repository is Daychain's own, and are read. */
  took(id: Id, message: string): Promise<Resolution>
  place(id: Id, folder: string): Promise<void>
  rename(id: Id, name: string): void
  archive(id: Id): void
  restore(id: Id): void
  remove(id: Id, name: string, by: Caller): Output<"jobs.get">
  /** Reads everything again and starts and stops engines accordingly. */
  refresh(): Promise<void>
  /** Called when projects came, went or changed their state. */
  follow(hear: () => void): () => void
  start(): Promise<void>
  close(): Promise<void>
}

export function openProjects(o: ProjectsOptions): Projects {
  const { home, registry, engines, programs, jobs, log, troubles, settings } = o, now = o.now ?? Date.now
  const known = new Map<Id, Resolution>(), adapters = new Map<Id, EngineAdapter>(), hearers = new Set<() => void>(), making = new Map<Id, AbortController>()
  /** What was wanted of each project last, and why its files cannot be read or its folder is away. */
  const wantedLast = new Map<Id, EngineOf>(), unread = new Map<Id, string>(), away = new Map<Id, string>()
  const quietly = steady({ says: "The factory files could not be read", tell: (level, line) => log.add(level, "service", line) })
  let timer: ReturnType<typeof setInterval> | null = null, last: Promise<unknown> = Promise.resolve(), closed = false, shownBefore = ""

  /** Whatever reads or writes factory files does so one after the other, so that nobody works on what another one changes. */
  const turn = <T>(work: () => Promise<T>): Promise<T> => { const mine = last.then(work, work); last = mine.catch(() => {}); return mine }
  /** Behind whatever asked for it. A fault in it is told, and the next look is not far. */
  const again = (): void => void quietly(() => turn(readAll))
  const row = (id: Id): Row => registry.get(id) ?? no("not-found", `There is no project ${JSON.stringify(id)}.`, { at: "project" })
  const whereOf = (it: Row): Where | null => (it.tree ? { tree: it.tree, home } : null)
  const partIn = (it: Row, factory: Resolution["asked"]): ResolvedProject | null => (!factory ? null : factory.tree === "inside" ? factory.projects[0] ?? null : factory.projects.find(({ id }) => id === it.part) ?? null)

  // ── What there is ──────────────────────────────────────────────────────────

  /** Where the factory of a repository is: beside the code in .daychain/, or the repository is nothing but a factory. */
  const treeIn = (folder: string): string | null => (existsSync(join(folder, ".daychain", "factory.yaml")) ? join(folder, ".daychain") : existsSync(join(folder, "factory.yaml")) ? folder : null)

  async function readAll(): Promise<void> {
    const wanted: EngineOf[] = [], read = new Map<string, Resolution>(), /** The trees whose keys and connectors stay open. One that cannot be read keeps what it had. */ inUse = new Set<string>()
    for (const it of registry.all()) {
      const files = `files:${it.id}`
      if (it.archived !== null || it.state !== "set" || !it.tree) { known.delete(it.id); here(it); unread.delete(it.id); troubles.clear(files); continue }
      if (!existsSync(it.tree)) { gone(it, it.tree); known.delete(it.id); continue }
      // What is wrong with one project is no reason to leave the others alone.
      try {
        let resolution = read.get(it.tree)
        if (!resolution) read.set(it.tree, resolution = await o.reach.follow({ tree: it.tree, home }))
        known.set(it.id, resolution)
        unread.delete(it.id)
        troubles.clear(files)
        const mine = adopt(it, resolution), factory = resolution.factory.id, part = partIn(mine, resolution.inForce)
        if (factory) inUse.add(it.tree)
        // The files of a factory of its own can be there while the repository that it works in is not.
        if (part?.path && !existsSync(part.path)) { gone(it, part.path); continue }
        here(it)
        if (factory && part?.path && resolution.inForce) wanted.push({ id: it.id, name: it.name, tree: it.tree, part: part.id, factory: { id: factory, approved: resolution.inForce } })
      } catch (error) {
        const why = (error as Error).message, before = wantedLast.get(it.id), factory = known.get(it.id)?.factory.id
        if (unread.get(it.id) !== why) log.add("error", "service", `The factory files of ${it.id} cannot be read: ${why}`)
        unread.set(it.id, why)
        troubles.put({
          id: files, kind: "other", project: it.id, what: `The factory files of ${it.name} cannot be read. ${why}`, next: before ? "Its engine goes on with what it had. They are read again every few seconds." : "Its engine starts as soon as they can be read.",
          fix: `Look whether the service may read ${it.tree}.`, fixes: "person",
        })
        if (factory) inUse.add(it.tree)
        if (before) wanted.push(before)
      }
    }
    wantedLast.clear()
    for (const of of wanted) wantedLast.set(of.id, of)
    if (!closed) engines.want(wanted)
    await o.reach.only(inUse)
    tell()
  }
  function gone(it: Row, folder: string): void {
    away.set(it.id, folder)
    troubles.put({ id: `folder:${it.id}`, kind: "other", project: it.id, what: `The folder of ${it.name} is not there any more: ${folder}`, next: "Its engine is stopped. It starts again by itself as soon as the folder is back.", fix: "Put the folder back, or connect the disk that it is on.", fixes: "person" })
  }
  function here(it: Row): void { away.delete(it.id); troubles.clear(`folder:${it.id}`) }
  /** A repository that is only a factory can have several projects. Each gets a row, and none twice. */
  function adopt(it: Row, { asked }: Resolution): Row {
    if (it.part !== null || !asked) return it
    if (asked.tree === "inside") return registry.change(it.id, { part: asked.projects[0]?.id ?? null })
    const others = registry.all().filter(other => other.tree === it.tree && other.part !== null).map(other => other.part), [first, ...rest] = asked.projects.filter(({ id }) => !others.includes(id))
    if (!first) return it
    for (const { id } of rest) { const name = id.split("/").at(-1)!; registry.put({ ...it, id: idFor(name, taken), name, part: id, folder: null, made: now() }) }
    return registry.change(it.id, { part: first.id })
  }
  const taken = (id: Id): boolean => id === DEMO.id || registry.get(id) !== null || o.taken?.(id) === true || existsSync(join(home, "projects", id))

  /** Tells everybody when something is different from what they were told last. */
  function tell(): void {
    const all = JSON.stringify([settings.now().demo, registry.all(), [...known].map(([id, { state, factory, inForce, toApprove }]) => [id, state, factory.id, inForce?.digest, toApprove]), [...away.keys()], [...unread.keys()]])
    if (all === shownBefore) return
    shownBefore = all
    for (const hear of [...hearers]) try { hear() } catch (error) { log.add("error", "service", (error as Error).message) }
  }

  /** Why a project does nothing while no engine of it answers. */
  function silent(id: Id): { state: "stopped" | "unreachable"; reason: string; resting: boolean } {
    const it = registry.get(id), view = engines.view(id), resolution = known.get(id)
    // Only an engine that ends or does not answer can still have somebody at work.
    const resting = view === null || (view.is !== "silent" && view.is !== "stopping" && view.is !== "up"), stopped = (reason: string) => ({ state: "stopped" as const, reason, resting }), unreachable = (reason: string) => ({ state: "unreachable" as const, reason, resting })
    if (!it || it.archived !== null) return stopped("It is put away.")
    if (it.state === "making") return stopped("It is being copied.")
    if (it.state === "new") return stopped(it.folder ? "Its questions are not answered yet." : "Nobody has said yet in which folder it is.")
    if (view && view.is !== "off") return view.is === "starting" ? unreachable("Its engine is starting.") : view.is === "stopping" ? unreachable("Its engine puts its work away.") : view.is === "stuck" ? stopped(`Its engine cannot work. ${plainly(view.why)}`) : unreachable(view.is === "waiting" ? `Its engine has stopped and is started again. ${plainly(view.why)}` : view.why || "Its engine does not answer.")
    if (away.has(id)) return stopped("Its folder is not there.")
    if (!resolution) return stopped(unread.has(id) ? "Its factory files cannot be read." : "Its factory files were not read yet.")
    if (!resolution.inForce) return stopped(resolution.state === "waiting" ? "It is set up. An owner has to read what it may do, and say yes." : `Its factory files cannot be used: ${resolution.problems.find(({ level }) => level === "error" || level === "refused")?.what ?? "they have a mistake"}.`)
    return partIn(it, resolution.inForce)?.path ? unreachable("Its engine is not running.") : stopped("Nobody has said yet where its repository is.")
  }
  function waitsFor(id: Id): { what: "setup" | "yes" | "start"; since: Millis } | null {
    const it = registry.get(id), resolution = known.get(id), view = engines.view(id)
    if (!it || it.archived !== null || it.state === "making") return null
    if (it.state === "new") return { what: "setup", since: it.made }
    // Since the files say so. They can have been changed by hand, so nobody told us when.
    if (resolution?.state === "waiting" && it.tree) return { what: "yes", since: Math.round(statSync(join(it.tree, "factory.yaml"), { throwIfNoEntry: false })?.mtimeMs ?? it.made) }
    // One that ended by a fault is started again as well, and that is not told as if all were well.
    return view?.is === "starting" && view.failures === 0 ? { what: "start", since: view.since } : null
  }
  function adapterOf(it: Row): EngineAdapter {
    let adapter = adapters.get(it.id)
    if (!adapter) adapters.set(it.id, adapter = engineAdapter({
      socket: engineSocket(() => engines.door(it.id) ?? join(home, "engines", "none.sock")),
      epoch() { const now = registry.get(it.id), factory = known.get(it.id)?.factory.id, part = now && partIn(now, known.get(it.id)?.inForce ?? null); return factory && part ? basename(engineFolder(home, factory, part.id)) : `new-${it.id}` },
      repo: () => { const now = registry.get(it.id); return partIn(now ?? it, known.get(it.id)?.asked ?? null)?.id ?? (now?.folder ? basename(now.folder) : it.name) },
      branch: () => partIn(registry.get(it.id) ?? it, known.get(it.id)?.inForce ?? null)?.profile.branch ?? "", silent: () => silent(it.id), heard: () => { const view = engines.view(it.id); return view?.is === "up" ? view.snapshot : null }, now, zone: () => settings.now().zone,
    }))
    return adapter
  }

  // ── A new project ──────────────────────────────────────────────────────────

  function create(input: Parameters<Projects["create"]>[0], by: Caller): Output<"jobs.get"> {
    const name = input.name.trim(), { from = "empty" } = input, starter = from === "empty" ? input.starter ?? "web" : "none"
    if (!name) no("wrong", "The project needs a name.", { at: "name" })
    const address = from === "repository" ? input.repository?.trim() || no("wrong", "Give the address of the repository.", { at: "repository" }) : null
    const fault = address && addressFault(address)
    if (fault) no("wrong", fault, { at: "repository" })
    const bundle = from === "folder" && input.file !== undefined ? o.sent(input.file, by) ?? no("wrong", "This file is not there any more. Send it again.", { at: "file" }) : null
    if (bundle && !isBundle(bundle)) no("wrong", "Send the project as a git bundle: git bundle create project.bundle --all", { at: "file" })
    const id = idFor(name, taken), folder = join(home, "projects", id), placed = from === "folder" && !bundle, end = new AbortController()
    registry.put({ id, name, folder: placed ? null : folder, ours: !placed, tree: null, part: null, starter: starter === "none" ? null : starter, state: "making", said: {}, made: now(), archived: null })
    making.set(id, end)
    tell()
    return jobs.start("projects.create", { project: id, by, says: from === "empty" ? "Making the project." : placed ? "Waiting for the folder." : "Copying the repository." }, async job => {
      const signal = AbortSignal.any([job.signal, end.signal])
      try {
        if (address || bundle) await copyRepository(bundle ? { bundle } : { address: address! }, folder, signal)
        else if (!placed) await makeRepository(folder)
        signal.throwIfAborted()
        job.say("Reading the project.")
        await settle(id)
        log.add("info", "service", `The project ${id} was added.`)
        job.say(row(id).state === "set" ? `"${name}" is there, with rules of its own. Work begins after an owner's yes to them.` : `"${name}" is there. It needs a few answers before work can begin.`)
        return await describe(id)
      } catch (error) {
        // Nothing half made stays behind. This folder is Daychain's own, and nobody has worked in it yet.
        registry.remove(id)
        if (!placed) rmSync(folder, { recursive: true, force: true })
        tell()
        throw error instanceof RepositoryFault ? Object.assign(error, { code: "refused" }) : error
      } finally { making.delete(id) }
    })
  }
  /** Looks whether the folder brings a factory. Then there is nothing to ask, only a yes to give. */
  const settle = (id: Id): Promise<void> => turn(async () => {
    const it = row(id), tree = it.folder && treeIn(it.folder)
    if (tree) registry.change(id, { state: "set", tree, folder: tree === it.folder ? null : it.folder })
    else registry.change(id, { state: "new" })
    await readAll()
  })
  async function describe(id: Id): Promise<Output<"projects.found">> {
    const it = row(id), [found, usable] = await Promise.all([foundIn(it), programs.usable()]), offers = usable.offers.filter(offer => offer.model !== null)
    // Of an empty folder there is nothing to say yet: the starter brings what it is made with.
    const notes = it.starter ? [] : [...(found?.notes ?? [])]
    if (it.state === "new" && !it.folder) notes.unshift("Say in which folder it is, with projects.place. The folder stays where it is.")
    if (it.starter) notes.unshift("It begins with a small product that works and has a test.")
    if (it.folder && !it.ours && !(await hasCommit(it.folder))) notes.unshift("Its repository has no commit yet. The factory needs one to begin from: make the first commit there.")
    if (!offers.length) notes.push("No model can work here yet. Sign in to a model program on the factory's computer, or name a provider in the factory files.")
    return { project: id, hasFactory: it.state === "set", about: found?.about ?? null, models: offers.map(offer => ({ id: idOf(choiceOf(offer, offer.model!)), label: offer.label, local: offer.from?.local ?? false })), missing: usable.missing.map(({ program, state, says }) => ({ program, says, fix: state === "signed-out" ? `daychain accounts:sign-in ${program}` : null })), notes }
  }
  async function foundIn(it: Row, said: Said = it.said): Promise<Found | null> {
    if (!it.folder) return null
    const found = await look(it.folder, said)
    return found.ok ? found.value : no("refused", sentence(found.problems))
  }

  // ── Its questions ──────────────────────────────────────────────────────────

  const setup = (answers: Setup): Promise<void> => turn(async () => {
    // An earlier try that was cut off comes first. When all its files were there, the project is set up by that.
    if (row(answers.project).said.began && row(answers.project).folder) { await afterCut(row(answers.project)); if (row(answers.project).state === "set") return readAll() }
    const it = row(answers.project)
    if (it.state === "making") no("not-now", "It is still being copied.")
    if (it.state === "set") no("not-now", "This project has its factory files already. Change them with settings and parts.")
    const folder = it.folder ?? no("not-now", "Say first in which folder the project is, with projects.place.")
    if (!it.ours && !(await hasCommit(folder))) no("not-now", `The repository in ${folder} has no commit yet. The factory needs one to begin from: make the first commit there.`)
    const said: Said = { ...(answers.check?.trim() ? { check: answers.check.trim() } : {}), ...startOf(answers.start) }
    const { maker, judge, providers } = choose(answers.maker, answers.judge), found = (await foundIn(it, said))!, where: Where = { tree: join(folder, ".daychain"), home }
    const change = valueOf(await setUp(where, found, { name: it.name, about: answers.about.trim(), preset: answers.preset, dayUsd: answers.dayUsd, maker, judge, providers, starter: it.starter }))
    // The page that teaches a coding agent how to change this factory: the command adds the same one.
    if (!change.files.some(({ path }) => path === ".daychain/AGENTS.md")) change.files.push({ path: ".daychain/AGENTS.md", content: factoryNotes, before: null })
    // Written down before the first file is there: a start that finds this finishes it or takes it back.
    registry.change(it.id, { said: { ...said, began: change.files.filter(({ path, before }) => before === null && !existsSync(join(folder, path))).map(({ path }) => path) } })
    try { valueOf(await apply(where, change)) } catch (error) { registry.change(it.id, { said: it.said }); throw error }
    await finish(it, where.tree, said)
    await readAll()
  })
  async function finish(it: Row, tree: string, said: Said): Promise<void> {
    if (it.ours) await commitAll(it.folder!, it.starter ? "Begin the project" : "Add the factory files")
    registry.change(it.id, { state: "set", tree, said })
  }
  /** A set-up that the end of the service cut off. factory.yaml is written last, so with it everything is there. Without it the files that did arrive are taken away, or nobody could answer the questions again. */
  async function afterCut(it: Row): Promise<void> {
    const { began = [], ...said } = it.said, folder = it.folder!, tree = treeIn(folder)
    if (tree) { await finish(it, tree, said); return log.add("info", "service", `Setting up ${it.name} was cut off, and is finished now.`) }
    const root = realpathSync(folder)
    for (const path of began) {
      const at = join(root, path)
      if (!existsSync(at) || !realpathSync(at).startsWith(root + sep)) continue
      rmSync(at, { force: true })
      // A folder that was only there for this file.
      for (let up = dirname(at); up !== root && !readdirSync(up).length; up = dirname(up)) rmdirSync(up)
    }
    registry.change(it.id, { said })
    log.add("warning", "service", `Setting up ${it.name} was cut off, so nothing of it was kept. Answer its questions again.`)
  }
  function choose(makerText: string, judgeText: string | null): { maker: ModelChoice; judge: ModelChoice | null; providers: Record<string, Provider> } {
    const offers = programs.offers(), all: Record<string, Provider> = Object.fromEntries(offers.flatMap(offer => (offer.provider && offer.from ? [[offer.provider, offer.from]] : [])))
    const read = (at: "maker" | "judge", text: string) => { const found = readModel(at, text, offers, all); return typeof found === "string" ? no("wrong", found.replace(/^--\w+:? ?/, "").replace(/, or add its address with --provider.*$/s, "."), { at }) : found }
    const maker = read("maker", makerText.trim()), other = judgeText === null ? null : read("judge", judgeText.trim())
    const judge = other && !sameModel(other.choice, maker.choice) ? other : null
    return { maker: maker.choice, judge: judge?.choice ?? null, providers: Object.fromEntries([maker, judge].flatMap(item => (item?.provider && item.choice.provider ? [[item.choice.provider, item.provider]] : []))) }
  }

  const shape = (id: Id, work: (where: Where) => Promise<Shaped | null>): Promise<Resolution> => turn(async () => {
    const it = row(id), where = whereOf(it) ?? no("not-now", "This project is not set up yet. It needs a few answers first."), wanted = await work(where)
    if (wanted) {
      const { change, message, choice, name, yes } = wanted, done = await apply(where, change)
      if (!done.ok) no(done.problems.some(({ what }) => what.startsWith("this file has changed")) ? "changed" : "refused", sentence(done.problems))
      let now = valueOf(done)
      if (name) now = valueOf(await called(where, name.name, name))
      if (choice) now = valueOf(await keep(where, choice))
      // Only what the person read. When something else waits as well, that needs a yes of its own.
      if (yes && now.toApprove && same(now.asks, yes.asks)) valueOf(await approve(where, { digest: now.toApprove, by: yes.by, via: "app" }))
      if (it.ours && change.files.length) await commitAll(rootOf(where.tree), message)
      await readAll()
    }
    return known.get(id) ?? no("broken", "The factory files cannot be read any more.")
  })
  const rootOf = (tree: string): string => (basename(tree) === ".daychain" ? dirname(tree) : tree)
  const same = (...both: [readonly Ask[], readonly Ask[]]): boolean => { const [a, b] = both.map(asks => asks.map(({ key, project, after }) => JSON.stringify([key, project, after])).sort().join("\n")); return a === b }
  const write = (id: Id, change: Change, message: string): Promise<Resolution> => shape(id, async () => ({ change, message }))
  const took = (id: Id, message: string): Promise<Resolution> => turn(async () => {
    const it = row(id)
    if (it.ours && it.tree) await commitAll(rootOf(it.tree), message)
    await readAll()
    return known.get(id) ?? no("broken", "The factory files cannot be read any more.")
  })

  const place = (id: Id, path: string): Promise<void> => turn(async () => {
    const it = row(id), found = folderFault(path.trim(), home)
    if ("fault" in found) return no("refused", found.fault, { at: "folder" })
    const { folder } = found
    if (!isRepository(folder)) no("refused", `${folder} is no git repository yet, and the factory keeps work apart with git. Run "git init" there and make a first commit.`, { at: "folder" })
    const other = registry.all().find(item => item.id !== id && item.folder === folder)
    if (other) no("refused", `${folder} is the project ${other.name} already.`, { at: "folder" })
    if (it.folder === folder) return
    if (it.state === "set" && it.tree && basename(it.tree) !== ".daychain") {
      valueOf(await placeOf({ tree: it.tree, home }, it.part ?? no("not-now", "The factory files do not say yet which project this is."), folder))
      registry.change(id, { folder })
    } else if (it.folder !== null) no("not-now", `The record of this project belongs to ${it.folder}, and Daychain cannot follow a folder that was moved. Put it back there.`)
    else {
      const tree = treeIn(folder)
      registry.change(id, tree ? { state: "set", tree, folder: tree === folder ? null : folder } : { state: "new", folder })
    }
    await readAll()
  })

  // ── Away and back ──────────────────────────────────────────────────────────

  function archive(id: Id): void {
    if (id === DEMO.id) { settings.change({ demo: false }); return tell() }
    if (row(id).state === "making") no("not-now", "It is still being copied. Stop that first.")
    registry.change(id, { archived: row(id).archived ?? now() })
    again()
    tell()
  }
  function restore(id: Id): void {
    if (id === DEMO.id) { settings.change({ demo: true }); return tell() }
    row(id)
    registry.change(id, { archived: null })
    again()
    tell()
  }
  function remove(id: Id, name: string, by: Caller): Output<"jobs.get"> {
    if (id === DEMO.id) no("not-now", "The example cannot be removed, only put away: use projects.archive.")
    const it = row(id)
    if (it.state === "making") no("not-now", "It is still being copied. Stop that first.")
    if (name.trim() !== it.name) no("wrong", `Type the name of the project exactly as it is: ${it.name}`, { at: "name" })
    return jobs.start("projects.remove", { project: id, by, says: "Ending its engine." }, async job => {
      const resolution = known.get(id) ?? (it.tree && existsSync(it.tree) ? await resolve({ tree: it.tree, home }) : null), part = partIn(it, resolution?.inForce ?? resolution?.asked ?? null)
      registry.change(id, { archived: it.archived ?? now() })
      await turn(readAll)
      await engines.ended(id)
      job.say("Removing its record.")
      await turn(async () => {
        const shared = registry.all().some(other => other.id !== id && other.tree === it.tree)
        // The yes belongs to the factory. Another project of the same one still needs it.
        if (it.tree && !shared && existsSync(it.tree)) await withdraw({ tree: it.tree, home })
        if (resolution?.factory.id && part) dropRecord(engineFolder(home, resolution.factory.id, part.id))
        o.forget(id)
        registry.remove(id)
        adapters.get(id)?.close()
        adapters.delete(id)
        known.delete(id)
        for (const kind of ["key", "engine", "folder", "files", "sync", "credentials", "environment", "integrity", "image"]) troubles.clear(`${kind}:${id}`)
        await readAll()
      })
      const left = it.folder ?? it.tree
      log.add("info", "service", `The project ${id} was removed.`)
      job.say(left ? `It is removed. Its repository is still there: ${left}` : "It is removed.", 1)
      return { project: id, repository: left }
    })
  }
  /** Only ever a folder of an engine, and never one that a link leads to. */
  function dropRecord(folder: string): void {
    if (!existsSync(folder)) return
    const engines = realpathSync(join(home, "engines")), real = realpathSync(folder)
    if (dirname(real) !== engines || !real.startsWith(engines + sep)) throw new Error(`${folder} is not a record of Daychain, so it was left alone.`)
    rmSync(real, { recursive: true, force: true })
  }

  return {
    shown: () => [
      ...(settings.now().demo ? [{ ...DEMO, adapter: adapters.get(DEMO.id) ?? (adapters.set(DEMO.id, createFixture({ now })), adapters.get(DEMO.id)!) }] : []),
      ...registry.all().filter(({ archived }) => archived === null).map(it => ({ id: it.id, name: it.name, adapter: adapterOf(it) })),
    ],
    rows: registry.all, row, view: engines.view, offers: programs.offers, describe, create, setup, shape, write, took, place, archive, restore, remove,
    factory: id => known.get(id) ?? null, silent,
    read: id => turn(async () => {
      const where = whereOf(row(id))
      if (!where) return null
      if (!existsSync(where.tree)) no("not-now", `The folder of this project is not there: ${where.tree}`)
      // Also for a project that is put away, which readAll() leaves out.
      const resolution = await resolve(where).catch((error: Error) => no("broken", `The factory files cannot be read. ${error.message}`)), before = known.get(id)
      if (row(id).archived === null && (before?.inForce?.digest !== resolution.inForce?.digest || before?.toApprove !== resolution.toApprove || before?.state !== resolution.state)) await readAll()
      return resolution
    }),
    where: id => whereOf(row(id)),
    waitsFor, part(id) { const it = row(id), resolution = known.get(id); return resolution ? partIn(it, resolution.inForce) ?? partIn(it, resolution.asked) : null },
    found: (id, said) => foundIn(row(id), said),
    rename(id, name) {
      if (id === DEMO.id) no("not-now", "The example keeps its name.")
      row(id)
      registry.change(id, { name: name.trim() || no("wrong", "The project needs a name.", { at: "name" }) })
      again()
      tell()
    },
    refresh: () => turn(readAll),
    follow(hear) {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
    async start() {
      // Whatever was being copied when the service ended is only half there.
      // Only what an earlier run left: a project that somebody makes while the service still starts is being worked on.
      for (const it of registry.all()) if (it.state === "making" && !making.has(it.id)) {
        registry.remove(it.id)
        if (it.ours && it.folder && dirname(it.folder) === join(home, "projects")) for (const folder of [it.folder, `${it.folder}.new`]) rmSync(folder, { recursive: true, force: true })
        log.add("warning", "service", `Copying the project ${it.name} was cut off, so nothing of it was kept. Add it again.`)
      }
      // The looks go on also when the first one fails.
      timer = setInterval(again, o.lookEveryMs ?? 15_000)
      timer.unref?.()
      await quietly(() => turn(async () => {
        for (const it of registry.all()) if (it.state === "new" && it.said.began && it.folder && existsSync(it.folder)) try { await afterCut(it) } catch (error) { log.add("error", "service", `Setting up ${it.name} was cut off, and could not be finished: ${(error as Error).message}`) }
        await readAll()
      }))
    },
    async close() {
      closed = true
      if (timer) clearInterval(timer)
      for (const end of making.values()) end.abort()
      await last.catch(() => {})
      for (const adapter of adapters.values()) adapter.close()
    },
  }
}

/** The problems of a factory as one text for a person. */
export const sentence = (problems: Problem[]): string => problems.map(({ what, fix, file, line }) => `${file ? `${file}${line ? `:${line}` : ""}: ` : ""}${capital(what)}. ${fix}`).join(" ") || "It did not say why."
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).replace(/[.]$/, "")
export function valueOf<T>(result: Result<T>, code: "refused" | "changed" = "refused"): T { return result.ok ? result.value : no(code, sentence(result.problems)) }
/** A model as a person writes it, which readModel() of cli/ reads back to the same choice. */
export const idOf = ({ harness, provider, model }: { harness: string; provider: string | null; model: string }): string => (provider ? `${provider}/${model}` : model ? `${harness}/${model}` : harness)
/** What the app proposes: the first model that was found, and another one to judge it. */
export const usualMaker = (offers: Offer[]): string | null => { const offer = firstOf(offers); return offer?.model ? idOf(choiceOf(offer, offer.model)) : null }

/** The port stands in the command itself, because a start without one cannot be tried. */
function startOf(start: string | undefined): Pick<Said, "start" | "port"> {
  const command = start?.trim()
  if (!command) return {}
  const port = Number(/(?:--port[= ]|\bPORT=|-p[= ]?|:)(\d{2,5})\b/.exec(command)?.[1])
  return port > 0 && port < 65_536 ? { start: command, port } : no("wrong", "Say in the command on which port the product answers, for example: npm run dev -- --port 5173", { at: "start" })
}
function isBundle(file: string): boolean {
  const start = Buffer.alloc(16)
  try { const at = openSync(file, "r"); try { readSync(at, start, 0, 16, 0) } finally { closeSync(at) } } catch { return false }
  return /^# v[23] git bundle/.test(start.toString("latin1"))
}
