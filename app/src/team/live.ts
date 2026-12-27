// The story of one try, as it happens. There are three ways to it, and a factory has one, two or all of them: a live line
// (`agents.watch`), the story that is kept (`attempts.story`), and the list of tools that were used (`attempts.get`). The
// best that there is gets taken, and a view sees no difference but how fine it is.

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import type { Id } from "@protocol"
import type { Output as Out } from "../../../api/operations"
import { callsOf, type Problem } from "../calls"
import { isName, problem, problemOf, requestOf } from "../calls/line"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { createSseParser } from "../sse"
import { createStore } from "../store"
import { AGAIN_MS, inSight, pause } from "./beat"
import { takeSlot } from "./slot"
import type { Line } from "./steps"

export type Story = {
  /** "late": the last question got no answer, and it is asked again. "over": the try has ended, and nothing more comes. */
  is: "loading" | "live" | "late" | "over" | "failed"
  lines: readonly Line[]
  /** When something was last heard of it. */
  heard: number
  why: Problem | null
  /** What the colleague wrote is in it. Otherwise it is only what was done, because this factory tells no more. */
  words: boolean
}
type Ways = { watch: boolean; story: boolean }

const BEGIN: Story = { is: "loading", lines: [], heard: 0, why: null, words: true }
const PART = 200
/** So much of a very long story is read at most: 6,000 lines. */
const PARTS = 30
const POLL_MS = 2_000
/** Several words a second are one drawing. */
const DRAW_MS = 100
/** A line on which nothing is heard for so long is broken. The service says something at least every few seconds. */
const QUIET_MS = 45_000
/** A window that nobody sees gives its line back after this. */
const UNSEEN_MS = 20_000

/** Two pieces of what somebody wrote. A piece can be a few letters or whole sentences. */
export const joined = (a: string, b: string): string => (/[.!?:]$/.test(a) && /^\p{Lu}/u.test(b) ? `${a}\n\n${b}` : a + b)

/** Puts a line at the end. Words that go on after words belong to the same line. */
export function put(lines: readonly Line[], line: Line): Line[] {
  const last = lines.at(-1)
  if (last?.kind === "text" && line.kind === "text") return [...lines.slice(0, -1), { ...last, text: joined(last.text, line.text) }]
  return [...lines, line]
}

type Kept = Out<"attempts.story">
type Told = Out<"agents.watch">
type Tools = Out<"attempts.get">

function createTelling(factory: Factory, project: Id, attempt: number, ways: Ways) {
  const calls = callsOf(factory)
  const store = createStore<Story>(BEGIN)
  /** What the live line brought, or the kept story where there is none. */
  let lines: Line[] = []
  let top = -1
  /** What was before the live line began, from the kept story. */
  let before: Line[] = []
  let topBefore = -1
  let from: number | null = null
  let page: string | undefined
  let whole = false
  let running = true
  let stop: AbortController | null = null
  let views = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let next: Partial<Story> = {}
  let heard = 0
  let drawn = { before, lines }

  /** That it was heard of again is no news. It goes along with the next thing that is, so that nothing is drawn for it alone. */
  const draw = () => {
    timer = undefined
    const now = store.get()
    const more = lines !== drawn.lines || before !== drawn.before
    if (more || Object.entries(next).some(([name, value]) => now[name as keyof Story] !== value)) store.set({ ...now, ...next, heard, lines: !more ? now.lines : before.length ? [...before, ...lines] : lines })
    drawn = { before, lines }
    next = {}
  }
  /** The first line shows at once, and what follows quickly comes together. */
  const say = ({ heard: when = heard, ...what }: Partial<Story>, at: "now" | "soon" = "now") => {
    heard = when
    next = { ...next, ...what }
    if (at === "now") {
      clearTimeout(timer)
      draw()
      timer = setTimeout(draw, DRAW_MS)
    } else timer ??= setTimeout(draw, DRAW_MS)
  }

  function add(line: Line, kept: boolean): void {
    if (kept && from !== null && line.place < from) {
      if (line.place <= topBefore) return
      topBefore = line.place
      before = put(before, line)
    } else if (line.place > top) {
      if (!kept && from === null && !lines.length) from = line.place
      top = line.place
      lines = put(lines, line)
    }
  }

  const hasWords = (): boolean => [...before, ...lines].some((line) => line.kind === "text")
  const silent = (): Problem => problem("away", "The factory does not answer")

  /** Reads on in the kept story, to its end. Null: all of it is here. */
  async function readKept(signal: AbortSignal): Promise<Problem | null> {
    for (let part = 0; part < PARTS; part++) {
      const answer = await calls.ask("attempts.story" as never, { project, attempt, limit: PART, ...(page === undefined ? {} : { after: page }) } as never, signal)
      if (signal.aborted) return null
      if (answer.got !== "data") return answer.got === "problem" ? answer.problem : silent()
      const { items, next: more } = answer.data as unknown as Kept
      for (const { at, kind, text, ok } of items) add({ place: at, kind, text, ...(ok === undefined ? {} : { ok }) }, true)
      say({ heard: Date.now() }, store.get().lines.length ? "soon" : "now")
      if (more === null) break
      // The last part is asked for again the next time: it is the one that grows.
      page = more
    }
    whole = true
    return null
  }

  /** What was done, without words. It is the whole list every time. */
  async function readTools(signal: AbortSignal): Promise<Problem | null> {
    const answer = await calls.ask("attempts.get", { project, attempt }, signal)
    if (signal.aborted) return null
    if (answer.got !== "data") return answer.got === "problem" ? answer.problem : silent()
    const { tools, attempt: now } = answer.data as Tools
    // Words that were heard say more than the list of tools does.
    if (!hasWords() && tools.length !== lines.length) lines = tools.map(({ tool, ok, denied, note }, i) => ({ place: i, kind: "tool", text: note, ok, tool, ...(denied ? { denied } : {}) }))
    if (now.ended !== null) running = false
    whole = true
    return null
  }

  /** Hears the live line until it ends. "ended": the try is over. */
  async function hear(signal: AbortSignal): Promise<"ended" | Problem> {
    const request = requestOf("agents.watch" as never, { project, attempt, ...(top < 0 ? {} : { after: top }) })
    if ("code" in request) return request
    const quiet = new AbortController()
    let alarm = setTimeout(() => quiet.abort(), QUIET_MS)
    const any = AbortSignal.any([signal, quiet.signal])
    try {
      const { token } = factory.login.get()
      const response = await factory.door(request.path, { headers: { Accept: "text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, cache: "no-store", signal: any })
      if (!response.ok || !response.body) return problemOf(response.status, await response.json().catch(() => null)) ?? silent()
      say({ is: "live", why: null, heard: Date.now(), words: true })
      // From here on nothing is missed, so what was before can be fetched beside it.
      if (ways.story && !whole) void readKept(signal)
      let ended = false
      const parse = createSseParser(({ data }) => {
        const { id, at, type, text, ok } = JSON.parse(data) as Told
        if (type === "ended") ended = true
        else if (type !== "usage") add({ place: id, kind: type, text, at, ...(ok === undefined ? {} : { ok }) }, false)
      })
      const reader = response.body.getReader()
      const letters = new TextDecoder()
      while (!ended) {
        const piece = await reader.read()
        if (piece.done) break
        clearTimeout(alarm)
        alarm = setTimeout(() => quiet.abort(), QUIET_MS)
        const had = lines.length
        parse(letters.decode(piece.value, { stream: true }))
        say({ heard: Date.now() }, had ? "soon" : "now")
      }
      if (ended) void reader.cancel().catch(() => {})
      return ended ? "ended" : silent()
    } catch {
      return silent()
    } finally {
      clearTimeout(alarm)
    }
  }

  async function follow(signal: AbortSignal): Promise<void> {
    let kept = ways.story
    let live = ways.watch
    /** After a line that broke, the first try is at once. */
    let broke = false
    while (!signal.aborted) {
      await inSight(signal)
      const free = running && live ? await takeSlot() : null
      if (signal.aborted) return free?.()
      let why: Problem | null
      if (free) {
        const end = await hear(signal).finally(free)
        if (end === "ended") running = false
        why = end === "ended" ? null : end
        // It has ended, or this factory has no line for it. The other ways say what there was.
        if (why?.code === "not-now") running = false
        else if (why && ["not-found", "gone", "not-built", "role", "not-allowed"].includes(why.code)) live = false
        if (!why || !running || !live) continue
        if (why.code === "away" && !broke) {
          broke = true
          await pause(500, signal)
          continue
        }
      } else {
        why = kept ? await readKept(signal) : await readTools(signal)
        // It was not kept, or is deleted. What was done stands in the record all the same.
        if (kept && why && ["not-found", "gone", "not-built"].includes(why.code)) {
          kept = false
          continue
        }
        if (!why) say({ why: null, heard: Date.now(), words: kept || hasWords(), is: running ? "live" : "over" })
      }
      if (signal.aborted) return
      if (!why) {
        broke = false
        if (!running) return
      } else say({ is: whole || lines.length ? "late" : "failed", why })
      await pause(why ? AGAIN_MS : POLL_MS, signal)
    }
  }

  const begin = () => {
    stop?.abort()
    stop = new AbortController()
    void follow(stop.signal)
  }
  let gone: ReturnType<typeof setTimeout> | undefined
  /** A window behind others is not looked at. It gives the line back, and goes on where it was. */
  const look = () => {
    clearTimeout(gone)
    if (document.visibilityState === "hidden") gone = setTimeout(() => stop?.abort(), UNSEEN_MS)
    else if (stop?.signal.aborted && views) begin()
  }

  return {
    get: store.get,
    idle: () => views === 0,
    /** Shows it, and hears of it as long as somebody looks. */
    watch(view: () => void): () => void {
      const end = store.subscribe(view)
      views += 1
      if (views === 1) {
        document.addEventListener("visibilitychange", look)
        if (store.get().is !== "over") begin()
      }
      return () => {
        end()
        views -= 1
        if (views) return
        document.removeEventListener("visibilitychange", look)
        clearTimeout(gone)
        stop?.abort()
      }
    },
    /** The record says that it has ended. What came last is still fetched. */
    end(): void {
      if (!running) return
      running = false
      if (views && store.get().is !== "over" && !ways.watch) begin()
    },
    again(): void {
      if (views && store.get().is !== "over") begin()
    },
  }
}
type Telling = ReturnType<typeof createTelling>

/** So many stories that nobody looks at stay, for whoever comes back. */
const STAY = 8
const all = new WeakMap<Factory, Map<string, Telling>>()
function tellingOf(factory: Factory, project: Id, attempt: number, ways: Ways): Telling {
  let mine = all.get(factory)
  if (!mine) all.set(factory, (mine = new Map()))
  const key = `${project}/${attempt}/${ways.watch}/${ways.story}`
  let telling = mine.get(key)
  if (!telling) {
    const idle = [...mine].filter(([, each]) => each.idle())
    for (const [old] of idle.slice(0, Math.max(0, idle.length - STAY + 1))) mine.delete(old)
    mine.set(key, (telling = createTelling(factory, project, attempt, ways)))
  }
  return telling
}

/** The story of a try, live while it runs. Null: nothing is asked. */
export function useStory(project: Id, attempt: { id: number; running: boolean } | null, ways: Ways): Story & { again: () => void } {
  const factory = useFactory()
  const id = attempt?.id ?? null
  const { watch, story } = ways
  const telling = useMemo(() => (id === null ? null : tellingOf(factory, project, id, { watch: watch && isName("agents.watch"), story: story && isName("attempts.story") })), [factory, project, id, watch, story])
  const now = useSyncExternalStore(
    useCallback((view: () => void) => telling?.watch(view) ?? (() => {}), [telling]),
    () => telling?.get() ?? BEGIN,
  )
  const over = attempt?.running === false
  useEffect(() => {
    if (over) telling?.end()
  }, [telling, over])
  return { ...now, again: useCallback(() => telling?.again(), [telling]) }
}
