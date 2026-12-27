// The line between the service and an engine, which are two processes, and the engine's
// end of it. The vault and the connectors live in the service, where the keys are; the
// sessions of agents live in the engine. So the engine asks for the tools of a session
// and sends each call over, and the service asks back when a person has to decide, when
// a long answer has to be kept, and when the toolmaker needs a model. bridge.ts is the
// service's end.
//
// It is a private socket with one JSON message on a line, in both directions. Whoever
// opens it has to know a token that the service gives to its own engine and to nobody
// else.

import { connect, type Socket } from "node:net"
import { StringDecoder } from "node:string_decoder"
import type { ToolDef } from "../../engine/src/contract"
import { bad } from "../../engine/src/tools/result"
import type { Card, ConnectorsOptions, Extended, Grant, Id, OutsideCall, Principal, Role, ToolResult, Workshop } from "../contract"

export type About = ReturnType<ConnectorsOptions["about"]>
/** What the engine has to give. All of it is about its own sessions. */
export type EngineSide = Pick<ConnectorsOptions, "about" | "ask" | "keep"> & { /** As the factory calls it, "owner/name". */ project: string; workshop: Workshop }
/** What the engine gets. The same calls as Extended has, for its own project only. */
export interface ForEngine {
  /** Never fails, and never holds a session up for long: it begins without them when the service does not answer. */
  tools(grant: Grant): Promise<ToolDef[]>
  settle(call: Id, answer: "yes" | "no" | "goal", by: Principal): Promise<OutsideCall>
  /** For the brief of `reader`. Never fails. */
  answers(task: Id, reader: { attempt: number; role: Role }): Promise<OutsideCall[]>
  used: Extended["grow"]["used"]
  close(): void
}

// ── One line, two directions ─────────────────────────────────────────────────

const MOST = 32 * 1024 * 1024, GONE = "The other side of this line is gone."
export type Answers = Record<string, (args: any, signal: AbortSignal) => unknown>
export type Line = { call<T>(name: string, args: unknown, signal?: AbortSignal): Promise<T>; tell(name: string, args: unknown): void; end(): void; gone: Promise<void> }

export function lineOver(socket: Socket, answers: Answers): Line {
  const waits = new Map<number, PromiseWithResolvers<any>>(), running = new Map<number, AbortController>(), decoder = new StringDecoder("utf8"), gone = Promise.withResolvers<void>()
  let next = 0, left = "", ended = false
  const send = (message: object): void => { if (!ended) socket.write(`${JSON.stringify(message)}\n`) }
  async function answer({ id, call, args }: { id: number; call: string; args: unknown }): Promise<void> {
    const stop = new AbortController()
    running.set(id, stop)
    try {
      if (!Object.hasOwn(answers, call)) throw new Error(`There is no ${JSON.stringify(call)} here.`)
      send({ id, value: await answers[call]!(args, stop.signal) ?? null })
    } catch (error) { send({ id, error: error instanceof Error ? error.message : String(error) }) } finally { running.delete(id) }
  }
  function take(text: string): void {
    const message = JSON.parse(text) as { id: number; call?: string; args?: unknown; stop?: true; value?: unknown; error?: string }
    if (message.call !== undefined) { if (message.id === 0) void Promise.resolve(answers[message.call]?.(message.args, new AbortController().signal)).catch(() => {}); else void answer(message as { id: number; call: string; args: unknown }); return }
    if (message.stop) { running.get(message.id)?.abort(); return }
    const wait = waits.get(message.id)
    waits.delete(message.id)
    if (message.error !== undefined) wait?.reject(new Error(message.error)); else wait?.resolve(message.value)
  }
  socket.on("data", part => {
    left += decoder.write(part)
    if (left.length > MOST) { socket.destroy(); return }
    for (let at = left.indexOf("\n"); at >= 0; at = left.indexOf("\n")) { const text = left.slice(0, at); left = left.slice(at + 1); try { take(text) } catch { socket.destroy(); return } }
  })
  socket.on("error", () => {})
  socket.on("close", () => {
    ended = true
    for (const wait of waits.values()) wait.reject(new Error(GONE))
    waits.clear()
    for (const stop of running.values()) stop.abort()
    gone.resolve()
  })
  return {
    gone: gone.promise, end: () => socket.destroy(), tell: (call, args) => send({ id: 0, call, args }),
    call(call, args, signal) {
      if (ended) return Promise.reject(new Error(GONE))
      const id = ++next, wait = Promise.withResolvers<any>(), stop = (): void => send({ id, stop: true })
      waits.set(id, wait)
      send({ id, call, args })
      signal?.addEventListener("abort", stop, { once: true })
      return wait.promise.finally(() => signal?.removeEventListener("abort", stop))
    },
  }
}

// ── In the engine ────────────────────────────────────────────────────────────

/** `lateMs`: a session waits this long for the service at its beginning, and then it begins without. */
export async function extendOver(path: string, token: string, side: EngineSide, lateMs = 30_000): Promise<ForEngine> {
  async function soon<T>(work: Promise<T>, instead: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try { return await Promise.race([work, new Promise<T>(done => { timer = setTimeout(() => done(instead), lateMs) })]) } catch { return instead } finally { clearTimeout(timer) }
  }
  const { project, workshop } = side, socket = connect(path)
  await new Promise<void>((done, failed) => { socket.once("connect", done); socket.once("error", failed) })
  const line = lineOver(socket, {
    ask: ({ call, card }: { call: OutsideCall; card: Card }) => side.ask(call, card),
    keep: ({ attempt, name, text }: { attempt: number; name: string; text: string }) => side.keep(attempt, name, text),
    async make({ tree, ...job }: Parameters<Workshop["make"]>[0] & { tree: Record<string, string> }) { const made = await workshop.make({ ...job, tree: new Map(Object.entries(tree)) }); return { ...made, files: Object.fromEntries(made.files) } },
    review: (job: Parameters<Workshop["review"]>[0]) => workshop.review(job),
    again: (job: Parameters<Workshop["again"]>[0]) => workshop.again(job),
    earlier: ({ task }: { task: Id }) => workshop.earlier(task),
  })
  await line.call("hello", { token, project })
  const over = (tool: Omit<ToolDef, "run">): ToolDef => ({
    ...tool,
    async run(ctx, args) {
      const { signal } = ctx as { signal?: AbortSignal }
      // For a change nobody knows then whether it was sent, and the record of the service says it.
      try { return await line.call<ToolResult>("run", { grant: ctx.grant, about: side.about(ctx.grant), name: tool.name, args }, signal) } catch (error) { return bad(`${(error as Error).message} Go on without it.`) }
    },
  })
  return {
    tools: async grant => (await soon(line.call<ToolDef[]>("tools", { grant, about: side.about(grant) }), [])).map(over),
    settle: (call, answer, by) => line.call("settle", { call, answer, by }),
    answers: (task, reader) => soon(line.call<OutsideCall[]>("answers", { task, reader }), []),
    used: used => line.tell("used", used),
    close: () => line.end(),
  }
}
