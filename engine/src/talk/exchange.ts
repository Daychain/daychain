// Colleagues among themselves: they write to each other, they disagree with a judge, and somebody settles it. docs/messages.md, section 6.
//
// A talk ends by itself: whoever sees that it is clear what happens next says so. For the times when nobody does, every brake is here and in
// the program, not in a prompt: how many messages, how many people, how often, for how much money. Only the field for the receiver makes
// anybody answer. A name in a text never does.
//
// A verdict never hangs on a talk. All that a judge can do in one is to ask that somebody else looks at the same change.

import { isDeepStrictEqual } from "node:util"
import type { ActionResult, Crew, Grant, Id, ModelPick, Principal, Profile, ToolResult } from "../contract"
import type { Flow, SessionGrant, Store } from "../core"
import { done, onlyPerson, refuse } from "../core/flow"
import type { Later } from "../core/hands"
import { sameActor, whoIs } from "../core/rules"
import { askGrant } from "../core/grants"
import type { Outside } from "../core/holds"
import { findingsText } from "../context/render"
import { readable } from "../git/patch"
import type { Sessions } from "../run/sessions"
import { oneLine } from "../text"
import type { Clock } from "../tools/clock"
import { bad, Denied, good } from "../tools/result"
import { colleagueBlock, linesOf, said } from "./box"
import type { Holds } from "./hold"
import { newId } from "./ids"
import { lineFault, lineOf, plainLine } from "./line"
import type { Looks } from "./look"
import type { Models } from "./models"
import { LEAD_SEAT, type Names, QUIN, roleOf } from "./names"
import type { ExchangeRow, RunKind } from "./record"
import type { Shorts } from "./short"
import { closingFault, type LookAt } from "./tools"
import { type Box, plainAnswer, unquoted } from "./turns"
import { type Closing, TALK_LIMITS as LIMITS } from "./types"
import { colleagueBrief, colleagueWords, FOR_PEOPLE, languageOf, onceMore, partOf } from "./words"

const WRITERS = ["tester", "coder", "senior"], JUDGES = ["reviewer", "signer", "user_tester"]
/** A session for a colleague gets this long, and one that finds no place at a model waits this long for it. */
const SESSION_MS = 90_000, PLACE_MS = 20_000
const LOOK_MS = 200
/** The words of the program in the place of a line that nobody could use. */
const NOBODY = "Nobody answered."

export type ExchangeDeps = {
  store: Store; flow: Flow; profile: Profile; crew: Crew | null; clock: Clock; outside: Outside; names: Names; holds: Holds; shorts: Shorts; looks: Looks; models: Models
  sessions: Pick<Sessions, "heldBy">; boxes: Map<number, Box>
  /** Short sessions that answer people. They go first. */
  people(): number
  /** Whether a session at work reads nothing any more. */
  isOver(attempt: number): boolean
}
export type Exchanges = ReturnType<typeof createExchanges>
type Own = { run: number; cut: boolean; done: Promise<void> }
/** What a session that speaks for a colleague is asked to do. */
export type Speech = { ref: Id; kind: RunKind; cause: Id | null; seat: Id; judge: boolean; system: string; brief: string; grant: SessionGrant; about: { goal: Id; task: Id | null }; /** Whether its line for people is used. */ line: boolean; own: Own; ms?: number }

export const actorOf = (seat: Id): Principal => `agent:${seat === QUIN ? LEAD_SEAT : seat}`

export function createExchanges({ store, profile, crew, clock, outside, names, holds, shorts, looks, models, sessions, boxes, people, isOver }: ExchangeDeps) {
  const { rules } = models, now = clock.now
  /** Short sessions by the talk they are for, and letters by an id of their own. */
  const running = new Map<Id, Own>()
  /** What a short session may look up, and how often it did. */
  const subjects = new Map<number, { seat: Id; goal: Id; task: Id | null; looks: number }>()
  let closing = false

  const listener = (seat: Id) => ({ name: names.of(seat), role: roleOf(seat === QUIN ? LEAD_SEAT : seat)! })
  const self = (seat: Id) => ({ ...listener(seat), product: profile.name, crew })
  const atWork = (seat: Id) => store.running().find(attempt => attempt.seat === seat) ?? null
  const boxOf = (seat: Id): Box | null => { const attempt = atWork(seat), box = attempt && boxes.get(attempt.id); return box && !isOver(box.attempt) ? box : null }
  const nap = (): Promise<void> => new Promise(resolve => clock.after(LOOK_MS, resolve))
  const stamp = (): string => new Date(now()).toISOString().slice(0, 16).replace("T", " ")
  /** Their words as the record keeps them: whole lines, nothing hidden. */
  const plain = (text: string): string => linesOf(text).join("\n").trim().slice(0, LIMITS.betweenChars)

  // ── The change that a judge spoke about ────────────────────────────────────

  /** What was judged: the code, or the tests when nobody had to write code. */
  function changeOf(task: Id) {
    const code = store.change(task, "code")
    return code && !code.patch.files.length ? store.change(task, "tests") ?? code : code
  }
  const versionOf = (task: Id | null): string | null => (task ? changeOf(task)?.patch.digest ?? null : null)
  /** One other look for each version of a change. */
  const mayLook = (x: ExchangeRow): boolean => x.task !== null && x.version !== null && x.version === versionOf(x.task) && !store.exchangesOn(x.goal, x.task).some(other => other.version === x.version && (other.looked || other.state === "look-again"))

  // ── A short session that speaks ────────────────────────────────────────────

  /** A model that has a place and that there is money for. Waits a moment for one. */
  async function placed(seat: Id, own: Own): Promise<ModelPick | null> {
    for (const end = now() + PLACE_MS; !own.cut && !closing; await nap()) {
      const usable = models.usable(seat), pick = usable.filter(one => models.payable(one, true)).find(shorts.place)
      if (pick) return pick
      if (now() >= end || (usable.length && !usable.some(one => models.payable(one, true)))) return null
    }
    return null
  }

  /** Asks for the one line at most twice. Null: there is none, or it was stopped. */
  async function speak(o: Speech): Promise<Closing | null> {
    const { own } = o, patch = o.about.task ? changeOf(o.about.task)?.patch ?? null : null
    let before = "", fault = "", kept: Closing | null = null
    for (let tries = 0; tries < 2 && !own.cut && !closing; tries++) {
      const pick = await placed(o.seat, own)
      if (!pick) break
      own.run = store.addRun({ seat: o.seat === QUIN ? LEAD_SEAT : o.seat, kind: o.kind, ref: o.ref, cause: o.cause, provider: pick.provider ?? null, model: pick.model, unpriced: sessions.heldBy(pick) === "minutes" })
      subjects.set(-own.run, { seat: o.seat, ...o.about, looks: 0 })
      const said = await shorts.run({ run: own.run, seat: o.seat === QUIN ? LEAD_SEAT : o.seat, pick, grant: before ? { ...o.grant, tools: [] } : o.grant, ms: o.ms ?? SESSION_MS, usd: LIMITS.answerUsd, system: o.system, brief: before ? `${o.brief}\n\n${onceMore(before, fault, o.judge, crew)}` : o.brief })
      subjects.delete(-own.run)
      if (own.cut || closing) return null
      if (!said.ok) continue
      const read = closingOf(said.text, o.judge)
      if (typeof read === "string") { [before, fault] = [said.text || "(nothing)", read]; continue }
      kept = read
      const wrong = o.line ? lineFault(read.about, patch) : null
      if (!wrong) return read
      ;[before, fault] = [said.text, `"about" is not a line for the owner. ${wrong}`]
    }
    // What it had to say is worth more than the line.
    return kept && { ...kept, about: "" }
  }

  const grantFor = (seat: Id, task: Id | null): SessionGrant => ({ ...askGrant(roleOf(seat === QUIN ? LEAD_SEAT : seat)!, task), tools: ["look_up"], sayTo: "none" })

  // ── Who says what next ─────────────────────────────────────────────────────

  /** Writes down what somebody says, and whose turn it is after that. Somebody at work who only has to know it gets it with her next result. */
  function put(x: ExchangeRow, from: Id, words: string, next: Id | null, kind: "question" | "progress" | "objection" | "finding" | "decision", over: { version?: string; about?: string; tells?: Id[] } = {}): void {
    const others = over.tells ?? x.between.filter(seat => seat !== from)
    const message = store.addMessage({ from: actorOf(from), to: others.map(actorOf), task: x.task, kind, body: words, exchange: x.id, about: over.about ?? null })
    store.saidThere(x.id, next, over.version ?? null)
    for (const seat of others) if (seat !== next && !(x.version !== null && WRITERS.includes(roleOf(seat) ?? ""))) boxOf(seat)?.mail.push({ exchange: x.id, message })
  }

  /** What somebody answered. False: it is over, or somebody else had it. */
  function reply(id: Id, seat: Id, by: string, say: Closing): boolean {
    return store.write(() => {
      const x = store.exchange(id)
      if (!x || x.state !== "talking" || x.takenBy !== by) return false
      const words = plain(say.text), nothing = plainAnswer(words) === "", talk = store.saidIn(id), asker = talk.at(-1)?.from.slice("agent:".length) ?? null
      const look = say.look_again === true && x.version !== null
      if (seat === QUIN && x.count >= LIMITS.inExchange) {
        if (!nothing) put(x, QUIN, words, null, "decision")
        store.endExchange(id, look && mayLook(x) ? "look-again" : "by-quin")
        return true
      }
      if (!nothing) put(x, seat, words, say.answer && !look ? (x.count + 1 >= LIMITS.inExchange ? QUIN : asker === LEAD_SEAT ? QUIN : asker) : null, "progress")
      if (look) store.endExchange(id, mayLook(x) ? "look-again" : "settled")
      else if (nothing || !say.answer) store.endExchange(id, "settled")
      return true
    })
  }

  /** A person hears once that it went too far, in the name of the one who leads. */
  function tooFar(x: ExchangeRow): void {
    const key = `talk.told:${x.cause}`, person = store.turnsWith(x.cause!)[0]?.person
    store.write(() => {
      store.endExchange(x.id, "settled")
      if (!person || store.setting(key) !== null) return
      store.setSetting(key, String(now()))
      store.addMessage({ from: actorOf(QUIN), to: [`person:${person}`], task: null, kind: "notice", exchange: x.id, about: null, body: `The team has talked ${LIMITS.fromOneMessage} times about what you wrote, last about "${x.about}". I stopped it there. Write to me if you want them to go on.` })
    })
  }

  function lookAt(id: Id): void {
    let x = store.exchange(id)
    if (closing || !x || x.state !== "talking" || running.has(id)) return
    if (x.takenBy !== null) {
      const attempt = Number(/^attempt:(\d+)$/.exec(x.takenBy)?.[1]), box = boxes.get(attempt), had = box?.asked.get(id)
      if (had && !isOver(attempt) && had.calls < LIMITS.answerWithinCalls && now() < had.since + LIMITS.answerWithinMs) return
      store.freeExchange(id, x.takenBy)
      x = store.exchange(id)!
    }
    const { next } = x
    if (next === null || now() >= x.last + LIMITS.turnMs) return store.endExchange(id, "settled")
    if (x.cause !== null && store.sessionsFrom(x.cause) >= LIMITS.fromOneMessage) return tooFar(x)
    const role = roleOf(next), box = boxOf(next)
    // A maker who objected answers in her own call, see object(). Everybody else at work gets it with the next result.
    if (x.version !== null && WRITERS.includes(role ?? "")) return
    if (box && WRITERS.includes(role ?? "") && !box.asked.has(id) && !holds.of(box.attempt) && now() - x.last < LIMITS.shortAfterMs) return
    if (outside.look().length || people() + running.size >= LIMITS.shortAtOnce) return
    const own: Own = { run: 0, cut: false, done: Promise.resolve() }, by = `short:${newId("x")}`
    if (!store.claimExchange(id, next, by)) return
    running.set(id, own)
    own.done = answer(x, next, by, own)
      .catch(error => { store.event("engine", "engine", `A talk failed inside the engine: ${oneLine(String((error as Error).message), 200)}`); if (store.exchange(id)?.takenBy === by) store.endExchange(id, "settled") })
      .finally(() => { running.delete(id); look() })
  }
  function look(): void { if (!closing) for (const x of store.openExchanges()) lookAt(x.id) }

  /** The short session for whoever has to say something. */
  async function answer(x: ExchangeRow, seat: Id, by: string, own: Own): Promise<void> {
    const talk = store.saidIn(x.id), last = talk.at(-1)!, asker = last.from.slice("agent:".length), settles = seat === QUIN && x.count >= LIMITS.inExchange, judge = x.version !== null
    const finding = judge && x.task ? store.findings(x.goal).filter(one => one.task === x.task && one.state === "open") : [], busy = atWork(seat), to = listener(asker)
    const say = await speak({
      ref: x.id, kind: "exchange", cause: x.cause, seat, judge, system: colleagueWords(self(seat)), grant: grantFor(seat, x.task), about: { goal: x.goal, task: x.task }, line: false, own,
      brief: colleagueBrief({
        now: stamp(), self: self(seat), to, working: busy !== null, team: looks.team(), record: seat === QUIN ? null : looks.record(seat), wish: wishOf(x.goal), judge,
        fixed: [
          ...(busy && JUDGES.includes(busy.role) ? ["You are judging a change right now, in another session. Nothing about it is settled, and nothing said here reaches that session."] : []),
          ...(judge && !settles ? ["You judged this change and sent it back. Your verdict stands, and nothing you say here changes it. When what your colleague saw is right, ask for another look: another judge then gets the same change."] : []),
        ],
        // The change is there without looking it up: some models answered from memory instead.
        matter: [...(finding.length ? [{ title: "The findings that are open, as they were judged", text: findingsText(finding) }] : []), ...(judge && x.task ? [{ title: "The change that was judged", text: readable(changeOf(x.task)!.patch) }] : [])],
        talk: talk.slice(0, -1).map(one => ({ name: names.ofActor(one.from), words: one.body })), last: last.body,
        ask: settles
          ? `They do not come to an end by themselves, so you settle it now, in one sentence with the reason. ${judge ? "Either the finding stands, or another judge looks at the same change (look_again true). Look at the change before you say which." : "Say who does what next."} "answer" is false.`
          : judge ? `Look at the place in the change first. Then answer ${to.name}: either you still see it as you did, and why, or you see that the finding may be wrong.` : `Look up what you need first. Then answer ${to.name}.`,
      }),
    })
    if (closing || own.cut) return
    store.write(() => {
      if (reply(x.id, seat, by, say ?? { about: "", text: "", answer: false })) return
      if (store.exchange(x.id)?.takenBy === by) store.endExchange(x.id, "settled")
    })
  }
  const wishOf = (goal: Id): string => { const row = store.goal(goal); return row ? `${row.title}\n${row.body}` : goal }

  // ── Somebody at work ───────────────────────────────────────────────────────

  const sessionOf = (grant: Grant): { box: Box; seat: Id; goal: Id; task: Id | null } => {
    const box = boxes.get(grant.attempt), attempt = store.attempt(grant.attempt)
    if (!box || !attempt) throw new Denied("This session may not send messages.")
    return { box, seat: attempt.seat, goal: attempt.goal, task: attempt.task }
  }
  /** Who works on the same goal, without whoever asks and without those who judge. */
  function reachable(grant: Grant): Id[] {
    const attempt = store.attempt(grant.attempt)
    if (!attempt) return []
    const worked = store.tasks(attempt.goal).flatMap(task => store.attemptsOf(task.id)).filter(one => WRITERS.includes(one.role)).map(one => one.seat)
    return [...new Set(worked)].filter(seat => seat !== attempt.seat && names.inTeam(seat)).sort().concat(QUIN)
  }
  const list = (seats: Id[]): string => seats.map(seat => `${names.of(seat)} (${partOf(listener(seat).role)})`).join(", ")
  /** A person stopped a talk between these two about this, and nobody begins it again. */
  const stopped = (goal: Id, task: Id | null, between: Id[]): ExchangeRow | null => store.exchangesOn(goal, task).find(x => x.state === "stopped" && between.every(seat => x.between.includes(seat))) ?? null

  const same = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

  function say(grant: Grant, { to, about, text, answer: wants }: { to: string[]; about: string; text: string; answer: boolean }): ToolResult {
    const { box, seat, goal, task } = sessionOf(grant)
    if (!rules.between) throw new Denied("Colleagues here only write to each other when work is sent back. Put it in your handover.")
    const open = reachable(grant), found = to.map(name => ({ name, seat: names.seatOf(name, open) ?? (["quin", LEAD_SEAT, `agent:${LEAD_SEAT}`].includes(name.trim().toLowerCase()) ? QUIN : null) })), stranger = found.find(one => one.seat === null)
    if (stranger) throw new Denied(`${oneLine(stranger.name, 60)} cannot be reached from here. You can write to: ${list(open)}. Whoever judges hears nobody.`)
    const seats = [...new Set(found.map(one => one.seat!))], words = plain(text), between = [seat, ...seats], first = seats[0]!
    if (between.length > LIMITS.colleagues) return bad(`Not sent. At most ${LIMITS.colleagues} colleagues are in one talk, and you are one of them. Write to whoever has to act.`)
    if (plainAnswer(words) === "") return bad("Not sent. There is nothing in it.")
    const today = store.betweenToday(goal), no = (why: string): ToolResult => bad(`Not sent. ${why} Go on with your task${wants ? ", decide it as an experienced colleague would," : ""} and put it in your handover.`)
    if (today.some(one => one.from === grant.actor && same(one.body) === same(words))) return no("You said the same before.")
    if (stopped(goal, task, between)) return no("A person stopped this talk.")
    if (today.length >= LIMITS.forGoalADay) return no("There was enough talk about this goal today.")
    const going = store.openExchanges().find(x => x.goal === goal && x.version === null && isDeepStrictEqual(new Set(x.between), new Set(between))), asked = going?.next === seat
    if (!asked && box.unasked >= LIMITS.unasked) return no(`You wrote ${LIMITS.unasked} messages already that nobody asked for.`)
    if (!going) {
      if ([...box.began].filter(id => store.exchange(id)?.state === "talking").length >= LIMITS.openExchanges) return no(`You have ${LIMITS.openExchanges} talks open already.`)
      const day = store.exchangesOn(goal, task).filter(x => x.version === null && x.opened >= store.talkDay() && seats.some(other => x.between.includes(other) && x.between.includes(seat)))
      if (day.length >= LIMITS.samePairADay) return no("The two of you talked about this task often enough today.")
    }
    if (!wants) {
      const acts = (other: Id): boolean => other === QUIN || atWork(other) !== null || store.tasks(goal).some(one => one.status !== "done" && one.status !== "canceled" && store.attemptsOf(one.id).some(attempt => attempt.seat === other))
      if (!seats.some(acts)) return no("They have no open work here, so nobody would act on it.")
    }
    const patch = task ? changeOf(task)?.patch ?? null : null, fault = going ? null : lineFault(about, patch)
    if (fault && !box.corrected) { box.corrected = true; return bad(`Not sent yet. "about" is one line for the owner: ${FOR_PEOPLE}. ${fault} Send the same message again with another line.`) }
    const title = (task ? store.task(task)?.spec.title : null) ?? store.goal(goal)!.title, line = fault ? plainLine(title, "a question") : lineOf(about)
    const id = going?.id ?? newId("x")
    store.write(() => {
      if (!going) { store.openExchange({ id, goal, task, between, about: line, cause: box.cause, version: null }); box.began.add(id) }
      if (!asked) box.unasked++
      box.asked.delete(id)
      const x = store.exchange(id)!, over = x.count + 1 >= LIMITS.inExchange
      put(x, seat, words, wants ? (over ? QUIN : first) : null, wants ? "question" : "progress", going ? {} : { about: line })
      if (!wants) store.endExchange(id, "settled")
    })
    look()
    if (wants && store.exchange(id)!.state !== "talking") return no("There was enough talk about what a person wrote.")
    return good(wants ? `Sent. ${names.of(first)} answers, and it comes with one of your next results. Go on with your task until then.` : `Sent to ${seats.map(names.of).join(" and ")}. Go on with your task.`)
  }

  /** The maker sees a finding differently. The call comes back with what the judge says to it. */
  async function object(grant: Grant, { finding: named, text }: { finding: string; text: string }): Promise<ToolResult> {
    const { box, seat, goal, task } = sessionOf(grant), open = store.findings(goal).filter(one => one.task === task && one.state === "open"), finding = open.find(one => one.id === named.trim())
    if (!task || !finding) throw new Denied(open.length ? `There is no open finding ${oneLine(named, 60)}. Open are: ${open.map(one => one.id).join(", ")}.` : "Nothing is open here that you could object to.")
    const judge = store.attempt(finding.by)!.seat, words = plain(text), name = names.of(judge), version = versionOf(task), stands = "The finding stands. Do what it asks, or finish as blocked and say what you saw."
    if (version === null || plainAnswer(words) === "") return bad(`Not sent. ${stands}`)
    if (stopped(goal, task, [seat, judge])) return bad(`Not sent. A person stopped this talk. ${stands}`)
    const before = store.exchangesOn(goal, task).filter(x => x.version === version && x.between.includes(judge)).at(-1), said_ = before ? store.saidIn(before.id) : []
    if (before?.state === "talking" && before.next === judge) return bad(`${name} is answering you already.`)
    if (before && ["look-again", "by-quin"].includes(before.state)) return bad(before.state === "look-again" ? "Another look is agreed on already. Finish without changing anything for this finding." : `Quin settled it. ${stands}`)
    // Whoever was answered has been heard. Only when the judge asked something back does it go on.
    if (before && said_.some(one => one.from !== actorOf(judge)) && before.next !== seat) return bad(`${name} answered you already. ${stands}`)
    if (!models.usable(judge).some(pick => models.payable(pick, true))) return bad(`Nobody can answer now: what colleagues may use today is used up. ${stands}`)
    const id = before?.id ?? newId("x"), about = plainLine(store.task(task)!.spec.title, "sent back")
    const count = store.write(() => {
      if (!before) store.openExchange({ id, goal, task, between: [judge, seat], about, cause: null, version })
      const x = store.exchange(id)!
      put({ ...x, between: [judge, seat] }, seat, `${finding.where}\n${words}`, x.count + 1 >= LIMITS.inExchange ? QUIN : judge, "objection", { version, ...(before ? {} : { about }) })
      return store.exchange(id)!.count
    })
    const since = now()
    for (look(); ; await nap()) {
      const x = store.exchange(id)!
      // She may stop listening, and the engine may stop: what was said stands in the thread.
      if (closing || isOver(grant.attempt) || !boxes.has(grant.attempt)) break
      if (x.state !== "talking" || x.next === seat || x.next === null) break
      if (now() - since > LIMITS.turnMs + SESSION_MS) { store.endExchange(id, "settled"); break }
    }
    box.waited += now() - since
    const x = store.exchange(id)!, answers = store.saidIn(id).slice(count).filter(one => one.from !== grant.actor), told = answers.length ? answers.map(one => said(names.ofActor(one.from), one.body)).join("\n") : NOBODY
    if (x.state === "stopped") return good(`A person stopped this talk. ${stands}`)
    if (x.state === "look-again") return good(`${told}\n\nAnother judge looks at it. Change nothing for this finding. When it was the only one, change no file at all and finish as done: then the same change goes there just as it was, and that counts once.`)
    if (x.state === "talking" && x.next === seat) return good(`${told}\n\nYou can answer with object for the same finding.`)
    return good(`${told}\n\n${stands}`)
  }

  /** What goes along with a result, after the words of people. */
  function give(box: Box, room: number): string[] {
    const blocks: string[] = [], by = `attempt:${box.attempt}`
    for (const x of store.openExchanges()) {
      if (x.next !== box.seat || x.version !== null) continue
      const had = x.takenBy === by ? box.asked.get(x.id) : undefined
      if (had) { if (++had.calls >= LIMITS.answerWithinCalls) lookAt(x.id); continue }
      if (blocks.length >= room || x.takenBy !== null || box.asked.has(x.id) || running.has(x.id) || !store.claimExchange(x.id, box.seat, by)) continue
      const last = store.saidIn(x.id).at(-1)!
      box.asked.set(x.id, { calls: 0, since: now() })
      box.cause = x.cause ?? box.cause
      blocks.push(blockOf(box, last, x.id))
    }
    while (box.mail.length && blocks.length < room) {
      const { exchange, message } = box.mail.shift()!, x = store.exchange(exchange), last = store.saidIn(exchange).find(one => one.id === message)
      if (!x || x.state === "stopped" || !last?.body) continue
      box.cause = x.cause ?? box.cause
      blocks.push(blockOf(box, last, null))
    }
    return blocks
  }
  const blockOf = (box: Box, { from, body }: { from: Principal; body: string }, answer: Id | null): string => { const seat = from.slice("agent:".length); return colleagueBlock(box.mark, { name: names.of(seat), part: partOf(listener(seat).role) }, body, answer) }

  return {
    say, object, give, look, speak, versionOf, changeOf, stopped, listener, self, grantFor, wishOf, stamp,
    /** Her answer at work, to a talk that a block named. */
    answer(grant: Grant, id: Id, text: string): ToolResult {
      const { box, seat } = sessionOf(grant)
      if (!box.asked.has(id)) throw new Denied("Nobody asked you anything with that number. This is only for a message that came in a block with your mark.")
      const name = store.saidIn(id).at(-1)?.from
      return reply(id, seat, `attempt:${grant.attempt}`, { about: "", text, answer: false }) ? good(`${name ? names.ofActor(name) : "Your colleague"} reads it. Go on with your task.`) : bad("Somebody answered this in your name already. Go on with your task.")
    },
    /** Who can be written to, for the hint of the tool. */
    hint: (grant: Grant): string => `You can write to: ${list(reachable(grant))}. Whoever should answer stands first. Write in ${languageOf(crew)}.`,
    /** Whether there is anything that this one could object to. */
    judged: (grant: Grant): boolean => WRITERS.includes(grant.role) && grant.task !== null && store.findings(store.task(grant.task)?.goal ?? "").some(one => one.task === grant.task && one.state === "open" && JUDGES.includes(store.attempt(one.by)?.role ?? "")),
    /** Whether a short session of this file has this number. */
    has: (key: number): boolean => subjects.has(key),
    lookUp(grant: Grant, what: LookAt, words: string): ToolResult {
      const at = subjects.get(grant.attempt)!, enough = "You have seen enough. Look no further and write your last line now."
      if (++at.looks > LIMITS.looks) return bad(enough)
      const found = looks.look(at.seat === QUIN ? LEAD_SEAT : at.seat, { ...grant }, at, what, words)
      return good(at.looks === LIMITS.looks ? `${found}\n\n${enough}` : found)
    },
    /** A person stops a talk, and nobody begins it again until a person allows it. */
    stop(id: Id, by: Principal, later: Later): ActionResult {
      const x = store.exchange(id)
      if (!x) return refuse(`There is no talk ${oneLine(String(id), 60)}.`)
      if (x.state !== "stopped") store.endExchange(id, "stopped", by)
      const own = running.get(id)
      if (own) later.push(() => { own.cut = true; return shorts.stop(own.run, "A person stopped this talk.") })
      return done("It is stopped. Nobody begins again about it until you allow it.", id)
    },
    allow(id: Id, by: Principal): ActionResult {
      const x = store.exchange(id)
      if (!x) return refuse(`There is no talk ${oneLine(String(id), 60)}.`)
      if (x.state === "stopped" && x.by && whoIs(by) === "program" && !sameActor(x.by as Principal, by)) return onlyPerson(`${names.ofActor(x.by as Principal)} stopped this talk, so a person allows it again.`)
      if (x.state === "stopped") store.endExchange(id, "settled")
      return done("They may talk about it again.", id)
    },
    /** Takes a place among the short sessions for something that speaks, such as a letter. */
    async busy(id: Id, work: (own: Own) => Promise<void>): Promise<void> {
      const own: Own = { run: 0, cut: false, done: Promise.resolve() }
      for (const end = now() + PLACE_MS; people() + running.size >= LIMITS.shortAtOnce; await nap()) if (closing || now() >= end) return
      running.set(id, own)
      own.done = work(own).finally(() => { running.delete(id) })
      await own.done
    },
    begin(): void { for (const x of store.openExchanges()) store.freeExchange(x.id, null) },
    size: (): number => running.size,
    async stopAll(): Promise<void> { closing = true; await Promise.allSettled([...running.values()].map(async own => { await shorts.stop(own.run, "The engine is being stopped."); await own.done })) },
  }
}

/** The last line of a session, or what is wrong with it. Whatever leads up to it is thrown away. */
export function closingOf(text: string, judge: boolean): Closing | string {
  const clean = text.replace(/```\w*/g, "").trim()
  if (plainAnswer(clean) === "") return { about: "", text: "", answer: false }
  let value: unknown
  for (let at = clean.lastIndexOf("{"); at >= 0 && value === undefined; at = at === 0 ? -1 : clean.lastIndexOf("{", at - 1)) try { value = JSON.parse(clean.slice(at, clean.lastIndexOf("}") + 1)) } catch { /* the one before it */ }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "It is not there, or it is not JSON."
  // The line for people is looked at by itself, and what is too long is cut: neither is a reason to lose what was said.
  const { about = "", text: said, answer = false, look_again } = value as Record<string, unknown>, read = { about: String(about).slice(0, LIMITS.lineChars) || "-", text: typeof said === "string" ? unquoted(said).slice(0, LIMITS.betweenChars) || "-" : said, answer, ...(judge ? { look_again: look_again ?? false } : {}) }
  return closingFault(read, judge) ?? { ...(read as Closing), about: String(about) }
}
