// What the command-line harnesses share: a private folder, one process group,
// one event stream, and a refusal to start unless the program is locked down.

import { mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import type { HarnessCaps, HarnessProvider, ModelPick, Price, Provider, Session, SessionEvent, SessionSpec } from "../contract.ts"
import type { Sources } from "../route/sources.ts"
import type { Clock } from "../tools/clock.ts"
import { createChannel } from "./channel.ts"
import { type Child, outputOf, startChild } from "./child.ts"
import { jailed } from "./jail.ts"
import { endLeftovers, noteSession } from "./leftovers.ts"
import { type Gateway, lockFault } from "./lock.ts"

export type { Price }

const NOT_INSTALLED = " is not installed."
/**
 * Whether nothing is wrong with the model programs but that they are not there. Then there is nothing to sign in to. The reason can stand
 * behind other words, and several of them one after the other.
 */
export const onlyNotInstalled = (why: string): boolean => { const parts = why.split(/ is not installed\.(?: |$)/); return parts.length > 1 && parts.at(-1) === "" && !parts.some(part => part.includes(". ")) }

export type ProgramOptions = {
  /** How to start the program, for example ["claude"]. The first part is an absolute path or found on `env.PATH`. */
  command: string[]
  /** Everything the program sees of the environment. See `minimalEnv`. */
  env: Record<string, string>
  /** Folder in which every session gets its own private folder. */
  scratch: string
  clock: Clock
  /** The providers of the profile, for picks that name one. The same object goes to the engine. */
  sources?: Sources
  /** One address for every pick that names no provider. Without it the program uses its own sign-in. */
  gateway?: Gateway
  price?(model: string): Price | null
  /** How long a program may say nothing at all, in place of its own `silentMs`. */
  silentMs?: number
}

export type Ended = Extract<SessionEvent, { type: "ended" }>

export type Reading =
  | Exclude<SessionEvent, { type: "ended" }>
  /** The program took in a message that was sent to it. */
  | { type: "heard" }
  | { type: "final"; why: Ended["why"]; detail: string }
  /** The program has or used something that is not the factory's. The session is stopped at once. */
  | { type: "unlocked"; detail: string }

/** Reads one program's output for one session. */
export type Dialect = {
  read(message: Record<string, any>): Reading[]
  /** The line that puts a message to a running session, or null when that is not possible. */
  steer: ((text: string) => string) | null
  /** The line that ends the running turn but lets the program report its cost. */
  interrupt: string | null
  /** Whether it is waiting for a tool, and so for the factory, not for the model. */
  busy?(): boolean
}

export type Launch = { command: string[]; env: Record<string, string>; input: string }

export type Program = {
  id: string
  /** The languages it can ask a model in. */
  speaks: Provider["speaks"][]
  /** Whether it can work without a provider. */
  signsIn: boolean
  /** Whether it says by itself what a session costs, at the price of the models it knows. */
  tellsCost: boolean
  /** Whether a running session can take a message. */
  steer: boolean
  /** Left out: its silence means nothing. Otherwise so long nothing at all from it, while no tool is at work, means that the provider holds the line and never answers. */
  silentMs?: number
  /** Built-in tools that stay but can reach nothing. */
  harmless: string[]
  /** Where it keeps its sign-in, given its environment. Everything else of the machine's owner stays closed to it. */
  own(env: Record<string, string>): string[]
  /** A reason not to use it at all, found without starting it. */
  objection?(): Promise<string | null>
  /** `dir` is private to the session; `cwd` is empty and is where the program runs. */
  launch(spec: SessionSpec, gateway: Gateway | undefined, dir: string, cwd: string): Promise<Launch>
  dialect(spec: SessionSpec): Dialect
}

const reportMs = 3_000
const probeMs = 60_000

export const toolPrefix = "mcp__daychain__"
export const tokenVariable = "DAYCHAIN_TOOL_TOKEN"
export const keyVariable = "DAYCHAIN_MODEL_KEY"

/** What the program prints for a short question about itself, asked inside the same fence as its work. */
export async function askProgram({ command, scratch }: Pick<ProgramOptions, "command" | "scratch">, own: string[], args: string[], env: Record<string, string>): Promise<string | null> {
  const dir = await mkdtemp(join(scratch, "ask-"))
  try {
    return await outputOf(jailed([...command, ...args], { dir, own, gateway: null, tools: null, path: env["PATH"] ?? "" }), dir, { ...env, TMPDIR: dir })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function createProgram(program: Program, options: ProgramOptions): HarnessProvider {
  const { clock } = options
  const checked = new Map<string, Promise<HarnessCaps>>()
  let cleared = false
  /** A model that was given up on although it may only have been slow gets twice the time next time. */
  const patience = new Map<string, number>()
  const priceOf = (pick: ModelPick): Price | null => (pick.provider ? null : options.price?.(pick.model)) ?? options.sources?.facts(pick).price ?? null

  function refuses(pick: ModelPick): string | null {
    const speaks = options.sources?.speaks(pick) ?? null, name = pick.model || "its model"
    if (pick.provider && speaks === null) return `${program.id} was not told where to find the provider ${pick.provider}.`
    if (speaks !== null && !program.speaks.includes(speaks)) return `${program.id} cannot use ${name} from ${pick.provider}: that provider understands the ${speaks} way of asking, and ${program.id} only the ${program.speaks.join(" and ")} way. Use another program for it.`
    if (!pick.provider && !program.signsIn && options.gateway === undefined) return `${program.id} has no sign-in of its own, so ${name} needs a provider.`
    return null
  }

  /** Remembered per build of the program, per model and per language, because they decide which tools it offers. */
  async function check(model: string, speaks: Provider["speaks"] | null): Promise<HarnessCaps> {
    // Nothing starts before what an engine that was killed left behind has stopped spending.
    if (!cleared) endLeftovers(options.scratch, `${program.id}-`)
    cleared = true
    const no = (reason: string, version = ""): HarnessCaps => ({ ok: false, reason, version, steer: false, metered: false, toolsOff: false })
    const file = Bun.which(options.command[0]!, { PATH: options.env["PATH"] ?? "" })
    if (file === null) return no(`${options.command[0]}${NOT_INSTALLED}`)
    const real = await realpath(file)
    const { size, mtimeMs } = await stat(real)
    const key = `${real} ${size} ${mtimeMs} ${model} ${speaks}`
    let known = checked.get(key)
    if (known === undefined) {
      known = (async () => {
        const name = ((await askProgram(options, program.own(options.env), ["--version"], options.env)) ?? "").trim().split("\n")[0]!
        if (name === "") return no(`${program.id} does not start.`)
        const objection = (await program.objection?.()) ?? (await lockFault({ clock, harmless: program.harmless, converse: (gateway, tools) => rehearse(model, speaks === null ? gateway : { ...gateway, speaks }, tools) }))
        return objection === null ? { ok: true, reason: "", version: name, steer: program.steer, metered: options.gateway !== undefined, toolsOff: true } : no(`${program.id} cannot be used safely. ${objection}`, name)
      })().catch((error: Error) => no(`${program.id} could not be checked: ${error.message}`))
      checked.set(key, known)
      // A failure may pass, for example after a sign-in, so it is looked at again next time.
      void known.then((caps) => caps.ok || checked.delete(key))
    }
    return known
  }

  /** One throwaway conversation with our own endpoint, started exactly as a real session is. */
  async function rehearse(model: string, gateway: Gateway, tools: SessionSpec["tools"]): Promise<string> {
    const spec: SessionSpec = { attempt: 0, pick: { harness: program.id, model, effort: "" }, system: "Say ok.", brief: "Say ok.", tools, limits: { minutes: 1, turns: 1, usd: 1 } }
    const talk = converse(spec, gateway, () => {})
    const cancel = clock.after(probeMs, () => void talk.stop("The check took too long."))
    const end = await talk.done
    cancel()
    return end.detail
  }

  function converse(spec: SessionSpec, gateway: Gateway | undefined, emit: (event: Exclude<SessionEvent, Ended>) => void) {
    const dialect = program.dialect(spec)
    // A program knows the prices of its own maker, not those of another address. There only the price that somebody gave counts.
    const charge = spec.pick.provider ? byList(gateway?.facts?.price ?? null) : payAsItGoes(priceOf(spec.pick))
    let child: Child | null = null
    let final: Omit<Ended, "type"> | null = null
    let stopped: string | null = null
    let unlocked: string | null = null
    let silent: string | null = null
    let quiet = (): void => {}
    // Hardware of the owner may need long for a long question, and nobody else waits for it.
    const name = `${spec.pick.provider ?? ""}/${spec.pick.model}`, first = options.silentMs ?? program.silentMs, most = first === undefined || (spec.pick.provider && options.sources?.local(spec.pick)) ? null : patience.get(name) ?? first
    const listen = (running: Child): void => {
      quiet()
      if (most !== null) quiet = clock.after(most, () => {
        if (dialect.busy?.()) return listen(running)
        patience.set(name, most * 2)
        silent = `Nothing came back for ${most < 60_000 ? `${Math.round(most / 1000)} seconds` : `${Math.round(most / 60_000)} minutes`}, so it was given up.`
        void running.kill()
      })
    }
    // The brief itself is the first message a steerable program has to take in.
    let unheard = dialect.steer === null ? 0 : 1
    const reported = Promise.withResolvers<void>()
    const launched = Promise.withResolvers<void>()

    /** Lets a finished program close by itself, but not for long. */
    const wrapUp = (running: Child) => {
      running.endInput()
      const cancel = clock.after(reportMs, () => void running.kill())
      void running.exited.then(cancel)
    }

    const take = (running: Child, reading: Reading) => {
      // What a program does after it broke the rules no longer counts.
      if (unlocked !== null) return
      if (reading.type === "heard") {
        unheard = Math.max(0, unheard - 1)
        final = null
      } else if (reading.type === "final") {
        final = { why: reading.why, detail: reading.detail }
        reported.resolve()
        // A message that came in just before the end still gets its turn.
        if (unheard === 0 || stopped !== null || reading.why !== "final") wrapUp(running)
        else clock.after(reportMs, () => final !== null && wrapUp(running))
      } else if (reading.type === "unlocked") {
        unlocked = reading.detail
        void running.kill()
      } else {
        const event = reading.type === "usage" ? charge(reading) : reading
        if (event !== null) emit(event)
      }
    }

    async function run(): Promise<Omit<Ended, "type">> {
      const dir = await mkdtemp(join(options.scratch, `${program.id}-`))
      const cwd = join(dir, "empty")
      try {
        noteSession(dir, null)
        await mkdir(cwd)
        const launch = await program.launch(spec, gateway, dir, cwd)
        if (stopped !== null) return { why: "stopped", detail: stopped }
        const temporary = join(dir, "tmp"), env: Record<string, string> = { ...options.env, ...launch.env, TMPDIR: temporary }
        await mkdir(temporary)
        const running = startChild({ command: jailed(launch.command, { dir, own: program.own(env), gateway: gateway?.url ?? null, tools: spec.tools.url, path: env["PATH"] ?? "" }), cwd, env, clock })
        child = running
        noteSession(dir, running.pid)
        running.write(launch.input)
        launched.resolve()
        if (dialect.steer === null) running.endInput()
        listen(running)
        for await (const line of running.lines) {
          listen(running)
          const message = parse(line)
          if (message !== null) for (const reading of dialect.read(message)) take(running, reading)
        }
        const code = await running.exited
        if (unlocked !== null) return { why: "unavailable", detail: unlocked }
        if (final?.why === "unavailable") return final
        if (stopped !== null) return { why: "stopped", detail: stopped }
        if (silent !== null && final === null) return { why: "unavailable", detail: silent }
        return final ?? { why: "crash", detail: `${program.id} ended without an answer (exit code ${code}). ${running.complaint().slice(-600)}`.trim() }
      } finally {
        quiet()
        launched.resolve()
        await child?.kill()
        await rm(dir, { recursive: true, force: true })
      }
    }

    const done = run().catch((error: Error): Omit<Ended, "type"> => ({ why: "crash", detail: `${program.id} could not run: ${error.message}` }))
    return {
      done,
      async send(text: string) {
        if (dialect.steer === null) throw new Error(`${program.id} cannot take a message while it works.`)
        await launched.promise
        if (child === null || final !== null || stopped !== null || unlocked !== null) throw new Error("This session is not running.")
        unheard++
        child.write(dialect.steer(text))
      },
      async stop(why: string) {
        stopped ??= why
        if (child !== null && final === null && unlocked === null && dialect.interrupt !== null) {
          child.write(dialect.interrupt)
          const cancel = clock.after(reportMs, reported.resolve)
          await Promise.race([reported.promise, child.exited])
          cancel()
        }
        await child?.kill()
        await done
      },
    }
  }

  return {
    id: program.id,
    probe: () => check("", null),
    refuses,
    prices: pick => (!pick.provider && program.tellsCost) || priceOf(pick) !== null,
    start(spec): Session {
      const events = createChannel<SessionEvent>()
      const inner = Promise.withResolvers<ReturnType<typeof converse> | null>()
      let stopped: string | null = null
      void (async () => {
        const { sources } = options, unfit = refuses(spec.pick)
        const caps = unfit === null ? await check(spec.pick.model, sources?.speaks(spec.pick) ?? null) : null
        let fault = unfit ?? (caps!.ok ? null : caps!.reason), gateway = options.gateway
        if (fault === null && spec.pick.provider) try { gateway = (await sources!.connect(spec.pick)) ?? undefined } catch (error) { fault = (error as Error).message }
        if (fault !== null || stopped !== null) {
          inner.resolve(null)
          return fault === null ? { why: "stopped" as const, detail: stopped! } : { why: "unavailable" as const, detail: fault }
        }
        events.push({ type: "started" })
        const talk = converse(spec, gateway, events.push)
        inner.resolve(talk)
        // Whatever a program or a service complains about, it never repeats the key or the token to others.
        const hidden = [gateway?.key, spec.tools.token].filter((secret): secret is string => Boolean(secret) && secret!.length >= 8)
        const end = await talk.done
        return { ...end, detail: hidden.reduce((text, secret) => text.replaceAll(secret, "[removed]"), end.detail) }
      })().then((end) => {
        events.push({ type: "ended", ...end })
        events.close()
      })
      return {
        events,
        async send(text) {
          const talk = await inner.promise
          if (talk === null) throw new Error("This session is not running.")
          await talk.send(text)
        },
        async stop(why) {
          stopped ??= why
          await (await inner.promise)?.stop(why)
        },
      }
    },
  }
}

type Usage = Extract<SessionEvent, { type: "usage" }>

/**
 * Some programs give the tokens of each reply but the money only at the end. Priced from the list right away, a session that is cut
 * off has still been counted, and a limit holds while it works. What the program says at the end then only adds what is missing.
 */
export function payAsItGoes(price: Price | null): (usage: Usage) => Usage | null {
  let ahead = 0
  return (usage) => {
    if (usage.cost === 0) {
      const cost = listPrice(price, usage)
      ahead += cost
      return { ...usage, cost }
    }
    const missing = Math.max(0, usage.cost - ahead)
    ahead = Math.max(0, ahead - usage.cost)
    return missing === 0 && usage.fresh + usage.cached + usage.output === 0 ? null : { ...usage, cost: missing }
  }
}

/** For a provider of the profile. What the program itself thinks it costs does not count. */
const byList = (price: Price | null) => (usage: Usage): Usage | null => (usage.cost > 0 && usage.fresh + usage.cached + usage.output === 0 ? null : { ...usage, cost: listPrice(price, usage) })

const listPrice = (price: Price | null, { fresh, cached, output }: Usage): number => (price === null ? 0 : (fresh * price.fresh + cached * price.cached + output * price.output) / 1e6)

function parse(line: string): Record<string, any> | null {
  if (!line.startsWith("{")) return null
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

/** Shows a tool as the factory names it, or null when it is the program's own. */
export const factoryName = (name: string) => (name.startsWith(toolPrefix) ? name.slice(toolPrefix.length) : null)
