// Changing something in one factory. Each change goes out once, with a number of its own. When its answer is lost, the
// factory is asked by that number what became of it, and it is never sent a second time. While the factory is away nothing
// is sent, and nothing waits here to be sent later: whoever wrote it decides again.
//
// Every change ends in words. One whose end was not heard before the window closed is noted on this device, by its number
// and never with its content, and the next window asks what became of it.

import type { Shelf } from "../prefs"
import { createStore } from "../store"
import { isAsk, isJob, isOver, problem, problemOf, type Answer, type Ask, type ChangeName, type Input, type Job, type Line, type Output, type Problem } from "./line"
import { AWAY, keyOf } from "./read"

/** How a change ended, or where it is. */
export type Sent<T> =
  /** Done. */
  | { got: "data"; data: T; version: string | null }
  /** A person has to say yes first. Nothing happened yet. `end` says what came of it. */
  | { got: "ask"; ask: Ask; end: Promise<End<T>> }
  /** It began and goes on by itself. */
  | { got: "job"; job: Job; end: Promise<Job> }
  /** Nothing was done, and `why`. */
  | { got: "no"; why: Problem }
  /** Nobody can say any more whether it was done. Whoever sent it has to look before sending it again. */
  | { got: "lost"; why: Problem }
/** What a caller hears first: an end, or that it is not known yet. */
export type Heard<T> = Sent<T> | { got: "unsure"; end: Promise<Sent<T>> }
/** What comes of a request after the yes or the no of a person. */
export type End<T> = Exclude<Sent<T>, { got: "ask" }>

export type ChangeOptions = {
  /** The version that was seen, for operations that are refused when it is another one now. */
  if?: string | null
  /** What it is, for the line that tells what became of it: "Your answer", "Your message". */
  says?: string
}

/** A change whose end is not known, or was not for a while. For the one line about it. */
export type Fate = { key: string; name: ChangeName; says: string; at: number; is: "looking" | "arrived" | "not" | "lost" }

type Note = { name: ChangeName; says: string; at: number; /** The window that sent it, and when it last asked. */ by: string; asked: number }

/** So long the answer may be looked for before the person hears that it is not known yet. */
const PATIENT_MS = 1_500
/** The pauses between asking whether it arrived. Something in between may still hand it on for a moment after the line broke. */
const LOOKS_MS = [300, 700, 1_500, 2_500]
/** A change that says of itself that it is still going on, for longer than any takes. The factory stopped in the middle of it. */
const STUCK_MS = 120_000
/** The factory keeps the numbers for a day. */
const KNOWN_MS = 23 * 3_600_000
/** A window that lives asks at least this often, so that no other one takes its changes for left behind. */
const LEFT_MS = 60_000

const LEFT = problem("left", "You signed out before this was done")
const LOST = problem("lost", "Nobody can say whether this was done")
const NOT = problem("not-done", "Nothing was done")
/** The no to something that was sent. Reading is tried again, this never is, and the words for it say so. */
const noTo = (why: Problem): { got: "no"; why: Problem } => ({ got: "no", why: { ...why, change: true } })
/** After these it is not certain that nothing was done. */
const UNCERTAIN = new Set(["broken", "engine-silent", "running"])

const isNote = (value: unknown): value is Note => !!value && typeof value === "object" && typeof (value as Note).name === "string" && typeof (value as Note).at === "number"
/** When something that counts as not arrived is looked for once more. */
const LATE_MS = 30_000

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** A page that came over a plain line from another computer has no randomUUID. */
const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (each) => each.toString(16).padStart(2, "0")).join("")

export type Changes = ReturnType<typeof createChanges>

export function createChanges(o: {
  line: Line
  shelf: Shelf
  onSilence: () => void
  onSignedOut: () => void
  /** Something is another one now, whatever the events say. */
  onChanged: (name: ChangeName, input: Record<string, unknown>) => void
  ends: { ask: (ask: Ask) => Promise<Ask>; job: (job: Job) => Promise<Job> }
}) {
  const { line, shelf, ends } = o
  const by = newKey().slice(0, 12)
  /** Which sign-in this is. */
  const turns = createStore(0)
  /** What is on its way, by what it is. The same thing again is the same one: a second press sends nothing. */
  const going = new Map<string, Promise<Heard<unknown>>>()
  /** The numbers of changes that did not arrive. Sent again, the same thing keeps its number, in case the first one comes late. */
  const again = new Map<string, string>()
  const fates = createStore<Fate[]>([])
  /** Requests of this window that wait for the yes of a person, the oldest first. */
  const asks = createStore<Ask[]>([])
  /** Who waits for the end of a request. When this window gave the answer itself, it knows the end before the factory is asked again. */
  const ending = new Map<string, (end: Ask) => void>()

  // ── What is noted on the device ──────────────────────────────────────────────

  const note = (key: string, what: Omit<Note, "by" | "asked">): void => shelf.put("sent", key, { ...what, by, asked: Date.now() } satisfies Note, true)
  const forget = (key: string): void => shelf.put("sent", key, null, true)

  const tell = (key: string, what: Omit<Fate, "key">): void => fates.set((all) => [...all.filter((each) => each.key !== key), { key, ...what }])

  /** The person has read what became of it, or it goes out once more. */
  const read = (key: string): void => fates.set((all) => all.filter((each) => each.key !== key))

  // ── What became of it ────────────────────────────────────────────────────────

  /** Resolves when the factory answers again, or the person is somebody else. */
  const back = (mine: number): Promise<void> =>
    new Promise((resolve) => {
      const look = (): void => {
        if (mine === turns.get() && line.status.get().is === "away") return
        for (const stop of stops) stop()
        resolve()
      }
      const stops = [line.status.subscribe(look), turns.subscribe(look)]
      look()
    })

  /**
   * Asks by the number until the factory knows. Only what it says counts, never how long it took. `looks` are the pauses
   * after which a number that is not known there counts as one that never came.
   */
  async function look(key: string, what: Omit<Note, "by" | "asked">, mine: number, looks: readonly number[] = LOOKS_MS): Promise<Answer | Extract<Sent<unknown>, { got: "no" | "lost" }>> {
    let unknown = 0
    let running = 0
    let noted = Date.now()
    for (;;) {
      if (line.status.get().is === "away") await back(mine)
      if (mine !== turns.get()) return { got: "no", why: LEFT }
      if (Date.now() - what.at > KNOWN_MS) return { got: "lost", why: LOST }
      if (Date.now() - noted > LEFT_MS / 3) {
        noted = Date.now()
        note(key, what)
      }
      const answer = await line.ask("calls.get", { key })
      if (mine !== turns.get()) return { got: "no", why: LEFT }
      if (answer.got !== "data") {
        if (answer.got === "silence") o.onSilence()
        else if (answer.got === "problem" && answer.problem.code === "signed-out") {
          o.onSignedOut()
          return { got: "no", why: LEFT }
        }
        await pause(1_000)
        continue
      }
      const kept = answer.data as Output<"calls.get">
      if (!kept.known) {
        // It did not arrive, or it was refused, which leaves no trace. Either way nothing was done.
        if (unknown === looks.length) return { got: "no", why: NOT }
        await pause(looks[unknown++]!)
      } else if (!kept.done) {
        running ||= Date.now()
        if (Date.now() - running > STUCK_MS) return { got: "lost", why: LOST }
        await pause(1_000)
      } else return keptAnswer(kept)
    }
  }

  /** The answer as the factory kept it. It tells what it was by the status that it had. */
  function keptAnswer({ status, answer }: Output<"calls.get">): Answer | Extract<Sent<unknown>, { got: "lost" }> {
    if (status === 200) return { got: "data", data: answer, version: null, mark: null }
    if (status === 202 && isAsk(answer)) return { got: "ask", ask: answer }
    if (status === 202 && isJob(answer)) return { got: "job", job: answer }
    // A refusal is only kept when nobody could tell how far it had come. What a request became can be gone by now.
    return { got: "lost", why: (status !== null && status >= 400 && problemOf(status, answer)) || LOST }
  }

  /** That a request was asked in this browser, so that the next window does not take it for somebody else's. Only its number is kept, for a day longer than it can last. */
  function noteAsk(id: string): void {
    for (const [old, at] of shelf.entries("asked", true)) if (typeof at !== "number" || Date.now() - at > 2 * KNOWN_MS) shelf.put("asked", old, null, true)
    shelf.put("asked", id, Date.now(), true)
  }

  // ── Sending ──────────────────────────────────────────────────────────────────

  const endOf = (ask: Ask): Promise<End<unknown>> =>
    Promise.race([ends.ask(ask), new Promise<Ask>((resolve) => ending.set(ask.id, resolve))]).then((end): End<unknown> | Promise<End<unknown>> => {
      asks.set((all) => all.filter((each) => each.id !== ask.id))
      ending.delete(ask.id)
      const result = end.result as { problem?: Problem; job?: Job } | null
      if (end.state !== "yes") return { got: "no", why: problem(`ask-${end.state}`, "Nobody said yes") }
      if (result?.problem) return noTo(result.problem)
      if (result?.job) return { got: "job", job: result.job, end: ends.job(result.job) }
      return { got: "data", data: end.result, version: null }
    })

  function sentOf(answer: Answer | Extract<Sent<unknown>, { got: "no" | "lost" }>): Sent<unknown> {
    switch (answer.got) {
      case "data": return { got: "data", data: answer.data, version: answer.version }
      case "job": return { got: "job", job: answer.job, end: ends.job(answer.job) }
      case "ask":
        asks.set((all) => [...all.filter((each) => each.id !== answer.ask.id), answer.ask])
        noteAsk(answer.ask.id)
        return { got: "ask", ask: answer.ask, end: endOf(answer.ask) }
      case "problem": return noTo(answer.problem)
      case "no": case "lost": return answer
      default: return { got: "lost", why: LOST }
    }
  }

  async function out(id: string, name: ChangeName, input: Record<string, unknown>, { if: seen, says = "what you sent" }: ChangeOptions): Promise<Heard<unknown>> {
    const mine = turns.get()
    const key = again.get(id) ?? newKey()
    const what = { name, says, at: Date.now() }
    // Sent once more: what was said of the first try is not so any more.
    if (again.has(id)) read(key)
    note(key, what)
    const answer = await line.ask(name, input, { key, if: seen ?? null })
    if (mine !== turns.get()) return { got: "no", why: LEFT }

    const settle = (sent: Sent<unknown>): Sent<unknown> => {
      if (mine !== turns.get()) return { got: "no", why: LEFT }
      forget(key)
      going.delete(id)
      if (sent.got === "no" && sent.why === NOT) again.set(id, key)
      else again.delete(id)
      if (sent.got !== "no") o.onChanged(name, input)
      const changed = (): void => void (mine === turns.get() && o.onChanged(name, input))
      // What needed a yes or takes a while is done only at its end, so what was read since it was sent is old again.
      const atEnd = (one: Sent<unknown>): void => {
        if (one.got === "job") void one.end.then(changed)
        if (one.got === "ask") void one.end.then((end) => void (end.got !== "no" && (changed(), atEnd(end))))
      }
      atEnd(sent)
      if (sent.got === "data" && isAsk(sent.data) && isOver(sent.data)) ending.get(sent.data.id)?.(sent.data)
      return sent
    }
    if (answer.got === "problem" && answer.problem.code === "signed-out") {
      o.onSignedOut()
      return settle({ got: "no", why: answer.problem })
    }
    if (answer.got !== "silence" && !(answer.got === "problem" && UNCERTAIN.has(answer.problem.code))) return settle(sentOf(answer))

    // The answer is lost. What became of it is found out, however long that takes. Where a refusal did come, nothing is on
    // its way any more, and one look is enough.
    if (answer.got === "silence") o.onSilence()
    let unsure = false
    const end = look(key, what, mine, answer.got === "silence" ? LOOKS_MS : []).then((found) => {
      // A refusal in the factory's own words says more than that nothing was done.
      const sent = settle(answer.got === "problem" && found.got === "no" && found.why === NOT ? noTo(answer.problem) : sentOf(found))
      if (unsure) tell(key, { ...what, is: sent.got === "lost" ? "lost" : sent.got === "no" ? "not" : "arrived" })
      if (sent.got === "no" && sent.why === NOT) void late(id, key, what, input, mine)
      return sent
    })
    const early = await Promise.race([end, pause(PATIENT_MS).then(() => null)])
    if (early) return early
    unsure = true
    if (mine === turns.get()) tell(key, { ...what, is: "looking" })
    return { got: "unsure", end }
  }

  /** Something in between can keep a question and bring it much later. Then it did arrive, and the person hears that. */
  async function late(id: string, key: string, what: Omit<Fate, "key" | "is">, input: Record<string, unknown>, mine: number): Promise<void> {
    await pause(LATE_MS)
    if (mine !== turns.get() || going.has(id) || again.get(id) !== key) return
    const answer = await line.ask("calls.get", { key })
    if (mine !== turns.get() || answer.got !== "data" || !(answer.data as Output<"calls.get">).known) return
    again.delete(id)
    tell(key, { ...what, is: "arrived" })
    o.onChanged(what.name, input)
  }

  function send<N extends ChangeName>(name: N, input: Input<N>, options: ChangeOptions = {}): Promise<Heard<Output<N>>> {
    const given = input as Record<string, unknown>
    const id = `${keyOf(name, given)} ${options.if ?? ""}`
    let sent = going.get(id)
    if (!sent) {
      if (line.status.get().is === "away") return Promise.resolve(noTo(AWAY))
      sent = out(id, name, given, options)
      going.set(id, sent)
      void sent.then((heard) => heard.got !== "unsure" && going.delete(id))
    }
    return sent as Promise<Heard<Output<N>>>
  }

  /** Changes that an earlier window sent, and whose end it did not hear. */
  function resume(): void {
    const mine = turns.get()
    let others = false
    for (const [key, left] of shelf.entries("sent", true)) {
      if (!isNote(left) || Date.now() - left.at > KNOWN_MS) {
        forget(key)
        continue
      }
      if (left.by === by) continue
      if (Date.now() - left.asked < LEFT_MS) {
        others = true
        continue
      }
      const what = { name: left.name, says: left.says, at: left.at }
      note(key, what)
      tell(key, { ...what, is: "looking" })
      void look(key, what, mine).then((found) => {
        if (mine !== turns.get()) return
        forget(key)
        tell(key, { ...what, is: found.got === "lost" ? "lost" : found.got === "no" || found.got === "problem" ? "not" : "arrived" })
      })
    }
    // Another window may still wait for its own. When it does not say so any more, they are taken over.
    if (others) setTimeout(() => mine === turns.get() && resume(), LEFT_MS + 1_000)
  }

  // The next window asks at once what became of these.
  if (typeof window !== "undefined")
    window.addEventListener("pagehide", () => {
      for (const [key, mine] of shelf.entries("sent", true)) if (isNote(mine) && mine.by === by) shelf.put("sent", key, { ...mine, asked: 0 }, true)
    })

  /**
   * A request that came of a call from before these, such as pairing a phone: it is shown and followed like every other. Resolves at its end.
   * Null: the factory does not have it for this person.
   */
  async function adopt(id: string): Promise<End<unknown> | null> {
    const mine = turns.get()
    const got = await line.ask("asks.get", { ask: id })
    if (mine !== turns.get() || got.got !== "data") return null
    const sent = sentOf({ got: "ask", ask: got.data as Ask })
    const end = sent.got === "ask" ? await sent.end : sent
    if (mine === turns.get()) o.onChanged("asks.settle", { ask: id })
    return end
  }

  return {
    send,
    adopt,
    resume,
    fates,
    asks,
    askedHere: (id: string): boolean => shelf.entry("asked", id, true) !== null,
    read,
    /** Whether the answer to something is still looked for. */
    busy: (): boolean => going.size > 0 || fates.get().some((each) => each.is === "looking"),
    /** Another person, or nobody. */
    forget(): void {
      turns.set((turn) => turn + 1)
      going.clear()
      again.clear()
      fates.set([])
      asks.set([])
    },
  }
}
