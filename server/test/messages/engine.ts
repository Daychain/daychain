// Stands in for an engine that talks. It keeps turns, messages, exchanges and holds as engine/src/talk/types.ts says, and answers them as the forms say.
// No model runs: a test says what a colleague answers, with POST /play. What it keeps is in a file, so that it can be killed like a real one.
//
// A file "do" in its state folder says how it behaves: "silent" answers nothing, "older" knows no turns, "voices" has every turn answered at once with the
// text of the last message turned into "You said: …", "slowly" takes its time to hold work.

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Exchange, Hold, TalkTurn, TurnAsk } from "../../../engine/src/talk/types"

const args = process.argv.slice(2), at = (name: string): string => args[args.indexOf(name) + 1]!, state = at("--state"), socket = at("--socket"), file = join(state, "talk.json")
mkdirSync(state, { recursive: true, mode: 0o700 })
const say = (line: object): void => appendFileSync(join(state, "said.jsonl"), `${JSON.stringify({ pid: process.pid, ...line })}\n`), does = (word: string): boolean => existsSync(join(state, "do")) && readFileSync(join(state, "do"), "utf8").includes(word)
say({ start: args })

type Said = { id: number; from: string; to: string[]; task: string | null; kind: string; body: string; at: number; origin: string | null; turn: string | null; exchange: string | null; about: string | null }
type Kept = { goals: any[]; tasks: any[]; messages: Said[]; turns: TalkTurn[]; words: Record<string, string>; exchanges: Exchange[]; held: Hold[]; attempts: any[]; points: Record<string, any>; names: Record<string, string>; last: number; change: number; /** What a call with this name got before. */ once?: Record<string, object> }
const empty = (): Kept => ({ goals: [], tasks: [], messages: [], turns: [], words: {}, exchanges: [], held: [], attempts: [], points: {}, names: {}, last: 0, change: 0 })
let it: Kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : empty()
const save = (): void => { writeFileSync(`${file}.new`, JSON.stringify(it)); renameSync(`${file}.new`, file) }
const end = (code: number): never => { say({ end: code }); rmSync(socket, { force: true }); process.exit(code) }
process.on("SIGTERM", () => end(0))
void (async () => { for await (const _ of Bun.stdin.stream()); end(0) })()

const OPEN = ["waits", "read", "looking"]
function write(row: Partial<Said> & { from: string; body: string }): number {
  const id = ++it.last
  it.messages.push({ id, to: [], task: null, kind: "progress", at: Date.now(), origin: null, turn: null, exchange: null, about: null, ...row })
  return id
}
function answer(turn: TalkTurn, o: { text?: string; asks?: TurnAsk[]; asOf?: number | null; has?: string[]; model?: string; usd?: number; attempt?: number | null }): void {
  const model = o.model ?? "gpt-6-luna", message = o.text === undefined ? null : write({ from: `agent:${turn.to}`, to: [`person:${turn.person}`], task: turn.task, body: o.text, turn: turn.id })
  Object.assign(turn, { state: message === null ? "left" : "answered", reason: null, has: o.has ?? turn.has, read: turn.read ?? Date.now(), attempt: o.attempt ?? null, answer: message === null ? null : { message, asOf: o.asOf ?? null, model }, asks: o.asks ?? [], change: ++it.change, ...(o.usd === undefined ? {} : { usd: o.usd }) })
}
function act(action: any, actor: string): { ok: boolean; note: string; id: string | null } {
  const ok = (note: string, id: string | null = null) => ({ ok: true, note, id }), no = (note: string) => ({ ok: false, note, id: null })
  switch (action.kind) {
    case "turn.deliver": {
      let turn = it.turns.find(({ id }) => id === action.turn)
      if (!turn) it.turns.push(turn = { id: action.turn, to: action.to, person: action.person.id, room: action.room.id, goal: action.goal, task: action.task, state: "waits", reason: "next-step", has: [], read: null, attempt: null, answer: null, asks: [], at: Date.now(), until: action.until, change: ++it.change })
      if (!OPEN.includes(turn.state)) return ok("It is over.", turn.id)
      for (const item of action.items) { if (!turn.has.includes(item.id)) turn.has.push(item.id); it.words[item.id] = item.words }
      Object.assign(turn, { until: action.until, change: ++it.change })
      if (does("voices")) answer(turn, { text: `You said: ${action.items.at(-1).words}` })
      return ok("Delivered.", turn.id)
    }
    case "turn.drop": { const turn = it.turns.find(({ id }) => id === action.turn); if (turn && OPEN.includes(turn.state)) { turn.has = action.item === null ? [] : turn.has.filter(id => id !== action.item); if (!turn.has.length) Object.assign(turn, { state: "failed", reason: "withdrawn" }); turn.change = ++it.change } return ok("Dropped.") }
    case "names.set": it.names = action.names; return ok("Noted.")
    case "message.forget": it.messages = it.messages.filter(({ origin }) => origin !== action.origin); delete it.words[action.origin]; return ok("Forgotten.")
    case "work.hold": {
      const attempt = it.attempts.find(({ id }) => id === action.attempt)
      if (!attempt) return no("Nobody is at work on that.")
      it.held.push({ attempt: action.attempt, seat: attempt.seat, task: attempt.task, state: "held", by: actor, turn: null, since: Date.now(), until: Date.now() + 600_000 })
      return ok("Held.")
    }
    case "work.release": it.held = it.held.filter(({ attempt }) => attempt !== action.attempt); return ok("Goes on.")
    case "exchange.stop": case "exchange.allow": { const one = it.exchanges.find(({ id }) => id === action.exchange); if (!one) return no("There is no such talk."); Object.assign(one, action.kind === "exchange.stop" ? { state: "stopped", by: actor, ended: Date.now() } : { state: "talking", by: null, ended: null }, { change: ++it.change }); return ok("Done.") }
    case "goal.create": { const id = `G${it.goals.length + 1}`; it.goals.push({ id, title: action.title, body: action.body ?? "", state: "running", reason: "", budgetUsd: 10, by: actor, origin: action.origin ?? null, created: Date.now() }); return ok("It begins.", id) }
    default: return ok("Noted.")
  }
}
/** What a test makes happen here. */
function play(o: any): unknown {
  const turn = o.turn ? it.turns.find(({ id }) => id === o.turn) : it.turns.findLast(({ to, state }) => (!o.to || to === o.to) && OPEN.includes(state))
  if (o.fresh) it = empty()
  if (o.goal) it.goals.push({ id: `G${it.goals.length + 1}`, title: "Customers can change their pickup time", body: "", state: "running", reason: "", budgetUsd: 10, by: "person:anna", origin: null, created: Date.now(), ...o.goal })
  if (o.task) { const was = it.tasks.find(({ id }) => id === o.task.id); if (was) Object.assign(was, o.task); else it.tasks.push({ id: `T${it.tasks.length + 1}`, goal: "G1", status: "in_progress", stage: "code", reason: "", held: null, position: 1, commit: null, updated: Date.now(), ...o.task, spec: { title: "The mail", goal: "", accept: [], paths: [], testPaths: [], read: [], check: "", fulfils: [], depends: [], kind: "feature", difficulty: 1, fixOf: null, ...o.task.spec } }) }
  if (o.over) Object.assign(it.goals.find(({ id }) => id === o.over)!, { state: "done" })
  if (o.attempt) it.attempts.push({ id: it.attempts.length + 1, goal: "G1", task: "T1", role: o.attempt.seat.replace(/-\d+$/, ""), pick: { harness: "codex", provider: null, model: "gpt", effort: "" }, started: Date.now(), ended: null, outcome: "running", reason: null, detail: "", cost: 0, tokens: { fresh: 0, cached: 0, output: 0 }, ...o.attempt })
  if (o.point) it.points[o.point.goal] = o.point
  if (o.state && turn) Object.assign(turn, { state: o.state, reason: o.reason ?? null, ...(o.state === "read" ? { read: Date.now() } : {}), change: ++it.change })
  if (o.answer !== undefined && turn) answer(turn, o.answer)
  if (o.exchange) { const was = it.exchanges.find(({ id }) => id === o.exchange.id); if (was) Object.assign(was, o.exchange, { change: ++it.change }); else it.exchanges.push({ goal: "G1", task: null, between: ["reviewer-1", "coder-1"], about: "", state: "talking", by: null, count: 0, cause: null, opened: Date.now(), ended: null, change: ++it.change, ...o.exchange }) }
  if (o.say) write(o.say)
  if (o.end) { save(); setTimeout(() => process.exit(9), 5) }
  save()
  return { turn, state: it }
}

rmSync(socket, { force: true })
Bun.serve({
  unix: socket,
  async fetch(request) {
    const url = new URL(request.url), [area, id] = url.pathname.split("/").slice(1), after = Number(url.searchParams.get("after") ?? 0), limit = Number(url.searchParams.get("limit") ?? 500), no = Response.json({ error: "There is nothing at this address." }, { status: 404 })
    if (area === "play") return Response.json(play(await request.json()))
    if (does("silent")) await Bun.sleep(60_000)
    if (request.method === "POST") {
      const { action, actor, once, try: only } = await request.json() as any
      if (only) return Response.json({ ok: true, note: "Possible.", needsPerson: false })
      if (once && it.once?.[once]) return Response.json(it.once[once])
      if (does("slowly") && action.kind === "work.hold") await Bun.sleep(1_800)
      say({ action, actor })
      const done = { needsPerson: false, settled: true, ...act(action, actor) }
      if (once) it.once = { ...it.once, [once]: done }
      save()
      return Response.json(done)
    }
    if (id !== undefined && area === "goals") { const goal = it.goals.find(one => one.id === id), point = it.points[id]; return goal ? Response.json({ goal, contracts: point ? [point.contract] : [], findings: [], validations: point?.run ? [point.run] : [] }) : no }
    switch (area) {
      case "messages": return Response.json(it.messages.filter(({ id }) => id > after).slice(0, limit))
      case "turns": return does("older") ? no : Response.json(it.turns.filter(({ change }) => change > after).sort((a, b) => a.change - b.change))
      case "exchanges": return does("older") ? no : Response.json(it.exchanges.filter(({ change }) => change > after).sort((a, b) => a.change - b.change))
      case "attempts": { const again = (url.searchParams.get("again") ?? "").split(",").map(Number); return Response.json(it.attempts.filter(({ id }) => id > after || again.includes(id))) }
      case "events": case "breakers": case "waiting": case "questions": case "decisions": case "usage": return Response.json([])
      case "snapshot": return Response.json({
        name: at("--project"), state: "running", reason: "", holds: [], working: it.attempts.filter(({ outcome }) => outcome === "running").length, spend: { today: 0, cap: 10, total: 0, unpriced: { sessions: 0, minutes: 0, cap: null } }, goals: it.goals, tasks: it.tasks, questions: [],
        // Everything that happened here, so that whoever looks sees that there is something new.
        cursor: it.last + it.change + it.goals.length + it.tasks.length, ...(does("older") ? {} : { can: ["turn", "exchange", "hold", "programs"], held: it.held }),
      })
      default: return no
    }
  },
})
