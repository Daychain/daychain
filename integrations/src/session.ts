// The three commands that other programs start for a session: the line at its beginning, the watcher, and the status line. None of them ever
// stops or slows a session, whatever goes wrong here.

import { join } from "node:path"
import type { KnownFactory } from "../../api/contract"
import { CallError } from "../../api/ends"
import { openConnections, type Desk } from "./connections"
import { clientHome, type Env, readPrivate, writePrivate } from "./files"
import { glanceLine, NOTICED, noticeOf, waitingLine, type Glance } from "./told"

export type Session = { env: Env; folder: string; as: string | null; at: string | null }
/** With the sign-in of the program, or none at all: what a session is told is only what its program may see. */
const deskOf = (s: Session): Desk => openConnections({ env: s.env, surface: "agent", timeoutMs: 1_500 })

/** One line or null, after at most `mostMs`. */
export async function sessionStart(s: Session, mostMs = 1_800): Promise<string | null> {
  const stop = new AbortController(), late = new Promise<null>(done => setTimeout(() => { stop.abort(); done(null) }, mostMs).unref())
  return Promise.race([late, (async () => {
    const desk = deskOf(s), factory = await desk.find(s.at, s.folder)
    if (!factory || factory.off || !s.as || !desk.signInOf(factory, s.as)) return null
    const client = await desk.client(factory, s.as)
    try { return waitingLine(await client.call("factory.status", {}, { signal: stop.signal })) } finally { client.close() }
  })().catch(() => null)])
}

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise(done => { if (signal.aborted) return done(); const timer = setTimeout(done, ms); signal.addEventListener("abort", () => { clearTimeout(timer); done() }, { once: true }) })

/** Tells everything that needs the person, one line each, until `signal`. A factory that is off is looked for again, quietly. */
export async function watch(s: Session, o: { signal: AbortSignal; tell(line: string, event: object): void; againMs?: number }): Promise<void> {
  const told = new Set<string>()
  while (!o.signal.aborted) {
    try {
      const desk = deskOf(s), factory = await desk.find(s.at, s.folder)
      if (factory && !factory.off && (s.as === null || desk.signInOf(factory, s.as))) {
        const client = await desk.client(factory, s.as)
        try {
          for await (const item of client.follow({ types: [...NOTICED] }, { signal: o.signal })) {
            if (!("id" in item)) continue
            const event = item.data as Parameters<typeof noticeOf>[0], line = noticeOf(event), key = `${event.type} ${event.project} ${event.id}`
            if (!line || (event.id && told.has(key))) continue
            told.add(key)
            o.tell(line, item.data as object)
          }
        } finally { client.close() }
      }
    } catch (error) {
      // Shut out: asking again every half minute would only fill its record.
      if (error instanceof CallError && ["signed-out", "role", "not-allowed"].includes(error.problem.code)) await pause(10 * 60_000, o.signal)
    }
    await pause(o.againMs ?? 30_000, o.signal)
  }
}

const glanceFile = (env: Env, factory: KnownFactory): string => join(clientHome(env), "last", `${factory.id}.json`)
/** The last known state and how old it is. Nothing is asked of the factory here, because a status line is drawn many times a minute. */
export async function glance(s: Session): Promise<{ line: string; old: boolean }> {
  const factory = await deskOf(s).find(s.at, s.folder)
  if (!factory) return { line: "", old: false }
  try { const it = JSON.parse(readPrivate(glanceFile(s.env, factory)) ?? "null") as Glance | null; if (it?.v === 1) return { line: glanceLine(it), old: Date.now() - it.at > 20_000 } } catch {}
  return { line: "daychain", old: true }
}
/** Asks the factory and keeps the answer for the next line. Only with a sign-in that is there: a status line makes none. */
export async function look(s: Session): Promise<void> {
  const desk = deskOf(s), factory = await desk.find(s.at, s.folder)
  if (!factory || factory.off) return
  const as = desk.signInOf(factory, null) ? null : s.as, keep = (it: Omit<Glance, "v" | "at" | "factory">): void => writePrivate(glanceFile(s.env, factory), `${JSON.stringify({ v: 1, at: Date.now(), factory: factory.name, ...it } satisfies Glance)}\n`)
  if (!desk.signInOf(factory, as)) return
  try {
    const client = await desk.client(factory, as)
    try { const { working, waiting, spend } = await client.call("factory.status", {}, { fields: ["working", "waiting.*.you", "spend"] }); keep({ on: true, working, waiting: waiting.filter(item => item.you).length, today: spend.today, limit: spend.limit }) } finally { client.close() }
  } catch { keep({ on: false, working: 0, waiting: 0, today: 0, limit: null }) }
}
