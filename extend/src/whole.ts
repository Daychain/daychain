// Everything a factory gets from here, for as long as it runs: its connectors with the
// vault behind them, and the part with which it extends itself. The service has one for
// each factory. Files that change reach the vault and the connectors only through
// follow(), and every way to change them here ends with it, so nobody can forget it.

import { join } from "node:path"
import { same } from "../../factory/src/files"
import { State } from "../../factory/src/state"
import type { Use } from "../../vault/contract"
import { bad } from "../../engine/src/tools/result"
import type { Connectors, ConnectorTool, Extended, ExtendedOptions, Id, Resolution, ResolvedConnector, Result } from "../contract"
import { openGrow } from "../grow"
import { entryOf } from "./catalogue"
import { readEntry } from "./connect/entry"
import { openConnectors, sameConnectors } from "./connect/run"
import { tryConnector, usesOfTrial } from "./connect/try"
import { uses } from "./connect/uses"
import * as files from "../../factory/src/index"

type Draft = Parameters<Extended["try"]>[0]
const withoutKey = ({ name, entry }: Draft): Draft => { const { key: _, ...extras } = entry["x-daychain"] ?? {}; return { name, entry: { ...entry, "x-daychain": extras } } }

/** Calls that run may end before the connectors are opened again with what was approved. */
const PATIENCE_MS = 60_000

export async function openExtend(options: ExtendedOptions): Promise<Extended> {
  const { where, vault, workshop, strangers, now = Date.now } = options, factory: Id = new State(where).meet(), folder = join(where.home, "factories", factory)
  let resolution: Resolution = await files.resolve(where), approved: ResolvedConnector[] | null = null, connectors: Connectors | null = null, closed = false

  // ── What the vault allows ──────────────────────────────────────────────────

  const trials = new Set<Use[]>()
  /** allow() replaces every rule of a factory, so only this one place calls it. A list that the vault does not take leaves none behind, and not the ones of before. */
  const permit = (): void => {
    try { vault.allow(factory, closed ? [] : [...(resolution.inForce ? uses(resolution.inForce) : []), ...(options.beside?.() ?? []), ...[...trials].flat()]) } catch (error) { vault.allow(factory, []); throw error }
  }

  // ── The connectors in force ────────────────────────────────────────────────

  const read = new Set<number>()
  let running = 0, last: Promise<unknown> = Promise.resolve(), idle = Promise.withResolvers<void>()
  /** One after the other: two changes at once would open the connectors twice. */
  const turn = <T>(work: () => Promise<T>): Promise<T> => { const mine = last.then(work, work); last = mine.catch(() => {}); return mine }
  /** Waits while they are opened again, and keeps them open while it uses them. */
  async function using<T>(work: (now: Connectors) => Promise<T>): Promise<T> {
    for (;;) { const before = last; if (connectors) break; await before; if (!connectors && last === before) throw new Error("The connectors of this factory are not open.") }
    running++
    try { return await work(connectors!) } finally { if (--running === 0) { idle.resolve(); idle = Promise.withResolvers() } }
  }
  async function reopen(): Promise<void> {
    const wanted = (resolution.inForce?.connectors ?? []), old = connectors
    if (old && approved && sameConnectors(approved, wanted)) return
    connectors = null
    if (old) {
      let timer: ReturnType<typeof setTimeout> | undefined
      if (running) await Promise.race([idle.promise, new Promise<void>(done => { timer = setTimeout(done, PATIENCE_MS) })])
      clearTimeout(timer)
      await old.close()
    }
    const { container, privateTerms = [], inside, about, ask, keep, clock } = options
    connectors = await openConnectors({ factory, approved: wanted, door: vault.door, hide: text => vault.hide(text), folder: join(folder, "connectors"), privateTerms, about, container, ask, keep, ...(inside ? { inside } : {}), ...(clock ? { clock } : {}) })
    approved = wanted
  }
  const follow = (): Promise<Resolution> => turn(async () => {
    if (closed) return resolution
    resolution = await files.resolve(where)
    permit()
    await reopen()
    return resolution
  })

  /** Whether this very connector is approved: the same address, headers, program, hosts and key. What agents may do there is not asked for by looking. */
  const agreed = ({ name, entry }: Draft): boolean => {
    const { connector } = readEntry(name, entry), one = (resolution.inForce?.connectors ?? []).find(item => item.name === name)
    const place = ({ url, headers, image, hosts, key }: ResolvedConnector): unknown => ({ url, headers, image, hosts, key })
    return connector !== null && one !== undefined && one.pin !== null && same(place(connector), place(one))
  }
  /** Whether its answers hold words by people outside. What is not known counts as yes. */
  const strange = (name: string): boolean => { const found = approved?.find(item => item.name === name); return !found || (entryOf(found)?.strangers ?? true) }
  /** Goes on working when the connectors are opened again during a session, with what counts then. */
  const lasting = (tool: ConnectorTool, from: Connectors): ConnectorTool => ({
    ...tool,
    run: (ctx, args) => using(async now => {
      const same = now === from ? tool : (await now.tools(ctx.grant)).find(({ name }) => name === tool.name)
      if (!same) return bad("This cannot be used any more. Go on without it.")
      if (strange(tool.name.split(".")[0]!)) read.add(ctx.grant.attempt)
      return same.run(ctx, args)
    }),
  })

  const grow = openGrow({ where, folder: join(folder, "grow"), workshop, strangers: attempt => read.has(attempt) || strangers(attempt), now })
  /** After something that can have changed the files. */
  const then = async <T>(work: Promise<T>): Promise<T> => { try { return await work } finally { await follow() } }
  const changed = async (work: Promise<Result<Resolution>>): Promise<Result<Resolution>> => { const done = await work, now = await follow(); return done.ok ? { ok: true, value: now } : done }

  permit()
  await turn(reopen)

  return {
    factory, where, vault,
    resolution: () => resolution,
    follow,
    apply: change => changed(files.apply(where, change)),
    approve: given => changed(files.approve(where, given)),
    choose: given => changed(files.choose(where, given)),
    tools: async grant => [...await using(async now => (await now.tools(grant)).map(tool => lasting(tool, now))), grow.tool],
    async try(asked, by) {
      const draft = /^person:./.test(by ?? "") || agreed(asked) ? asked : withoutKey(asked), mine = usesOfTrial(draft)
      try {
        if (mine.length) { trials.add(mine); permit() }
        return await tryConnector(draft, { door: vault.door, factory, container: options.container, ...(options.inside ? { inside: options.inside } : {}) })
      } finally { if (trials.delete(mine)) permit() }
    },
    settle: (call, answer, by) => using(now => now.settle(call, answer, by)),
    answers(task, reader) {
      const found = connectors?.answers(task, reader) ?? []
      if (reader && found.some(call => strange(call.connector))) read.add(reader.attempt)
      return found
    },
    state: () => connectors?.state() ?? [],
    calls: ask => connectors?.calls(ask) ?? [],
    pause: (name, by) => using(async now => now.pause(name, by)),
    resume: (name, by) => using(async now => now.resume(name, by)),
    grow: {
      tool: grow.tool, missing: grow.missing, wishes: grow.wishes, proposal: grow.proposal, used: grow.used, usage: grow.usage,
      work: wish => then(grow.work(wish)), settle: (id, yes, by) => changed(grow.settle(id, yes, by)), undo: (id, by) => changed(grow.undo(id, by)), tidy: () => then(grow.tidy()),
      close: () => { /* close() of the whole does it. */ },
    },
    close: () => turn(async () => {
      if (closed) return
      closed = true
      // First the keys: whatever still runs gets none any more.
      permit()
      const open = connectors
      connectors = null
      await open?.close()
      grow.close()
    }),
  }
}
