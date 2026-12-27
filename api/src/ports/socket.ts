// Talking to an engine over its private socket: asking, doing one thing, and following what happens.

import type { ActionResult, EngineAction, EngineEvent, EngineSnapshot } from "../../../engine/src/contract"
import type { Along } from "../../contract"
import { refuse, Unsure } from "../refuse"

const ASK_MS = 20_000, ACT_MS = 60_000
const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? (error as Error | null)?.name ?? "")
/** Nothing had gone out yet when these come. */
const NOBODY = ["ConnectionRefused", "FailedToOpenSocket", "ENOENT", "ECONNREFUSED", "EACCES"]

export type Socket = {
  get<T>(path: string, signal?: AbortSignal): Promise<T>
  /** Null: there is no such thing. */
  find<T>(path: string, signal?: AbortSignal): Promise<T | null>
  raw(path: string, signal?: AbortSignal): Promise<Response | null>
  /** `as`: "person:anna", or "program:desk.for.anna". */
  act(action: EngineAction, as: string, along?: Along): Promise<ActionResult>
  follow(after: number, signal: AbortSignal): AsyncIterable<EngineEvent>
  snapshot(): Promise<EngineSnapshot>
}

/** Many who ask at the same moment get one answer, and nobody gets one that was begun before they asked. */
export function shared<T>(work: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null, next: Promise<T> | null = null
  const begin = (): Promise<T> => { const mine = work().finally(() => { if (running === mine) running = null }); running = mine; return mine }
  // The first of one moment starts it, and whoever comes later in the same moment is in time for it.
  let early: Promise<T> | null = null
  return () => {
    if (early) return early
    if (running) return next ??= running.then(() => {}, () => {}).then(() => { next = null; return begin() })
    early = Promise.resolve().then(() => { early = null; return begin() })
    return early
  }
}

export function openSocket(name: string, unix: string): Socket {
  const silent = (): never => refuse("engine-silent", `The engine of "${name}" does not answer. Nothing is lost: it goes on where it was when it is there again.`, { retry: 5 })
  const go = async (path: string, signal?: AbortSignal): Promise<Response> => {
    const limit = AbortSignal.timeout(ASK_MS)
    try { return await fetch(`http://engine${path}`, { unix, signal: signal ? AbortSignal.any([signal, limit]) : limit }) } catch (error) { if (signal?.aborted) throw error; return silent() }
  }
  const read = async <T>(path: string, answer: Response): Promise<T> => {
    // It is there and cannot be shown, and the engine says why.
    if (answer.status === 409) { const { error } = await answer.json().catch(() => ({})) as { error?: string }; return refuse("refused", error || "The engine cannot show this.") }
    if (!answer.ok) { await answer.body?.cancel().catch(() => {}); return answer.status >= 500 ? silent() : refuse("broken", `The engine did not understand ${path.split("?")[0]}.`) }
    try { return await answer.json() as T } catch { return silent() }
  }
  const socket: Socket = {
    get: async (path, signal) => read(path, await go(path, signal)),
    async find(path, signal) { const answer = await go(path, signal); if (answer.status === 404) { await answer.body?.cancel().catch(() => {}); return null } return read(path, answer) },
    async raw(path, signal) { const answer = await go(path, signal); if (answer.ok) return answer; await answer.body?.cancel().catch(() => {}); return answer.status === 404 ? null : silent() },
    async act(action, as, along = {}) {
      const [actor = as, person] = as.startsWith("program:") ? as.split(".for.") : [as], who = { actor, ...(person === undefined ? {} : { for: `person:${person}` }) }
      let answer: Response
      try { answer = await fetch("http://engine/actions", { unix, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...who, ...along, action }), signal: AbortSignal.timeout(ACT_MS) }) } catch (error) {
        // Whoever only asked what would happen has changed nothing, however far it came.
        if (NOBODY.includes(codeOf(error)) || along.try) return silent()
        throw new Unsure("engine-silent", `The line to the engine of "${name}" broke in the middle. Nobody knows whether it was done. Look at how things are before you try it again with a new key.`)
      }
      if (!answer.ok) { const { error } = await answer.json().catch(() => ({ error: "" })) as { error?: string }; return answer.status >= 500 ? refuse("broken", "The engine could not carry it out.") : refuse("refused", String(error ?? "") || "The engine refused it.") }
      return await answer.json() as ActionResult
    },
    async *follow(after, signal) {
      const answer = await fetch(`http://engine/stream?after=${after}`, { unix, signal }).catch(() => silent())
      if (!answer.ok || !answer.body) return silent()
      let rest = ""
      const words = new TextDecoder()
      for await (const chunk of answer.body as unknown as AsyncIterable<Uint8Array>) {
        rest += words.decode(chunk, { stream: true })
        for (let end = rest.indexOf("\n\n"); end >= 0; end = rest.indexOf("\n\n")) {
          const data = rest.slice(0, end).split("\n").find(line => line.startsWith("data: "))
          rest = rest.slice(end + 2)
          if (data) yield JSON.parse(data.slice(6)) as EngineEvent
        }
      }
    },
    snapshot: shared(() => socket.get<EngineSnapshot>("/snapshot")),
  }
  return socket
}
