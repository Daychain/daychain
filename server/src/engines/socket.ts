// One engine's private socket, as the service reads it. What comes from there is text to show and never to run.

import type { ActionResult, EngineAction, EngineSnapshot } from "../../../engine/src/contract"
import { IMPROVEMENTS } from "../../../engine/src/core/rules"
import { Strange } from "./run"

/** The engine answers, but not with this. */
export class EngineSaidNo extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const MOST = 64 * 1024 * 1024

export type EngineSocket = {
  get<T>(path: string, ms?: number): Promise<T>
  /** Null when nobody answers there, or something that cannot be read. */
  look(ms?: number): Promise<EngineSnapshot | null>
  /** The same, and says when there is an answer in a form that this service does not know. */
  hear(ms?: number): Promise<EngineSnapshot | Strange | null>
  act(action: EngineAction, person: string): Promise<ActionResult>
  /** Begins an improvement that nobody started. The engine knows this actor, gives it limits of its own and lets it do nothing else. */
  begin(action: Extract<EngineAction, { kind: "goal.create" }>): Promise<ActionResult>
}

/** `socket` is asked for each time, because the folder of an engine can move with its project. */
export function engineSocket(socket: () => string): EngineSocket {
  const ask = async (path: string, init: RequestInit, ms: number): Promise<unknown> => {
    const answer = await fetch(`http://engine${path}`, { ...init, unix: socket(), signal: AbortSignal.timeout(ms), redirect: "error" })
    if (Number(answer.headers.get("content-length") ?? 0) > MOST) throw new EngineSaidNo(502, "The engine's answer is too large.")
    const body = await answer.json().catch(() => null) as { error?: unknown } | null
    if (!answer.ok) throw new EngineSaidNo(answer.status, typeof body?.error === "string" ? body.error : "The engine could not answer this.")
    return body
  }
  const get = async <T>(path: string, ms = 10_000): Promise<T> => await ask(path, {}, ms) as T
  const put = async (action: EngineAction, actor: string): Promise<ActionResult> =>
    await ask("/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actor, action }) }, 60_000) as ActionResult
  async function hear(ms = 5_000): Promise<EngineSnapshot | Strange | null> {
    let found: unknown
    try { found = await get("/snapshot", ms) } catch (error) { return error instanceof EngineSaidNo ? new Strange(`It answers with an error: ${error.message}`) : null }
    const wrong = misfit(found)
    return wrong ? new Strange(`It answers in a way this service does not know: ${wrong}.`) : found as EngineSnapshot
  }
  return {
    get, hear,
    async look(ms) { const found = await hear(ms); return found instanceof Strange ? null : found },
    act: (action, person) => put(action, `person:${plainActor(person)}`),
    begin: action => put(action, IMPROVEMENTS),
  }
}
/** What of a snapshot is not as this service reads it, or null. Words that are new are none of that: they are shown as they are. */
function misfit(found: unknown): string | null {
  if (typeof found !== "object" || found === null || Array.isArray(found)) return "it is no picture of an engine"
  const it = found as Record<string, unknown>, spend = it["spend"] as Record<string, unknown> | undefined
  for (const list of ["holds", "goals", "tasks", "questions"]) if (!Array.isArray(it[list]) || !(it[list] as unknown[]).every(item => typeof item === "object" && item !== null)) return `the list of ${list} is missing`
  if (typeof it["working"] !== "number") return "the number of steps that run is missing"
  if (typeof it["state"] !== "string" || typeof it["reason"] !== "string") return "its state is missing"
  return typeof spend === "object" && spend !== null && typeof spend["today"] === "number" && typeof spend["total"] === "number" ? null : "what it spent is missing"
}
/** The engine takes letters, digits and . _ @ - in the name of a person. */
export const plainActor = (person: string): string => person.normalize("NFKD").replace(/[^\w.@-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "somebody"
