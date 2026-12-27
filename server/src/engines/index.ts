// All engines of this service: one process for each project of an approved factory, and never two for one. They share one amount of memory for
// their sealed computers, which the container engine itself keeps count of, so that a crash here loses nothing of that.

import { createHash } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineHold, EngineSnapshot } from "../../../engine/src/contract"
import { onlyNotInstalled } from "../../../engine/src/harness/program"
import type { Left } from "../../../engine/src/look/breakers"
import type { ResolvedFactory } from "../../../factory/src/contract"
import type { Log, SettingsNow, Troubles } from "../parts"
import type { Id, Millis } from "../protocol"
import { failing, type Try } from "./failing"
import { engineFolder } from "./folder"
import type { KeyRing } from "./keys"
import type { Programs } from "./programs"
import { createRun, type Pace, type Run, type RunView, NotYet, type Started } from "./run"
import { type EngineSocket, engineSocket } from "./socket"
import { steady } from "../steady"

/** One engine that should run. */
export type EngineOf = {
  /** The project as the service calls it. */
  id: Id
  name: string
  /** The folder with factory.yaml, and which project of it. */
  tree: string
  part: string
  /** The factory as this machine knows it, and the copy in force. */
  factory: { id: string; approved: ResolvedFactory }
}
export type Engines = {
  /** Which ones should run now. Whoever is not in the list any more is ended in good order. */
  want(all: EngineOf[]): void
  view(id: Id): RunView | null
  socket(id: Id): EngineSocket | null
  /** The path of the socket, for a port of api/. */
  door(id: Id): string | null
  /** Ends this one in good order and starts it again. */
  again(id: Id): Promise<void>
  /** Resolves when its process is gone. */
  ended(id: Id): Promise<void>
  /** A key was given, changed or taken away. Engines that run get it at once, and those that waited for it try again. */
  keysChanged(): Promise<void>
  /** Starts nothing new in any project and resolves when no step runs. The hold stays until release(). */
  quiet(): Promise<void>
  release(): void
  /** Ends all and starts them again, with what they are given at their start read anew. */
  allAgain(): Promise<void>
  follow(hear: (id: Id, view: RunView) => void): () => void
  close(): Promise<void>
}
export type EnginesOptions = {
  home: string
  settings: SettingsNow & { said(name: "computersMb"): boolean }
  log: Log
  troubles: Troubles
  keys: KeyRing
  /** The way to the vault and the connectors for the engines of this factory. */
  extend?: (factory: string) => { socket: string; token: string } | null
  programs: Pick<Programs, "childEnv"> & Partial<Pick<Programs, "account" | "ready">>
  /** The newest tries of a project, newest first. */
  tries?: (id: Id) => Try[]
  /** What starts one, before its arguments. */
  command?: string[]
  /** Makes what the engine needs besides keys, such as the image of its computers. Throws NotYet with a sentence when somebody has to do something. */
  prepare?: (engine: EngineOf, signal: AbortSignal) => Promise<void>
  pace?: Partial<Pace>
  now?: () => Millis
}

/** A file in holds/ keeps every engine from starting something new, also one that starts while it is there: engine/src/core/holds.ts. This name is ours. */
const HOLD = "service-restart"
const QUIET_LOOK_MS = 1_000, QUIET_ANSWER_MS = 30_000
/** How often each engine is asked which models it leaves alone. It leaves one alone for 30 seconds at least. */
const MODELS_LOOK_MS = 15_000

/** The service itself with the word for its hidden command, from source and as one compiled program. */
export const ownCommand = (): string[] => (import.meta.dir.startsWith("/$bunfs") ? [process.execPath, "engine"] : [process.execPath, join(import.meta.dir, "../main.ts"), "engine"])
export { engineFolder }
/** Its socket is in its folder, as when somebody starts it by hand. A path that is too long for a socket gets a short one instead. */
export const engineDoor = (home: string, factory: string, project: string): string => {
  const folder = engineFolder(home, factory, project), usual = join(folder, "engine.sock")
  return Buffer.byteLength(usual) <= 100 ? usual : join(home, "run", `${folder.slice(-8)}.sock`)
}
/** Factories of other people on this machine count for themselves. */
export const poolOf = (home: string): string => `service-${createHash("sha256").update(home).digest("hex").slice(0, 10)}`

type Kept = { of: EngineOf; run: Run; is?: RunView["is"]; broke?: string; socket: EngineSocket; door: string; tell: ((keys: Record<string, string>) => void) | null; end: AbortController }

export function openEngines(o: EnginesOptions): Engines {
  const { home, settings, log, troubles } = o, now = o.now ?? Date.now, command = o.command ?? ownCommand()
  const all = new Map<Id, Kept>(), ending = new Map<Id, Promise<void>>(), hearers = new Set<(id: Id, view: RunView) => void>(), hold = join(home, "holds", HOLD)
  let closed = false
  // One that a crash left behind would hold everything back for ever.
  rmSync(hold, { force: true })

  const part = (id: Id): string => `engine ${id}`
  const argsOf = ({ tree, part, factory }: EngineOf): string[] => {
    const state = engineFolder(home, factory.id, part), { zone, computersMb } = settings.now()
    return [tree, "--project", part, "--home", home, "--state", state, "--socket", engineDoor(home, factory.id, part), "--zone", zone, "--pool", poolOf(home), ...(settings.said("computersMb") ? ["--computers-mb", String(computersMb)] : [])]
  }

  async function begin(kept: Kept): Promise<Started> {
    const { of } = kept
    mkdirSync(dirname(kept.door), { recursive: true, mode: 0o700 })
    await o.prepare?.(of, kept.end.signal)
    const { values, missing } = await o.keys.of(of.factory, of.part)
    // It was taken away, or the service ends, while all that was made ready.
    kept.end.signal.throwIfAborted()
    if (missing.length) troubles.put({ id: `key:${of.id}`, kind: "model-key", project: of.id, what: `${of.name} lacks ${missing.map(({ name }) => name).join(", ")}.`, next: "Work that needs it waits, and goes on by itself once it is there.", fix: missing.map(({ says }) => says).join(" "), fixes: "person" })
    else troubles.clear(`key:${of.id}`)
    o.programs.ready?.()
    // Its own process group, so that Ctrl-C at the service is one signal and not two.
    const child = Bun.spawn([...command, ...argsOf(of)], { cwd: home, env: o.programs.childEnv(), stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true })
    const tell = (keys: Record<string, string>): void => { try { child.stdin.write(`${JSON.stringify({ keys, extend: o.extend?.(of.factory.id) ?? null })}\n`); void child.stdin.flush() } catch { /* It ended. That is noticed elsewhere. */ } }
    tell(values)
    kept.tell = tell
    let complaint = ""
    const lines = async (stream: ReadableStream<Uint8Array>, level: "info" | "warning"): Promise<void> => {
      for await (const line of linesOf(stream)) {
        const text = line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ /, "")
        if (level === "warning") complaint = `${complaint}${complaint ? "\n" : ""}${text}`.slice(-2_000)
        log.add(level, part(of.id), text)
      }
    }
    const read = Promise.all([lines(child.stdout, "info"), lines(child.stderr, "warning")]).catch(() => {})
    log.add("info", part(of.id), `Started as process ${child.pid}.`)
    return {
      pid: child.pid,
      exited: child.exited.then(async code => {
        if (kept.tell === tell) kept.tell = null
        // Whatever it started and left would work on unseen.
        try { process.kill(-child.pid, "SIGKILL") } catch {}
        await Promise.race([read, Bun.sleep(1_000)])
        log.add(code === 0 ? "info" : "warning", part(of.id), code === null ? "Ended by a signal." : `Ended with ${code}.`)
        return code
      }),
      signal: name => { try { process.kill(child.pid, name) } catch {} },
      complaint: () => complaint,
    }
  }

  function changed(kept: Kept, view: RunView): void {
    const { id, name } = kept.of, trouble = `engine:${id}`, why = plainly(view.why)
    // The log says why an engine is not there, not only that it ended. Each state once.
    if (view.is !== kept.is) {
      kept.is = view.is
      if (view.is === "waiting") log.add("warning", part(id), `${why} It is started again ${view.until === null ? "soon" : `in ${Math.max(1, Math.round((view.until - now()) / 1_000))} s`}.`)
      if (view.is === "stuck" || view.is === "silent") log.add("warning", part(id), why)
    }
    if (view.is === "up") {
      if (!view.slow) troubles.clear(trouble)
      heldBack(kept.of, view.snapshot!)
      if (view.slow) troubles.put({ id: trouble, kind: "engine-silent", project: id, what: `The engine of ${name} answers slowly.`, next: "Its work goes on. What is shown of it can be some seconds old.", fix: null, fixes: "factory" })
    } else if (view.is === "off") { troubles.clear(trouble); troubles.clear(`key:${id}`); for (const reason of ["model", "credentials", "environment", "integrity"]) troubles.clear(`${reason}:${id}`) }
    else if (view.is === "silent") troubles.put({ id: trouble, kind: "engine-silent", project: id, what: `The engine of ${name}: ${why || "It runs and does not answer."}`, next: view.strange ? "It is left running, and asked again every few seconds." : "It is ended and started again if it stays silent.", fix: null, fixes: "factory" })
    else if (view.is === "waiting") troubles.put({ id: trouble, kind: "engine-stopped", project: id, what: `The engine of ${name} has stopped. ${why}`, next: "It is started again by itself. Steps that were cut off are taken up again.", fix: null, fixes: "factory" })
    else if (view.is === "stuck") troubles.put({ id: trouble, kind: "engine-stopped", project: id, what: `The engine of ${name} cannot work. ${why}`, next: view.failures > 1 ? `It failed ${view.failures} times one after the other, so it is left alone until something changes.` : "It starts again by itself once that is put right.", fix: `Put right what it says, then start "engine ${id}" again.`, fixes: "person" })
    for (const hear of [...hearers]) try { hear(id, view) } catch {}
  }

  /** What the engine itself says is wrong. A person's pause, the limit and an update are meant, and no trouble. */
  function heldBack({ id, name }: EngineOf, { holds }: EngineSnapshot): void {
    const say = (reason: "credentials" | "environment" | "integrity", trouble: (hold: EngineHold) => Pick<Parameters<Troubles["put"]>[0], "kind" | "next" | "fix" | "fixes">): void => {
      const found = holds.find(hold => hold.reason === reason)
      if (found) troubles.put({ id: `${reason}:${id}`, project: id, what: `${name}: ${found.why}`, ...trouble(found) }); else troubles.clear(`${reason}:${id}`)
    }
    say("credentials", ({ why }) => ({ kind: "model-sign-in", next: "Work waits and goes on by itself after that.", fix: onlyNotInstalled(why) ? "Install the model program on the computer of the factory." : "Sign in to the model program again, or give its key again.", fixes: "person" }))
    say("environment", () => ({ kind: "computers", next: "It is tried again by itself.", fix: "Look whether Docker runs on the factory's computer.", fixes: "factory" }))
    say("integrity", () => ({ kind: "record", next: "Nothing new starts, so that nothing is lost.", fix: "Look at the record of the project, then let work go on.", fixes: "person" }))
  }

  function add(of: EngineOf): void {
    const door = engineDoor(home, of.factory.id, of.part), socket = engineSocket(() => door)
    const kept: Kept = { of, door, socket, tell: null, run: null!, end: new AbortController() }
    kept.run = createRun({
      begin: () => begin(kept), ask: ms => socket.hear(ms), changed: view => changed(kept, view), now,
      // Each fault once: the same one comes back at every look.
      broke: error => { if (kept.broke !== error.message) log.add("error", part(of.id), `The service could not follow this engine: ${error.message}`); kept.broke = error.message },
      ...(o.pace ? { pace: o.pace } : {}) })
    all.set(of.id, kept)
    // The same project can have been taken away a moment ago. Its old process has to be gone first.
    void (ending.get(of.id) ?? Promise.resolve()).then(() => { if (all.get(of.id) === kept && !closed) kept.run.start() })
  }
  function drop(id: Id): void {
    const kept = all.get(id)
    if (!kept) return
    all.delete(id)
    kept.end.abort()
    const gone = kept.run.stop().finally(() => { if (ending.get(id) === gone) ending.delete(id) })
    ending.set(id, gone)
  }
  const sameWork = (a: EngineOf, b: EngineOf): boolean => a.tree === b.tree && a.part === b.part && a.factory.id === b.factory.id

  /** Models that keep failing. The engine goes on with others and tries these again, so its state says nothing of it. An engine without this address is read by its tries. */
  async function modelsOf(kept: Kept): Promise<void> {
    const { id, name } = kept.of, trouble = `model:${id}`
    const found = kept.run.view().is === "up" ? await kept.socket.get<Left[]>("/breakers", 5_000).catch(() => o.tries ? failing(o.tries(id), now()) : null) : null
    if (all.get(id) !== kept || closed) return
    const left = (Array.isArray(found) ? found : []).filter(one => typeof one?.name === "string" && typeof one.says === "string")
    if (!left.length) return troubles.clear(trouble)
    // Without a sign-in no waiting helps. The program itself says whether somebody is signed in. A model at an address of its own has a key instead.
    for (const program of new Set(left.flatMap(one => /^([a-z-]+)\//.exec(one.name)?.[1] ?? []))) {
      const account = await o.programs.account?.(program === "claude" ? "claude-code" : program)
      if (all.get(id) !== kept || closed) return
      if (account?.state === "signed-out") return troubles.put({ id: trouble, kind: "model-sign-in", project: id, what: `${name}: ${account.says}`, next: "Work that needs it waits, and goes on by itself after that.", fix: `Sign the factory in: daychain accounts:sign-in ${account.program}`, fixes: "person" })
    }
    const says = left.map(one => `${one.name} is left alone for a while, because it failed${Number.isInteger(one.failures) && one.failures > 1 ? ` ${one.failures} times in a row` : ""}. ${one.says.replace(/[.\s]+$/, "").slice(0, 400)}.`)
    troubles.put({ id: trouble, kind: "other", project: id, what: `${name}: ${says.join(" ")}`, next: "It is tried again by itself. Steps for other models go on.", fix: null, fixes: "factory" })
  }
  const look = steady({ says: "The engines could not be asked for their models", tell: (level, line) => log.add(level, "engines", line) })
  let asking = false
  const models = setInterval(() => {
    if (asking) return
    asking = true
    void look(() => Promise.all([...all.values()].map(modelsOf))).finally(() => (asking = false))
  }, o.pace?.look ?? MODELS_LOOK_MS)
  models.unref()

  const engines: Engines = {
    want(list) {
      if (closed) return
      for (const id of [...all.keys()]) if (!list.some(of => of.id === id)) drop(id)
      for (const of of list) {
        const kept = all.get(of.id)
        if (kept && !sameWork(kept.of, of)) drop(of.id)
        else if (kept) {
          const other = kept.of.factory.approved.digest !== of.factory.approved.digest
          kept.of = of
          // An engine that runs sees by itself that the factory changed, and takes it at a moment when no step runs. New providers may need new keys.
          if (other) void o.keys.of(of.factory, of.part).then(({ values }) => kept.tell?.(values)).catch(() => {})
          if (other) kept.run.wake().catch(() => {})
          continue
        }
        add(of)
      }
    },
    view: id => all.get(id)?.run.view() ?? null,
    socket: id => all.get(id)?.socket ?? null,
    door: id => all.get(id)?.door ?? null,
    async again(id) {
      const kept = all.get(id)
      if (!kept) return
      const before = kept.run.view().pid
      await kept.run.wake({ anew: true })
      while (before !== null && !closed && all.get(id) === kept && kept.run.view().pid === before) await Bun.sleep(50)
    },
    async ended(id) { await ending.get(id) },
    async keysChanged() {
      await Promise.all([...all.values()].map(async kept => {
        const { values, missing } = await o.keys.of(kept.of.factory, kept.of.part)
        kept.tell?.(values)
        if (!missing.length) troubles.clear(`key:${kept.of.id}`)
        await kept.run.wake()
      }))
    },
    async quiet() {
      mkdirSync(join(home, "holds"), { recursive: true, mode: 0o700 })
      writeFileSync(hold, "", { mode: 0o600 })
      const busy = async ({ run, socket }: Kept): Promise<boolean> => {
        if (run.view().pid === null) return false
        // Asked after the file was there. An engine looks at it in the same moment in which it takes work, so this answer is the last word.
        const found = await socket.look(QUIET_ANSWER_MS)
        return found === null ? run.view().pid !== null : found.working > 0
      }
      while (!closed && (await Promise.all([...all.values()].map(busy))).some(Boolean)) await Bun.sleep(o.pace?.look ?? QUIET_LOOK_MS)
    },
    release: () => rmSync(hold, { force: true }),
    async allAgain() {
      await engines.quiet()
      await Promise.all([...all.keys()].map(id => engines.again(id)))
      engines.release()
    },
    follow(hear) {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
    async close() {
      closed = true
      clearInterval(models)
      for (const { end } of all.values()) end.abort()
      await Promise.all([...[...all.values()].map(({ run }) => run.stop()), ...ending.values()])
    },
  }
  return engines
}

/** An engine that ends on purpose says why in a sentence. One that broke leaves lines for whoever repairs it, and those belong into the log. */
export const plainly = (why: string): string => (/^\s+at |^\s*\d+ \|/m.test(why) ? "It broke, and the log has the reason." : why.split("\n").slice(-3).join(" ").slice(-600))

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let left = ""
  for await (const part of stream) {
    left += decoder.decode(part, { stream: true })
    for (let end = left.indexOf("\n"); end >= 0; end = left.indexOf("\n")) { if (left.slice(0, end).trim()) yield left.slice(0, end); left = left.slice(end + 1) }
    // Somebody who never ends a line must not fill the memory.
    if (left.length > 100_000) { yield left; left = "" }
  }
  if (left.trim()) yield left
}
export { NotYet }
