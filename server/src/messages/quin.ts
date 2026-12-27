// Quin's part in a room. He gets his turn like any colleague: everything one person says to him in one place until the answer is there. His model, his tools
// and his cards are those of orchestrator/, and what he reads of a room is made here.

import type { Api, Answer } from "../../../api/contract"
import { isName, operation } from "../../../api/operations"
import { TALK_LIMITS } from "../../../engine/src/talk/types"
import type { ChatMessage, Id, Role } from "../protocol"
import { madeBy, type Answering, type By, type Chat, QUIN_SIGN_IN } from "../orchestrator/chat"
import type { Follows, Person } from "../orchestrator/hands"
import { lower } from "../people/roles"
import type { Called } from "./called"
import type { TalkChats } from "./chats"
import { clock, type Inside, tell } from "./inside"
import { oneLine, QUIN_NAME, turnSays, wishSays } from "./says"
import { OPEN, partsOf, QUIN_ACTOR, type Shape } from "./shape"
import { keep, type Kept, linksOf, message, messageOf, titleAsked, turn as turnById, type Turned, type Wished } from "./store"
import type { QuinSide, Turns } from "./turns"
import { QUIN } from "./types"
import type { Wishes } from "./wishes"

const HISTORY = 20, OF_AN_EXCHANGE = 6
/** Somebody who writes on and on is answered when it is quiet for a moment, and not begun with again each time. */
const BEGINS = 2, QUIET_MS = 4_000
/** Right after a start the engines are not there yet, and he could neither look nor begin anything. So long he waits for them. */
const STARTS_MS = 30_000

type Mine = { mark: string; had: Id[]; answering: Answering | null; begins: number; timer: Timer | null; over: boolean }
export type Quin = QuinSide & { /** A goal that was asked for and not begun, because the engine was away. */ finish(wish: Id): Promise<void>; resume(): void; close(): void }
export function openQuin(inside: Inside, o: { turns: Turns; chats: TalkChats; wishes: Wishes; shape: Shape; called: Called; /** Null: there are no conversations in this factory now. */ chat(): Pick<Chat, "answer" | "missing"> | null; api(): Pick<Api, "call"> | null }): Quin {
  const { t } = inside, { turns, wishes } = o, running = new Map<Id, Mine>(), opened = inside.now(), finishing = new Set<Id>()
  let closed = false
  const starts = (project: Id): boolean => inside.engine(project)?.can() === null && inside.now() - opened < STARTS_MS
  const rowsOf = (turn: Turned): Kept[] => turn.messages.map(id => message(t, id)!).filter(row => row.removed === null)
  const markOf = (rows: readonly Kept[]): string => rows.map(({ id, edited }) => `${id} ${edited ?? ""}`).join(",")

  function take(turn: Turned): void {
    // Whoever looks after the turns comes back every second.
    if (closed || starts(turn.project)) return
    const rows = rowsOf(turn), mark = markOf(rows), now = running.get(turn.id)
    if (now?.mark === mark || now?.answering?.began()) return
    if (now) stop(now)
    const mine: Mine = { mark, had: rows.map(({ id }) => id), answering: null, begins: (now?.begins ?? 0) + 1, timer: null, over: false }
    running.set(turn.id, mine)
    const go = (): void => { mine.timer = null; void begin(turn.id, mine).catch((error: Error) => { inside.log(`Quin could not answer: ${error.message}`); fail(turn.id, mine, "no-reply") }) }
    if (mine.begins > BEGINS) mine.timer = setTimeout(go, QUIET_MS); else go()
  }
  function stop(mine: Mine): void { mine.over = true; if (mine.timer) clearTimeout(mine.timer); mine.answering?.stop() }
  function drop(id: Id): void { const mine = running.get(id); if (mine) { stop(mine); running.delete(id) } }
  function fail(id: Id, mine: Mine, reason: "no-reply" | "no-model"): void { if (mine.over) return; mine.over = true; running.delete(id); for (const one of t.write(() => turns.end(id, "failed", reason))) turns.told(one) }

  /** "@Mara make it green" is said to Mara, and what is wished for is "make it green". Who it was for stands above it. */
  function said({ id, body }: Kept): string {
    let at = 0
    for (const link of linksOf(t, id)) if (link.kind === "agent" && link.start === at) at += link.length + (/^[,:]?\s*/.exec(body.slice(at + link.length))?.[0].length ?? 0)
    return body.slice(at) || body
  }

  // ── What he reads ──────────────────────────────────────────────────────────

  /** The last things that were said there, whoever said them. Of a goal also what the engine's Quin told colleagues: people know only one Quin. */
  function heard(turn: Turned, rows: readonly Kept[]): Kept[] {
    const first = rows[0]!.n, before = t.all(`SELECT * FROM talk_message WHERE project = ? AND room = ? AND (ifnull(thread, '') = ? OR (author = '${QUIN_ACTOR}' AND origin LIKE 'engine:%')) AND kind <> 'notice' AND removed IS NULL AND n < ? ORDER BY n DESC LIMIT ${HISTORY}`, turn.project, turn.room, turn.thread ?? "", first).map(messageOf).reverse()
    // What they point at can be older than that. Of an exchange it is all of it.
    const pointed = rows.flatMap(({ quotes }) => { const row = quotes ? message(t, quotes) : null; return !row || row.removed !== null || row.room !== turn.room ? [] : row.exchange ? t.all(`SELECT * FROM talk_message WHERE exchange = ? AND removed IS NULL ORDER BY n LIMIT ${OF_AN_EXCHANGE}`, row.exchange).map(messageOf) : [row] }).filter(row => !before.some(({ id }) => id === row.id))
    return [...before, ...pointed]
  }
  function lineOf(row: Kept, chat: Id): ChatMessage {
    const engines = row.author === QUIN_ACTOR && (row.origin?.startsWith("engine:") ?? false), blank = { id: row.id, session: chat, body: row.body, steps: [], proposals: [], state: "done" as const, error: "", cost: 0, model: "", at: row.at }
    if (engines) return { ...blank, role: "user", author: `You said to ${row.whom.map(one => o.shape.nameIn(row.project, one)).join(" and ") || "the team"}, ${clock(inside, row.at)}` }
    if (row.author === QUIN_ACTOR) return { ...blank, role: "orchestrator", author: QUIN_NAME, steps: row.steps as ChatMessage["steps"], proposals: o.chats.cardsOf(row.id), state: row.state ?? "done" }
    return { ...blank, role: "user", author: row.author.startsWith("agent:") ? `${row.name}, of the team` : row.name }
  }
  /** Where he is, why it is him, and what is his to do. Sentences of ours only: nobody's words and no title stand in it. */
  function noteOf(turn: Turned, open: boolean, mine: readonly Wished[]): string {
    const room = turn.room.startsWith(`${QUIN}:`) ? null : /^G\d+$/.test(turn.room) ? `the room of goal ${turn.room}${turn.thread && /^T\d+$/.test(turn.thread) ? `, in the talk about task ${turn.thread}` : ""}` : /^[a-z_]+-\d+$/.test(turn.room) ? `the room of ${o.shape.nameIn(turn.project, turn.room)} (${turn.room})` : "a room of the project", asked = turn.because?.startsWith("t_") ? turnById(t, turn.because) : null, via = mine.find(({ via }) => via !== null)?.via
    return [
      turn.messages.length > 1 && "The last messages in a row are one thought. Go by what is left of it after the last one: what was taken back in it was never asked for.",
      room && `This is in ${room}. ${open ? "Everybody in the project reads it." : "Only the people in it read it."} <conversation> holds the last things that were said there, by whoever it was.`,
      asked && `The message was for ${o.shape.nameIn(turn.project, asked.who)}. ${turnSays({ name: o.shape.nameIn(turn.project, asked.who), state: "passed", reason: asked.reason, since: asked.since, instead: QUIN_NAME, time: o.shape.time }).replace("Quin answers", "You answer")} Answer in your own name, from what the record shows.`,
      mine.length > 0 && `${via ? `${o.shape.nameIn(turn.project, via)} has answered this message and handed the wish in it on to you, so leave questions in it alone` : "There is a wish in this message"}. Take the wish up now. Start a goal for it, with whole sentences of the person as its title and its text, unless exactly that is being made already. When the person took it back in a later sentence, do nothing. Then say in one or two sentences what becomes of it. When it cannot or must not be done, say why, and write as the last line, for the program and not for the person: [not done: the reason in a few words]`,
    ].filter(Boolean).join("\n")
  }

  // ── One answer ─────────────────────────────────────────────────────────────

  async function begin(id: Id, mine: Mine): Promise<void> {
    const turn = turnById(t, id), rows = turn ? rowsOf(turn) : [], last = rows.at(-1)
    if (!turn || !last || mine.over || !OPEN.includes(turn.state)) return void running.delete(id)
    const { program, person } = partsOf(turn.person), role = inside.people.role(person, turn.project), chat = o.chat(), missing = chat ? chat.missing(turn.project) : "off"
    const by: By = { id: "", user: inside.people.all().find(one => one.id === person)?.name ?? last.name, role: lower(roleOf(last) ?? "viewer", role ?? "viewer"), person }
    const open = wishes.of(turn)
    // Something was asked for already when the service was stopped. The same is asked once more, and it is made once.
    for (const wish of [...open, wishes.under(last.id)]) if (wish && await finished(turn, wish, by, mine)) return
    if (mine.over) return
    if (!chat || missing) return fail(id, mine, "no-model")
    if (t.write(() => turns.move(id, "looking", null))) turns.told(id, "Quin looks it up.")
    const room = inside.see.room(turn.project, turn.room), isOwn = room?.kind === "quin", talk = t.write(() => o.chats.at(turn, turn.person, `About "${oneLine(o.shape.nameOfRoom(turn.project, turn.room), 100)}"`)), before = heard(turn, rows)
    mine.answering = chat.answer({
      chat: talk.id, project: turn.project, by, payer: turn.person, text: rows.map(said).join("\n"), asked: last.id,
      history: before.map(row => lineOf(row, talk.id)), theirs: new Set(before.filter(({ author }) => author === last.author).map(({ id }) => id)), note: noteOf(turn, room?.open ?? false, open), open: !isOwn, guest: program !== null,
      follows: follows(turn, rows, open, mine),
      first(reply) {
        t.run("UPDATE talk_message SET answers = ?, whom = ? WHERE id = ?", id, JSON.stringify([turn.person]), reply)
        const over = turns.end(id, "answered", null, { answer: reply })
        queueMicrotask(() => { for (const one of over) turns.told(one) })
      },
      over(end) {
        if (mine.over) return
        mine.over = true
        running.delete(id)
        const now = turnById(t, id)!, late = now.messages.filter(one => !mine.had.includes(one) && message(t, one)?.removed === null)
        const begun = end.how !== "done" && end.reply === null && end.did ? [...open.map(({ id }) => wishes.get(id)!), wishes.under(last.id)].find(wish => wish?.state === "goal") : undefined
        if (begun) announce(now, begun, by)
        const over = t.write(() => {
          t.run("UPDATE talk_turn SET usd = ? WHERE id = ?", end.model ? end.cost : null, id)
          if (late.length) for (const one of late) t.run("DELETE FROM talk_turn_message WHERE turn = ? AND message = ?", id, one)
          return end.how === "done" ? turns.end(id, "left", null) : turns.end(id, "failed", "no-reply")
        })
        for (const one of over) turns.told(one)
        if (end.aside) for (const wish of open) wishes.declined(wish.id, end.aside)
        if (late.length) turns.give(t.write(() => turns.ask({ ...now, messages: late, at: inside.now() })))
        if (end.reply && end.how === "done") o.called.answered({ ...now, state: "answered", answer: end.reply })
      },
    })
  }
  const roleOf = (row: Kept): Role | null => t.one<{ may: Role | null }>("SELECT may FROM talk_message WHERE id = ?", row.id)?.may ?? null

  /** Every goal that comes of what somebody says is written down before it is asked for, so that it is made once and followed to its end. */
  function follows(turn: Turned, rows: readonly Kept[], open: readonly Wished[], mine: Mine): Follows {
    const last = rows.at(-1)!, used = new Map<Record<string, unknown>, Id>()
    let told = false
    return {
      better(name) {
        // "Can it be green / or never mind": of several lines only a colleague who read them all has said that a wish is left. Without that a card asks.
        if (name !== "goals.create" || told || (rows.length > 1 && !open.length)) return null
        told = true
        return `Nothing was started yet. It begins at once, without a card, when its title and its text are the person's own sentence, word for word. This is what they wrote: ${rows.map(row => `"${oneLine(said(row), 600)}"`).join(" ")} Call start_goal again with the sentence that says the wish. If none of them says it by itself, call it again as it was, and a card asks the person.`
      },
      async before(name, input) {
        // People write in bits. What they say a second later can be "or never mind", and then he begins again without having done anything.
        const quiet = last.at + TALK_LIMITS.quietMs - inside.now()
        if (quiet > 0) await Bun.sleep(quiet)
        if (mine.over) return { refused: "The person has said more. This answer is over." }
        if (name !== "goals.create") return null
        const next = open.find(({ id }) => ![...used.values()].includes(id)), wish = next?.id ?? (open.length ? null : t.write(() => wishes.own(last, turn.person, String(input["title"] ?? ""))))
        if (wish === null) return open.length ? { refused: "One wish becomes one goal, and it is one already." } : null
        if (!wishes.begins(wish, input)) { const { state } = wishes.get(wish)!; return { refused: state === "back" ? "The person took this wish back." : state === "with-quin" ? "This was asked for already. The engine did not answer yet, and the goal begins as soon as it does." : "This wish is a goal already." } }
        used.set(input, wish)
        return { key: `wish:${wish}` }
      },
      after(name, input, answer) {
        const wish = used.get(input)
        if (wish) return became(wish, answer)
        if (answer.got !== "problem" && isName(name) && operation(name).effect === "changes" && open[0]) wishes.became(open[0].id, "work", madeBy(answer))
      },
    }
  }
  /** An engine that does not answer has not said no. What was asked for stays written down then, and it is asked once more. */
  const isLater = (answer: Answer): boolean => answer.got === "problem" && ["engine-silent", "running", "unsure"].includes(answer.problem.code)
  function became(wish: Id, answer: Answer): void { if (isLater(answer)) return; if (answer.got === "problem") wishes.not(wish); else wishes.became(wish, "goal", madeBy(answer)) }

  async function askAgain(wish: Wished, by: By): Promise<Wished> {
    if (wish.state !== "with-quin" || wish.doing === null) return wish
    const who: Person = { kind: "person", person: { id: by.person, name: by.user, role: by.role }, signIn: `${QUIN_SIGN_IN}${wish.id}`, surface: "agent" }, answer = await o.api()?.call(who, "goals.create", JSON.parse(wish.doing), { key: `wish:${wish.id}` })
    if (answer) became(wish.id, answer)
    return wishes.get(wish.id)!
  }
  /** True: it was begun before a stop, and now it is there. */
  async function finished(turn: Turned, wish: Wished, by: By, mine: Mine): Promise<boolean> {
    const now = await askAgain(wishes.get(wish.id)!, by)
    // Of another turn about the same message: then this one still has something to answer.
    const isMine = turn.because === now.id || (turn.because === null && now.via === null && now.at >= turn.at) || wish.doing !== null
    if (mine.over || now.state !== "goal" || !isMine) return false
    announce(turn, now, by)
    mine.over = true
    running.delete(turn.id)
    return true
  }
  /** He began it and no words of his came. The program says what is so. */
  function announce(turn: Turned, now: Wished, by: By): void {
    const goal = inside.work(turn.project)?.goals.find(({ id }) => id === now.became)?.title ?? titleAsked(now)
    const said = t.write(() => { const { id } = keep(t, { project: turn.project, room: turn.room, thread: turn.thread, author: QUIN_ACTOR, name: QUIN_NAME, actsFor: by.person, whom: [turn.person], body: wishSays("goal", now.line, { became: goal }), answers: turn.id, origin: `wish-goal:${turn.id}`, at: inside.now() }); return { id, over: turns.end(turn.id, "answered", null, { answer: id }) } })
    tell(inside, "message.posted", turn, said.id, `${QUIN_NAME} answers.`)
    for (const one of said.over) turns.told(one)
  }

  return {
    take, drop,
    async finish(id) {
      const wish = wishes.get(id), row = wish && message(t, wish.message), role = wish && inside.people.role(partsOf(wish.person).person, wish.project)
      if (closed || !row || !role || finishing.has(id) || starts(wish.project)) return
      finishing.add(id)
      try { await askAgain(wish, { id: "", user: row.name, role: lower(roleOf(row) ?? "viewer", role), person: partsOf(wish.person).person }) } finally { finishing.delete(id) }
    },
    again(id) { const turn = turnById(t, id); if (turn) take(turn) },
    /** After a start. Half an answer goes, and he is asked again, unless something was done in it that would then be done twice. */
    resume(): void {
      for (const row of t.all("SELECT * FROM talk_message WHERE state = 'streaming' AND answers IS NOT NULL").map(messageOf)) {
        const turn = turnById(t, row.answers!), touched = o.chats.cardsOf(row.id).length > 0 || row.steps.some(({ tool }) => isName(tool) && operation(tool).effect === "changes")
        const taken = turn && t.one("SELECT 1 FROM talk_turn WHERE project = ? AND room = ? AND ifnull(thread, '') = ? AND person = ? AND who = ? AND state IN ('waits', 'read', 'looking')", turn.project, turn.room, turn.thread ?? "", turn.person, QUIN) !== null
        if (!turn || touched || taken) t.run("UPDATE talk_message SET state = 'stopped', error = 'The factory was started again before this answer was finished.' WHERE id = ?", row.id)
        else t.write(() => {
          o.chats.chats.removeChatMessages([row.id])
          t.run("UPDATE talk_turn SET state = 'waits', reason = NULL, answer = NULL WHERE id = ?", turn.id)
          t.run("UPDATE talk_turn SET answer = NULL WHERE instead = ?", turn.id)
        })
      }
    },
    close(): void { closed = true; for (const mine of running.values()) { mine.over = true; if (mine.timer) clearTimeout(mine.timer) } running.clear() },
  }
}
