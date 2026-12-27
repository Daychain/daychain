// From rows to what the catalogue gives: a message with who answers it, what came of it and what it belongs to. Everything that an app, a command or an
// outside agent sees of messages comes out of here, for one reader at a time.

import type { Output } from "../../../api/operations"
import type { Principal } from "../../../engine/src/contract"
import type { Id, Millis } from "../protocol"
import { type Spelled, spelled } from "./codes"
import { clock, type Inside } from "./inside"
import { exchangeSays, FOR_PEOPLE, heldSays, oneLine, promiseSays, promiseTaken, QUIN_NAME, recordSays, turnSays, wishSays } from "./says"
import { type Kept, linksOf, messageOf, type Promised, promiseOf, turn as turnById, turnOf, type Turned, titleAsked, type Wished, wishOf } from "./store"
import { type Asks, QUIN, type TurnState } from "./types"

export type Message = Output<"messages.post">
export type Actor = Message["from"]
type Turn = NonNullable<Message["turns"]>[number]
type Exchange = Output<"exchanges.stop">
type Held = Output<"agents.hold">

export const QUIN_ACTOR: Principal = `agent:${QUIN}`
export const OPEN: readonly TurnState[] = ["waits", "read", "looking"]
/** An outside agent stands in the tables as itself and as the person whom it works for. */
export const programKey = (program: Id, person: Id): Id => `${program}.for.${person}`
export const partsOf = (key: Id): { program: Id | null; person: Id } => { const at = key.indexOf(".for."); return at < 0 ? { program: null, person: key } : { program: key.slice(0, at), person: key.slice(at + 5) } }
const GOAL = { draft: "not started", contract: "being agreed", planned: "planned", running: "in the work", validating: "being tried", done: "done", done_with_exceptions: "done, with exceptions", paused: "paused", canceled: "dropped" } as const
const LINKED = new Set(["goal", "task", "agent", "person", "change", "question", "file"])
const TASK: Record<string, string> = { backlog: "not started", todo: "not started", in_progress: "in the work", in_review: "being checked", done: "done", canceled: "dropped" }
/** What a room is called outside: everybody calls the own talk with Quin "quin". */
export const roomOut = (who: Asks, room: Id): Id => (room === `${QUIN}:${keyOf(who)}` ? QUIN : room)
export const keyOf = (who: Asks): Id => (who.is === "program" ? programKey(who.id, who.person) : who.id)

export type Shape = ReturnType<typeof openShape>
export function openShape(inside: Inside) {
  const { t, names } = inside, time = (at: Millis): string => clock(inside, at)
  const personName = (id: Id): string => inside.people.all().find(one => one.id === id)?.name ?? t.one<{ name: string }>("SELECT name FROM talk_message WHERE author = ? ORDER BY n DESC LIMIT 1", `person:${id}`)?.name ?? id
  const programName = (key: Id): string => t.one<{ name: string }>("SELECT name FROM talk_message WHERE author = ? ORDER BY n DESC LIMIT 1", `person:${key}`)?.name ?? partsOf(key).program ?? key
  /** By the name of now. */
  function actor(project: Id, principal: Principal, o: { name?: string; through?: Actor["through"]; for?: Id | null } = {}): Actor {
    const at = principal.indexOf(":"), kind = principal.slice(0, at), id = principal.slice(at + 1)
    if (kind === "agent") return id === QUIN ? { kind: "agent", id, name: QUIN_NAME, for: o.for ? personName(o.for) : null, through: "factory" } : { kind: "agent", id, name: o.name ?? names.nameOf(project, id), for: null, through: "factory" }
    if (kind !== "person") return { kind: "service", id: id || principal, name: o.name ?? "Daychain", for: null, through: "factory" }
    const { program, person } = partsOf(id)
    return program === null ? { kind: "person", id, name: o.name ?? personName(id), for: null, through: o.through ?? "app" } : { kind: "program", id: program, name: o.name ?? programName(id), for: personName(person), through: "agent" }
  }
  const seat = (project: Id, who: Id): Actor => actor(project, `agent:${who}`)
  const nameIn = (project: Id, who: Id): string => (who === QUIN ? QUIN_NAME : names.nameOf(project, who))

  function turnOut(turn: Turned): Turn {
    const instead = turn.instead ? QUIN_NAME : null, who = turn.state === "left" && instead ? QUIN_NAME : nameIn(turn.project, turn.who)
    return {
      id: turn.id, who: actor(turn.project, `agent:${turn.who}`, turn.who === QUIN ? { for: partsOf(turn.person).person } : {}), state: turn.state, reason: turn.reason, answer: turn.answer, at: turn.since,
      // An answer that is there says everything by itself, also when somebody else gave it. Why it was somebody else is still worth a line.
      says: turnSays({ name: who, state: turn.state, reason: turn.reason, since: turn.since, instead, time }), again: turn.state === "failed",
    }
  }
  function wishOut(wish: Wished): NonNullable<Message["wish"]> {
    const goal = wish.became?.startsWith("G") ? inside.work(wish.project)?.goals.find(({ id }) => id === wish.became)?.title ?? null : null
    return {
      id: wish.id, state: wish.state, line: wish.line, via: wish.via ? seat(wish.project, wish.via) : null, became: wish.became ? { kind: wish.became.startsWith("G") ? "goal" : "task", id: wish.became } : null,
      says: wishSays(wish.state, wish.line, { became: goal ?? titleAsked(wish), because: wish.because }), back: wish.state === "with-quin" && wish.doing === null,
    }
  }
  /** What a promise is about, as people know it. */
  function about({ project, about: id, until, title }: Pick<Promised, "project" | "about" | "until" | "title">): string {
    const work = inside.work(project)
    return (until === "goal-over" ? work?.goals.find(one => one.id === id)?.title : until === "task-in-project" ? work?.tasks.find(one => one.id === id)?.spec.title : null) ?? (title || id)
  }
  const promiseOut = (promise: Promised): NonNullable<Message["promise"]> => ({
    id: promise.id, about: { kind: promise.until === "goal-over" ? "goal" : promise.until === "point-proven" ? "assertion" : "task", id: promise.about }, until: promise.until, kept: promise.kept,
    says: promise.ended !== null && promise.kept === null ? promiseTaken(about(promise)) : promiseSays(promise.until, about(promise)),
  })
  /** The hold that came of a turn, for as long as it is one. */
  function heldOut(project: Id, attempt: number): Held | null {
    const hold = inside.work(project)?.held.find(one => one.attempt === attempt)
    if (!hold) return null
    return { attempt, agent: hold.seat, state: hold.state, by: personOf(hold.by), since: hold.since, until: hold.until, says: heldSays(nameIn(project, hold.seat), hold) }
  }
  const personOf = (principal: string): string => (principal.startsWith("person:") ? actor("", principal as Principal).name : personName(principal))
  function exchangeOut(row: Record<string, any>): Exchange {
    const between = JSON.parse(row["between_seats"]) as Id[], who = between.map(one => seat(row["project"], one)), by = row["ended_by"] as string | null, other = by === null ? null : by.includes(":") ? actor(row["project"], by as Principal) : seat(row["project"], by)
    return {
      id: row["id"], project: row["project"], goal: row["goal"], task: row["task"], between: who, about: row["about"], state: row["state"], by: other, count: row["count"], opened: row["opened"], ended: row["ended"],
      says: exchangeSays(who.map(({ name }) => name), row["about"], row["state"], other?.name ?? null),
    }
  }

  /** The title and the state of now. */
  function linkSays(project: Id, kind: string, id: Id): string {
    const work = inside.work(project), goal = kind === "goal" ? work?.goals.find(one => one.id === id) : undefined, task = kind === "task" ? work?.tasks.find(one => one.id === id) : undefined
    return goal ? `${oneLine(goal.title, 200)}, ${GOAL[goal.state]}` : task ? `${oneLine(task.spec.title, 200)}, ${TASK[task.status] ?? task.status.replaceAll("_", " ")}` : kind === "agent" ? nameIn(project, id) : kind === "person" ? personName(id) : id
  }
  /** What an agent wrote, with the names of the things that it calls by their codes. The text that is kept stays as it was written. */
  function words(row: Kept, body = row.body): Spelled {
    return inside.things && row.author.startsWith("agent:") && row.removed === null ? spelled(body, inside.things.look(row.project), /^G\d+$/.test(row.room) ? row.room : null) : { text: body, links: [] }
  }
  /** For one reader. `isNew` comes from whoever knows how far this one has read. */
  function message(row: Kept, who: Asks, o: { isNew?: boolean } = {}): Message {
    const gone = row.removed !== null, turns = t.all("SELECT t.* FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? AND t.because IS NULL ORDER BY t.at, t.rowid", row.id).map(raw => turnOf(t, raw)).filter((turn, i, all) => !all.slice(i + 1).some(later => later.who === turn.who))
    // What came of a message stands under its answer, and under the message itself for as long as there is none.
    const answered = row.answers ? turnById(t, row.answers) : null, from = answered ? (answered.because === null ? answered.messages : []) : t.one("SELECT 1 FROM talk_message m JOIN talk_turn u ON u.id = m.answers JOIN talk_turn_message tm ON tm.turn = u.id WHERE tm.message = ? AND u.because IS NULL LIMIT 1", row.id) ? [] : [row.id]
    const last = from.at(-1), wish = last ? t.one("SELECT * FROM talk_wish WHERE message = ?", last) : null, promise = last ? t.one("SELECT * FROM talk_promise WHERE message = ? ORDER BY at DESC, rowid DESC LIMIT 1", last) : null
    const asking = (answered ? [answered] : from.length ? turns : []).findLast(({ asks }) => asks.some(ask => ask.kind === "hold")), hold = asking?.asks.findLast(ask => ask.kind === "hold"), now = hold ? heldOut(row.project, hold.attempt) : null
    // The same work can be held again later. That wait stands under what asked for it, and not under this message too.
    const held = now && now.since <= asking!.since + 2_000 ? now : null
    const exchange = row.exchange ? t.one("SELECT * FROM talk_exchange WHERE id = ?", row.exchange) : null, first = exchange && t.one<{ id: Id }>("SELECT id FROM talk_message WHERE exchange = ? ORDER BY n LIMIT 1", row.exchange)?.id === row.id
    const quoted = row.quotes ? t.one("SELECT * FROM talk_message WHERE id = ?", row.quotes) : null, was = quoted && messageOf(quoted), replies = t.one<{ count: number; last: number }>("SELECT count(*) count, max(at) last FROM talk_message WHERE project = ? AND thread = ?", row.project, row.id)
    const said = words(row), kept = said.text === row.body ? linksOf(t, row.id) : [], links = [...kept, ...said.links].sort((a, b) => a.start - b.start), files = t.all<{ file: Id; name: string; kind: string; bytes: number }>("SELECT file, name, kind, bytes FROM talk_file WHERE message = ?", row.id), signs = t.all<{ who: Id; sign: string }>("SELECT who, sign FROM talk_sign WHERE message = ? ORDER BY at", row.id)
    const cards = row.author === QUIN_ACTOR ? inside.cards(row.id) : [], people = row.whom.length === 0 && row.author.startsWith("person:") && !gone && inside.see.room(row.project, row.room)?.kind !== "direct"
    const room = roomOut(who, row.room)
    return {
      id: row.id, project: row.project, thread: row.thread ?? "general", channel: room, room, kind: row.kind, from: actor(row.project, row.author, { name: row.name, through: row.through, for: row.actsFor }), to: row.whom.map(one => partsOf(one).program ?? one),
      body: said.text, evidence: [], at: row.at, ...(row.edited === null ? {} : { edited: row.edited }), ...(gone ? { removed: row.removed } : {}), ...(o.isNew ? { new: true } : {}),
      ...(turns.length ? { turns: turns.map(turnOut) } : people ? { turns: [{ id: null, who: null, state: "people", reason: null, says: FOR_PEOPLE, answer: null, again: false, at: row.at }] } : {}),
      ...(row.answers ? { answers: row.answers } : {}), ...(answered?.asOf != null && row.author !== QUIN_ACTOR ? { record: { asOf: answered.asOf, says: recordSays(row.name, time(answered.asOf)) } } : {}),
      ...(wish ? { wish: wishOut(wishOf(wish)) } : {}), ...(promise ? { promise: promiseOut(promiseOf(promise)) } : {}), ...(held ? { held } : {}), ...(first ? { exchange: exchangeOut(exchange) } : {}),
      ...(was ? { quotes: { message: was.id, from: actor(was.project, was.author, { name: was.name, through: was.through, for: was.actsFor }), body: words(was).text.slice(0, 300) } } : {}),
      ...(links.length ? { links: links.map(link => ({ ...link, says: "kind" in link && LINKED.has(link.kind) ? linkSays(row.project, link.kind, link.id) : said.text.slice(link.start, link.start + link.length) })) as NonNullable<Message["links"]> } : {}), ...(files.length ? { files: files.map(({ kind, ...file }) => ({ ...file, type: kind })) } : {}),
      ...(signs.length ? { signs: [...new Set(signs.map(({ sign }) => sign))].map(sign => ({ sign: sign as NonNullable<Message["signs"]>[number]["sign"], who: signs.filter(one => one.sign === sign).map(one => actor(row.project, `person:${one.who}`)) })) } : {}),
      ...(replies && replies.count > 0 ? { replies: { count: replies.count, new: 0, last: replies.last } } : {}),
      ...(row.steps.length ? { steps: row.steps.map(({ tool, done, error }) => ({ tool, done, error })) } : {}), ...(cards.length ? { cards } : {}), ...(row.state === "streaming" ? { writing: true } : {}),
    }
  }
  /** What a room is called by those who are in it. */
  const isOwn = (room: Id): boolean => room.startsWith(`${QUIN}:`)
  const nameOfRoom = (project: Id, room: Id): string => inside.work(project)?.goals.find(({ id }) => id === room)?.title ?? (inside.see.room(project, room)?.kind === "colleague" ? nameIn(project, room) : isOwn(room) ? QUIN_NAME : inside.see.room(project, room)?.name || room)
  return { actor, seat, nameIn, nameOfRoom, personName, words, message, turnOut, wishOut, promiseOut, exchangeOut, heldOut, about, time }
}
