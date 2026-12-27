// Saying something: who may, where it stands, who answers it, and only then the engine and Quin are told. Written, then delivered, then told.
// Also what somebody does with a message that is there: once more, taken back, other words, or gone.

import { TALK_LIMITS } from "../../../engine/src/talk/types"
import { allows } from "../people/roles"
import { no } from "../no"
import type { Id } from "../protocol"
import type { TalkChats } from "./chats"
import { looksSecret, SECRET } from "./guard"
import { type Inside, isAtLeast, tell, type Writer } from "./inside"
import { plainOf } from "./names"
import { oneLine } from "./says"
import { keyOf, type Shape } from "./shape"
import { keep, type Kept, message, messageOf, newId, turn as turnById, turnOf } from "./store"
import type { Holds } from "./holds"
import type { Turns } from "./turns"
import { type Asks, CHECKS, engineOrigin, EVERYONE, POST_LIMITS, QUIN, quinOf, type Room } from "./types"
import type { Wishes } from "./wishes"

const DAY = 24 * 3_600_000, MINUTE = 60_000
export const asks = (who: Writer): Asks => (who.program ? { is: "program", id: who.program.id, person: who.person } : { is: "person", id: who.person, person: who.person })
type Place = { room: Room; thread: Id | null }
type Meant = { who: Id } | { person: Id } | Place
const none = (field: string): never => no("not-found", "There is no such room, agent or person, or you may not read there.", { at: field })

export type Post = ReturnType<typeof openPost>
export function openPost(inside: Inside, o: { shape: Shape; turns: Turns; wishes: Wishes; chats: TalkChats; holds: Holds; /** Whether a member or a guest has any of today's money for talking left. */ share(project: Id, person: Id): boolean; line(project: Id, people: Id[], by: Id): Room }) {
  const { t, see, names } = inside, { turns } = o

  /** Of the project of the call. Somebody else's role in the factory does not count here. */
  function member(who: Writer, project: Id): void {
    if (!allows(who.role, "member")) no("role", `This needs the member role in this project. You have the ${who.role} role there.`)
    if (!inside.projects().some(({ id }) => id === project)) no("not-found", "There is no project with that id.", { at: "project" })
  }
  /** By its id here, or by the old one of the engine, "m_880". Nobody hears of one that they may not read. */
  function readable(who: Asks, project: Id, id: Id, field = "message"): Kept {
    const old = /^m_(\d{1,15})$/.exec(id), epoch = old && t.one<{ epoch: string }>("SELECT epoch FROM talk_follow WHERE project = ?", project)?.epoch
    const row = message(t, id) ?? (old && epoch ? (raw => raw && messageOf(raw))(t.one("SELECT * FROM talk_message WHERE origin = ?", engineOrigin(epoch, Number(old[1])))) : null)
    return row && row.project === project && see.mayRead(who, project, row.room, row.thread) ? row : no("not-found", "There is no such message here that you can read.", { at: field })
  }

  // ── Who and where ──────────────────────────────────────────────────────────

  const isSeat = (project: Id, id: Id): boolean => /^[a-z][a-z_]*-[1-9]\d*$/.test(id) && (Object.hasOwn(inside.given(project) ?? {}, id.replace(/-\d+$/, "")) || t.one("SELECT 1 FROM talk_name WHERE holder = ?", `${project}/${id}`) !== null)
  function placeOf(who: Asks, project: Id, id: Id, field: string): Place {
    if (id === QUIN) return { room: see.room(project, quinOf(keyOf(who)))!, thread: null }
    if (/^T\d+$/.test(id)) {
      const goal = inside.work(project)?.tasks.find(task => task.id === id)?.goal ?? t.one<{ room: Id }>("SELECT room FROM talk_message WHERE project = ? AND thread = ? LIMIT 1", project, id)?.room
      return goal ? { room: see.room(project, goal)!, thread: id } : none(field)
    }
    if (id.startsWith("m_")) { const row = readable(who, project, id, field); return { room: see.room(project, row.room)!, thread: row.thread ?? row.id } }
    const talk = o.chats.talk(id)
    if (talk) return talk.project === project && see.mayRead(who, project, talk.room, talk.thread) ? { room: see.room(project, talk.room)!, thread: talk.thread } : none(field)
    const room = id === "general" ? see.room(project, EVERYONE)! : see.room(project, id)
    if (!room || !see.mayRead(who, project, room.id) || (room.kind === "colleague" && !isSeat(project, room.id)) || (room.kind === "goal" && !inside.work(project)?.goals.some(goal => goal.id === id) && !t.one("SELECT 1 FROM talk_room WHERE project = ? AND id = ?", project, id))) return none(field)
    return { room, thread: null }
  }
  /** Somebody by id or by name, or a place. */
  function meant(who: Asks, project: Id, to: string, field: string): Meant {
    const word = to.trim().replace(/^[@#](?=\S)/, "")
    if (word.toLowerCase() === QUIN) return { who: QUIN }
    if (isSeat(project, word)) return { who: word }
    const people = inside.people.all().filter(one => inside.people.role(one.id, project) !== null), person = people.find(({ id }) => id === word) ?? people.find(({ name }) => plainOf(name) === plainOf(word)), seat = names.seatCalled(project, word)
    return person ? { person: person.id } : seat ? { who: seat } : placeOf(who, project, word, field)
  }
  /** Names in the text, for a message to a room: "@Mara", or a message that begins with her name. */
  function named(project: Id, text: string): { ids: Id[]; people: Id[]; links: { start: number; length: number; kind: "person" | "agent"; id: Id }[] } {
    const known = [...names.known(project), { id: QUIN, name: "Quin", agent: true }, ...inside.people.all().filter(({ id }) => inside.people.role(id, project) !== null).map(one => ({ ...one, agent: false }))].sort((a, b) => b.name.length - a.name.length), ids = new Set<Id>(), people = new Set<Id>(), links: { start: number; length: number; kind: "person" | "agent"; id: Id }[] = []
    const is = (at: number, name: string): boolean => plainOf(text.slice(at, at + name.length)) === plainOf(name) && !/[\p{L}\p{N}]/u.test(text.slice(at + name.length, at + name.length + 1))
    const take = (start: number, at: number): void => { const one = known.find(({ name }) => is(at, name)); if (one) { (one.agent ? ids : people).add(one.id); links.push({ start, length: at - start + one.name.length, kind: one.agent ? "agent" : "person", id: one.id }) } }
    for (const { index } of text.matchAll(/(?<![\p{L}\p{N}])@(?=\S)/gu)) take(index, index + 1)
    if (!text.startsWith("@")) { const first = known.find(({ name }) => is(0, name)); if (first && /^\s*[,:!?]|^\s*$/.test(text.slice(first.name.length))) take(0, 0) }
    return { ids: [...ids], people: [...people], links }
  }
  /** Ids of goals and tasks that are there, so that they become links. */
  function linked(project: Id, text: string): { start: number; length: number; kind: "goal" | "task"; id: Id }[] {
    const work = inside.work(project)
    return [...text.matchAll(/(?<![\p{L}\p{N}_-])([GT]\d{1,7})(?![\p{L}\p{N}_-])/gu)].flatMap(({ index, 1: id }) => (id!.startsWith("G") ? work?.goals.some(one => one.id === id) : work?.tasks.some(one => one.id === id)) ? [{ start: index, length: id!.length, kind: id!.startsWith("G") ? "goal" as const : "task" as const, id: id! }] : [])
  }
  function links(id: Id, project: Id, text: string): void {
    t.run("DELETE FROM talk_link WHERE message = ?", id)
    for (const link of [...named(project, text).links, ...linked(project, text)]) t.run("INSERT INTO talk_link(message, start, length, kind, id) VALUES(?,?,?,?,?)", id, link.start, link.length, link.kind, link.id)
  }

  function clean(text: string): string {
    const body = text.replace(/\r\n?/g, "\n").trim()
    if (!body) no("wrong", "Write a message first.", { at: "text" })
    if (body.length > TALK_LIMITS.messageChars) no("too-large", `The message is longer than ${TALK_LIMITS.messageChars.toLocaleString("en-US")} characters. Shorten it, or send it as a file.`, { at: "text" })
    if (looksSecret(body)) no("refused", SECRET, { at: "text" })
    return body
  }
  function slowly(who: Writer): void {
    const now = inside.now(), count = (since: number): number => t.one<{ n: number }>("SELECT count(*) n FROM talk_message WHERE author = ? AND at > ?", who.principal, now - since)!.n, most = who.program ? POST_LIMITS.programAMinute : POST_LIMITS.personAMinute
    if (count(MINUTE) >= most) no("slow-down", `${most} messages in a minute are the most. Wait a moment.`, { retry: 60 })
    if (who.program && count(DAY) >= POST_LIMITS.programADay) no("slow-down", `${POST_LIMITS.programADay} messages in a day are the most for a program.`, { retry: 3_600 })
  }

  // ── Saying something ───────────────────────────────────────────────────────

  type Say = { project: Id; to: string; text: string; thread?: string | undefined; quotes?: Id | undefined; also?: string[] | undefined; origin: string | null }
  /** Where it stands and for whom it is. Nothing is written yet. */
  function aim(who: Writer, say: Say): Place & { whom: Id[]; ask: Id[] } {
    const me = asks(who), { project } = say, to = meant(me, project, say.to, "to"), quoted = say.quotes ? readable(me, project, say.quotes, "quotes") : null
    const also = (say.also ?? []).map(one => { const it = meant(me, project, one, "also"); return "who" in it ? it.who : no("wrong", "Only colleagues can be asked beside somebody.", { at: "also" }) })
    let place: Place, whom: Id[] = [], ask: Id[] = []
    const beside = say.thread !== undefined ? placeOf(me, project, say.thread, "thread") : quoted ? { room: see.room(project, quoted.room)!, thread: quoted.thread } : null
    if ("who" in to) { place = beside ?? { room: see.room(project, to.who === QUIN ? quinOf(keyOf(me)) : to.who)!, thread: null }; ask = [to.who] }
    else if ("person" in to) { if (who.program && !beside) none("to"); place = beside ?? { room: o.line(project, [to.person, who.person], who.person), thread: null }; whom = [to.person] }
    else {
      place = beside && beside.room.id === to.room.id ? beside : to
      const { ids, people } = named(project, say.text), others = inside.people.all().filter(({ id }) => id !== who.person && isAtLeast(inside.people.role(id, project), "member"))
      // In a thread whoever answered last there. In a room Quin, as long as nobody else is there who could be meant.
      const last = place.thread === null || place.room.kind === "direct" ? null : t.one<{ author: string }>("SELECT author FROM talk_message WHERE project = ? AND room = ? AND thread = ? AND author LIKE 'agent:%' AND kind <> 'notice' ORDER BY n DESC LIMIT 1", project, place.room.id, place.thread)?.author.slice(6) ?? null
      ask = ids.length ? ids : place.room.kind === "colleague" ? [place.room.id] : place.room.kind === "quin" ? [QUIN] : people.length ? [] : last ? [last] : others.length || place.room.kind === "direct" ? [] : [QUIN]
      whom = people
    }
    ask = [...new Set([...ask, ...also])]
    if (quoted && quoted.room !== place.room.id) no("wrong", "That message stands in another room. Answer it there.", { at: "quotes" })
    if (ask.length > POST_LIMITS.answersInOne) no("wrong", `${POST_LIMITS.answersInOne} colleagues in one message are the most.`, { at: "also" })
    if (place.room.kind === "view") no("not-now", `Nobody writes in # ${CHECKS}. Write in the thread of the task: it is the same talk.`, { at: "to" })
    if (place.room.closed !== null) no("not-now", "That room is closed. channels.archive opens it again.", { at: "to" })
    if (place.room.kind === "quin" && place.room.id !== quinOf(keyOf(me))) no("role", "Only the person whose talk with Quin it is writes there.", { at: "to" })
    // Their talk is theirs. Nothing of it goes to a model, whoever is named in it.
    if (place.room.kind === "direct") { if (!("room" in to) && "who" in to) no("not-now", "No agent can be asked in a talk between people. Ask in a room that everybody reads, or in your own talk with Quin.", { at: "to" }); ask = [] }
    return { ...place, whom: [...new Set([...ask, ...whom])], ask }
  }

  function say(who: Writer, input: Say): Id {
    const { project } = input
    member(who, project)
    if (input.origin) { const before = t.one<{ id: Id }>("SELECT id FROM talk_message WHERE origin = ?", input.origin); if (before) return before.id }
    const body = clean(input.text), to = aim(who, input), me = keyOf(asks(who)), at = inside.now()
    slowly(who)
    // "Stop" and "go on" are heard here, before any model, and once more when an answer comes that wanted something else.
    const order = who.program ? null : o.holds.order(project, body, to.ask)
    const { id, given } = t.write(() => {
      const thread = to.room.kind === "quin" && to.thread === null ? o.chats.at({ project, room: to.room.id, thread: newId("ch", at) }, me, oneLine(body.split("\n")[0]!, 60)).id : to.thread
      const { id } = keep(t, { project, room: to.room.id, thread, author: who.principal, name: who.name, actsFor: who.program ? who.person : null, through: who.through, body, whom: to.whom, quotes: input.quotes ?? null, origin: input.origin, may: who.role, at })
      links(id, project, body)
      t.run("UPDATE talk_thread SET updated = ? WHERE project = ? AND room = ? AND ifnull(thread, '') = ?", at, project, to.room.id, thread ?? "")
      const given = to.ask.map(seat => ({ turn: turns.ask({ project, room: to.room.id, thread, person: me, who: seat, messages: [id], at }), seat }))
      return { id, given }
    })
    tell(inside, "message.posted", message(t, id)!, id, `${who.name} wrote.`)
    for (const { turn, seat } of given) {
      if (order && seat !== QUIN) { const carried = o.holds.carry(order, turn, who); turns.first(turn, carried); void carried.then(done => { if (!done) give(turn, project, me) }) }
      else give(turn, project, me)
    }
    return id
  }
  /** Whoever used up a share of today's money for talking is answered by Quin, who has a share of his own and never falls silent. */
  function give(turn: Id, project: Id, person: Id): void { const it = turnById(t, turn); if (it && it.who !== QUIN && it.sent === 0 && !o.share(project, person)) turns.passOn(turn, "no-money"); else turns.give(turn) }

  // ── With one that is there ─────────────────────────────────────────────────

  const own = (who: Writer, project: Id, id: Id): Kept => {
    member(who, project)
    const row = readable(asks(who), project, id)
    return row.author === who.principal ? row : no("role", "Only whoever wrote a message can do that.", { at: "message" })
  }
  return {
    readable, say, links, placeOf, meant,
    /** For a trial: whether it would be taken, and in which words that is said. */
    would(who: Writer, input: Say): string[] {
      member(who, input.project)
      const body = clean(input.text), to = aim(who, input), where = to.room.kind === "quin" ? "the talk with Quin" : to.room.kind === "direct" ? "a talk between people" : `"${to.room.name || to.room.id}"${to.room.open ? ", where everybody in the project reads it" : ""}`
      return [`Writes in ${where}: "${oneLine(body, 600)}"`, ...(to.ask.length ? [`${to.ask.map(seat => o.shape.nameIn(input.project, seat)).join(" and ")} will answer.`] : [])]
    },

    again(who: Writer, project: Id, id: Id, to?: string): Id {
      const row = own(who, project, id), mine = t.all("SELECT t.* FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? AND (t.because IS NULL OR t.because NOT LIKE 't!_%' ESCAPE '!') ORDER BY t.at, t.rowid", row.id).map(raw => turnOf(t, raw)), at = inside.now(), me = keyOf(asks(who))
      if (row.removed !== null) no("not-now", "That message was deleted.")
      if (see.room(project, row.room)?.kind === "direct") no("not-now", "That is a talk between people. No agent answers there.")
      const latest = [...new Map(mine.filter(turn => turn.because === null).map(turn => [turn.who, turn])).values()], failed = latest.filter(({ state }) => state === "failed"), other = to === undefined ? null : meant(asks(who), project, to, "to")
      const whom = other === null ? failed.map(turn => turn.who) : "who" in other ? [other.who] : no("wrong", "Say which colleague, or quin.", { at: "to" })
      if (!whom.length) no("not-now", latest.some(turn => ["waits", "read", "looking"].includes(turn.state)) ? "It is still on its way." : latest.length ? "It has its answer." : "It was for nobody by name. Say with `to` who should answer.")
      slowly(who)
      const next = t.write(() => whom.map(seat => {
        const before = latest.find(turn => turn.who === seat) ?? latest[0], messages = (before?.messages ?? [row.id]).filter(id => message(t, id)?.removed === null)
        if (before && before.who === seat && ["waits", "read", "looking"].includes(before.state)) no("not-now", "It is still on its way.")
        if (before && before.who === seat && before.state !== "failed") no("not-now", "It has its answer.")
        // Given to Quin after somebody of the team had it. It is his to take up, and what comes of it is followed like any wish.
        const gives = seat === QUIN && before && before.who !== QUIN, wish = gives && before.state !== "failed" ? o.wishes.give(before, row.body) : null
        const turn = turns.ask({ project, room: row.room, thread: row.thread, person: me, who: seat, messages, at, because: wish ?? (gives ? before.id : null) })
        if (gives && !wish) t.run("UPDATE talk_turn SET state = 'passed', reason = 'asked-quin', since = ?, instead = ?, answer = NULL WHERE id = ?", at, turn, before.id)
        return turn
      }))
      for (const turn of next) { turns.told(turn); give(turn, project, me) }
      return row.id
    },

    change(who: Writer, project: Id, id: Id, text: string): Id {
      const row = own(who, project, id), body = clean(text), at = inside.now()
      if (row.removed !== null) no("not-now", "That message was deleted.")
      if (body === row.body) return row.id
      const engine = inside.engine(project), had = t.all("SELECT t.* FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? ORDER BY t.at, t.rowid", id).map(raw => turnOf(t, raw)), open = had.filter(turn => ["waits", "read", "looking"].includes(turn.state)), over = [...new Map(had.map(turn => [turn.who, turn])).values()].filter(turn => turn.who !== QUIN && (turn.state === "answered" || turn.state === "left"))
      const next = t.write(() => {
        t.run("UPDATE talk_message SET body = ?, edited = ? WHERE id = ?", body, at, id)
        links(id, project, body)
        for (const turn of open) t.run("UPDATE talk_turn SET sent = 0 WHERE id = ?", turn.id)
        // Whoever read the old words gets the new ones. For a comma nobody is asked again.
        return plainOf(body) === plainOf(row.body) ? [] : over.map(turn => turns.ask({ project, room: row.room, thread: row.thread, person: turn.person, who: turn.who, messages: [id], at }))
      })
      tell(inside, "message.changed", row, id, `${who.name} changed a message.`)
      for (const turn of open) {
        if (turn.who === QUIN) turns.changed(turn.id)
        else if (turn.sent && engine) void engine.act({ kind: "turn.drop", turn: turn.id, item: id }, who.principal).catch(() => {}).then(() => turns.send(turn.id))
        else void turns.send(turn.id)
      }
      for (const turn of next) turns.give(turn)
      return id
    },

    /** The text goes, here and in the engine. The line that there was one stays, and what came of it as well. */
    remove(who: Writer, project: Id, id: Id): string {
      member(who, project)
      const row = readable(asks(who), project, id), mine = row.author === who.principal, agents = row.author.startsWith("agent:") && who.program === null && allows(who.role, "owner")
      if (!mine && !agents) no("role", row.author.startsWith("agent:") ? "Only an owner can delete a message of an agent." : "Only whoever wrote a message can delete it.", { at: "message" })
      if (row.removed !== null) return "It is deleted."
      const at = inside.now(), had = t.all("SELECT t.* FROM talk_turn t JOIN talk_turn_message tm ON tm.turn = t.id WHERE tm.message = ? ORDER BY t.at", id).map(raw => turnOf(t, raw)), readers = [...new Set(had.filter(({ state, who }) => ["read", "looking", "answered", "left"].includes(state) && who !== QUIN).map(turn => o.shape.nameIn(project, turn.who)))], wish = o.wishes.undone(id)
      let end: (() => void) | null = null
      t.write(() => {
        t.run("UPDATE talk_message SET body = '', removed = ?, steps = NULL WHERE id = ?", at, id)
        for (const table of ["talk_link", "talk_file", "talk_sign", "talk_remind"]) t.run(`DELETE FROM ${table} WHERE message = ?`, id)
        t.run("UPDATE talk_card SET detail = '', state = CASE state WHEN 'open' THEN 'dismissed' ELSE state END, title = 'Deleted', note = '', action = '{}' WHERE message = ?", id)
        // A talk is called by its first words, and a wish by words about it.
        const first = oneLine(row.body.split("\n")[0]!, 60)
        t.run("UPDATE talk_thread SET title = 'A deleted message' WHERE project = ? AND room = ? AND ifnull(thread, '') = ? AND title = ?", project, row.room, row.thread ?? "", first)
        end = o.wishes.forget(id)
        for (const turn of had) if (["waits", "read", "looking"].includes(turn.state) && turn.messages.every(one => message(t, one)?.removed !== null)) turns.end(turn.id, "left", null)
        t.run("INSERT OR IGNORE INTO talk_forget(project, origin, at) VALUES(?,?,?)", project, row.origin?.startsWith("engine:") ? row.origin.split(":").at(-1)! : id, at)
      })
      t.settle()
      ;(end as (() => void) | null)?.()
      tell(inside, "message.changed", row, id, `${who.name} deleted a message.`)
      for (const turn of had.filter(({ state }) => ["waits", "read", "looking"].includes(state))) { if (turn.who === QUIN) turns.changed(turn.id); else void inside.engine(project)?.act({ kind: "turn.drop", turn: turn.id, item: id }, who.principal).catch(() => {}) }
      return ["It is deleted.", ...(readers.length ? [`${readers.join(" and ")} had read it.`] : []), ...(wish ? [wish] : [])].join(" ")
    },
    own,
  }
}
