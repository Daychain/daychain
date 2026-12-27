// What a person is told about, on which way, and what is quiet when.
//
// Somebody is called for little: something waits for them, a goal is done, something is stuck. Progress calls nobody. One thing is told once to one
// person, however often it is found. In the quiet hours nobody is called, and at their end one line sums up. What was told stays in a list, so that
// nothing depends on having heard it. A question itself never depends on a notice: it stands in the Inbox until somebody answers it.

import type { Handlers, Id, Output } from "../../../api/contract"
import type { Bus } from "../bus"
import { no } from "../no"
import { pageOf } from "../page"
import type { Log, News, Telling, Troubles } from "../parts"
import type { PeopleHere } from "../people"
import { byOf, needRole, signedIn } from "../people/operations"
import { type Asked, isHuman, mayAnswer, needs } from "../people/roles"
import type { Attention, Millis } from "../protocol"
import type { Row, Store } from "../store"
import { steady } from "../steady"
import { HOUR, isQuiet } from "./clock"

export type Notice = Output<"notices.list">["items"][number]
export type Way = "app" | "browser" | "mail" | "webhook"
export type Kind = News["kind"]
type Choice = { about: Kind[]; ways: Record<Way, boolean>; quiet: { from: string; to: string } | null }

const HOURS = 3_600_000
const KINDS: readonly Kind[] = ["question", "goal-done", "trouble", "limit", "message", "release", "answer"]
/** What somebody hears who never chose anything: what needs them, what is finished, what is stuck, and an answer to what they asked. */
const USUAL: Choice = { about: ["question", "goal-done", "trouble", "limit", "answer"], ways: { app: true, browser: true, mail: false, webhook: false }, quiet: null }
export const REMIND_MS = 4 * HOURS
/** Notices are kept so long. The record is something else, and stays. */
const KEPT_MS = 90 * 24 * HOURS
const TICK_MS = 30_000

export type Notices = Telling & {
  handlers: Handlers
  /** Open screens of this person hear each notice in the moment it is called out. Gives back what ends it. */
  listen(person: Id, way: "app" | "browser", hear: (notice: Notice) => void): () => void
  /** Puts an item out of one person's sight until a time, or until it is taken back. The others still see it. */
  putAside(person: Id, item: Id, until: Millis | null): void
  takeBack(person: Id, item: Id): void
  /** Null: not put aside. */
  asideOf(person: Id, item: Id): { until: Millis | null } | null
  /** Since when this person has not looked. Null: never here before. */
  lookedAt(person: Id, project: Id | null): Millis | null
  /** Somebody has seen everything up to now. For one project or for all of them. */
  look(person: Id, project: Id | null, at?: Millis): void
  /** Looks whether quiet hours have ended. Runs by itself twice a minute. */
  tick(): void
  close(): void
}

export function openNotices(o: {
  store: Store
  people: PeopleHere
  bus: Bus
  now?: () => Millis
  /** The time zone of the factory, read each time. */
  zone(): string
  troubles?: Troubles
  log?: Log
  /** Ways that lead out of the factory. Without one a person cannot switch that way on, and is told why. */
  carry?: Partial<Record<"mail" | "webhook", (person: Id, notice: Notice) => Promise<void>>>
}): Notices {
  const { store, people, bus, log } = o, { all, one, run } = store.sql, now = o.now ?? Date.now
  const listeners = new Set<{ person: Id; way: "app" | "browser"; hear: (notice: Notice) => void }>()

  /** Somebody who chose before there were answers has not switched them off. Whoever does it has this in the list. */
  const NO_ANSWERS = "no-answer"
  const aboutOf = (kept: string[]): Kind[] => KINDS.filter(kind => (kind === "answer" ? !kept.includes(NO_ANSWERS) : kept.includes(kind)))
  function choiceOf(person: Id): Choice {
    const row = one("SELECT * FROM notice_choice WHERE person=?", person)
    return row ? { about: aboutOf(JSON.parse(row.about)), ways: { ...USUAL.ways, ...JSON.parse(row.ways) }, quiet: row.quiet_from ? { from: row.quiet_from, to: row.quiet_to } : null } : USUAL
  }
  const toNotice = (row: Row): Notice => ({ id: `n_${row.id}`, project: row.project, about: { kind: row.kind, id: row.about }, says: row.says, at: row.at, read: row.read !== null })
  const muted = (person: Id, about: (Id | null)[]): boolean => about.some(id => id !== null && one("SELECT 1 FROM mute WHERE person=? AND about=? AND until>?", person, id, now()) !== null)

  /** Says it on every way that this person has switched on. */
  function call(person: Id, notice: Notice, ways: Choice["ways"]): void {
    for (const one of [...listeners]) if (one.person === person && ways[one.way]) one.hear(notice)
    for (const way of ["mail", "webhook"] as const) if (ways[way]) o.carry?.[way]?.(person, notice).catch(() => log?.add("warning", "notices", `A notice could not be sent by ${way}.`))
  }

  function put(person: Id, news: News, choice: Choice): void {
    // Whoever asks in the quiet hours is awake and waits for it.
    const quiet = isQuiet(choice.quiet, o.zone(), now()) && !(news.wrote !== undefined && isQuiet(choice.quiet, o.zone(), news.wrote))
    const row = one("INSERT INTO notice(person, project, kind, about, says, news, at, called) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING *",
      person, news.project, news.about.kind, news.about.id, news.says, news.news, now(), quiet ? null : now())
    if (row && !quiet) call(person, toNotice(row), choice.ways)
  }

  /** Trouble, limits and releases are for whoever can do something about them. That a goal is done is good news for everybody. */
  const concerned = (news: News): Id[] => news.to ?? (news.kind === "goal-done" || news.kind === "message" ? people.all().map(({ id }) => id) : people.owners().map(({ id }) => id))
  function tell(news: News): void {
    for (const person of new Set(concerned(news))) {
      if (!people.get(person)) continue
      const choice = choiceOf(person)
      if (choice.about.includes(news.kind) && !muted(person, [news.about.id, news.project, ...(news.under ?? [])])) put(person, news, choice)
    }
  }

  const short = (text: string, most = 120) => { const line = text.replace(/\s+/g, " ").trim(); return line.length > most ? `${line.slice(0, most - 1)}…` : line }
  const projectName = (id: Id) => store.workstream(id)?.name ?? id
  function hearItem(item: Attention): void {
    if (item.resolved !== null) return void run("UPDATE notice SET read=? WHERE news IN (?, ?) AND read IS NULL", now(), `question:${item.id}`, `answered:${item.id}`)
    if (!isHuman(item.class)) return
    tell({
      kind: item.kind === "limit" ? "limit" : "question", project: item.workstream, about: { kind: "question", id: item.id }, under: item.task ? [item.task] : [],
      says: `"${short(item.title)}" waits for your decision in "${short(projectName(item.workstream), 60)}".`, news: `question:${item.id}`, to: people.turnOf(item.workstream, item.id, item).people,
    })
  }
  const stopBus = bus.subscribe(({ event }) => {
    if (event.type === "attention") for (const item of event.items) hearItem(item)
  })
  const stopTroubles = o.troubles?.follow(({ is, trouble }) => {
    // What the factory puts right itself wakes nobody.
    if (is === "began" && trouble.fixes === "person") tell({ kind: "trouble", project: trouble.project, about: { kind: "trouble", id: trouble.id }, says: trouble.what, news: `trouble:${trouble.id}:${trouble.since}` })
  })

  const PLAIN: Record<string, [string, string]> = { message: ["answer", "answers"], question: ["question waits for you", "questions wait for you"], goal: ["goal is done", "goals are done"], trouble: ["thing is wrong", "things are wrong"], release: ["release", "releases"] }
  function tick(): void {
    for (const { person } of all<{ person: Id }>("SELECT DISTINCT person FROM notice WHERE called IS NULL")) {
      const choice = choiceOf(person)
      if (isQuiet(choice.quiet, o.zone(), now())) continue
      // What was answered or seen in the meantime needs no word any more.
      const held = all("SELECT * FROM notice WHERE person=? AND called IS NULL AND read IS NULL ORDER BY id", person)
      run("UPDATE notice SET called=? WHERE person=? AND called IS NULL", now(), person)
      if (!people.get(person) || !held.length) continue
      if (held.length === 1) { call(person, toNotice(held[0]!), choice.ways); continue }
      const kinds = new Map<string, number>()
      for (const { kind } of held) kinds.set(kind in PLAIN ? kind : "", (kinds.get(kind in PLAIN ? kind : "") ?? 0) + 1)
      const parts = [...kinds].map(([kind, n]) => `${n} ${kind ? PLAIN[kind]![n === 1 ? 0 : 1] : n === 1 ? "other thing" : "other things"}`)
      const row = one("INSERT INTO notice(person, project, kind, about, says, news, at, called) VALUES(?,NULL,'summary','summary',?,?,?,?) RETURNING *", person, `While it was quiet: ${parts.join(", ")}.`, `quiet:${now()}`, now(), now())!
      call(person, toNotice(row), choice.ways)
    }
    run("DELETE FROM notice WHERE at<?", now() - KEPT_MS)
    run("DELETE FROM mute WHERE until<=?", now())
    run("DELETE FROM aside WHERE until<=?", now())
  }
  const quietly = steady({ says: "Notices that waited could not be sent", tell: (level, line) => o.log?.add(level, "people", line) })
  const timer = setInterval(() => void quietly(tick), TICK_MS)
  timer.unref?.()

  function look(person: Id, project: Id | null, at = now()): void {
    // Looking at everything is looking at each project as well. Nobody looks back in time.
    if (project === null) run("UPDATE looked SET at=max(at, ?) WHERE person=?", at, person)
    run("INSERT INTO looked VALUES(?,?,?) ON CONFLICT DO UPDATE SET at=max(at, excluded.at)", person, project ?? "", at)
  }
  people.presence.onGone(person => people.get(person) && look(person, null))

  const me = (at: Parameters<typeof signedIn>[0]): Id => signedIn(at).person.id
  const OK = { ok: true }

  /** A question as its project tells it, for the two operations that are about whose turn it is. */
  type Asks = Output<"questions.get">
  const askOf = (question: Asks): Asked => ({ class: question.class, body: question.body, needs: question.needs })
  const openOnly = (question: Asks): Asks => (question.answered ? no("settled", "This question is answered already.", { now: question }) : question)

  /** What of this question stands in the Inbox now. One question has two names, see Book.giveTurn. */
  const itemsOf = (project: Id, question: Id): Attention[] => store.attention(project, true).filter(({ id, class: kind }) => isHuman(kind) && (id === question || id.startsWith(`${project}:q:${question}:`)))

  const here: Notices = {
    tell, tick, look,
    listen(person, way, hear) {
      const mine = { person, way, hear }
      listeners.add(mine)
      return () => void listeners.delete(mine)
    },
    putAside: (person, item, until) => {
      if (until !== null && until <= now()) no("wrong", "That time is over already.", { at: "until" })
      run("INSERT INTO aside VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET until=excluded.until, at=excluded.at", person, item, until, now())
    },
    takeBack: (person, item) => void run("DELETE FROM aside WHERE person=? AND item=?", person, item),
    asideOf: (person, item) => one<{ until: Millis | null }>("SELECT until FROM aside WHERE person=? AND item=? AND (until IS NULL OR until>?)", person, item, now()),
    lookedAt: (person, project) => one<{ at: Millis | null }>("SELECT max(at) at FROM looked WHERE person=? AND project IN ('', ?)", person, project ?? "")?.at ?? null,
    close() {
      clearInterval(timer)
      stopBus()
      stopTroubles?.()
      listeners.clear()
    },
    handlers: {
      "notices.list": { run: async (input, at) => pageOf(all(`SELECT * FROM notice WHERE person=? ${input.unread ? "AND read IS NULL" : ""} ORDER BY id DESC LIMIT 10000`, me(at)).map(toNotice), input) },
      "notices.read": {
        async run({ notices }, at) {
          const person = me(at)
          if (!notices) run("UPDATE notice SET read=? WHERE person=? AND read IS NULL", now(), person)
          else for (const id of notices) run("UPDATE notice SET read=? WHERE person=? AND id=? AND read IS NULL", now(), person, Number(/^n_(\d{1,15})$/.exec(id)?.[1] ?? no("not-found", "There is no notice with that id.", { at: "notices" })))
          return OK
        },
      },
      "notices.settings": {
        async run(_, at) {
          const { about, ways, quiet } = choiceOf(me(at))
          return { ways: (["app", "browser", "mail", "webhook"] as const).map(way => ({ way, on: ways[way], to: null })), about, quiet }
        },
      },
      "notices.change": {
        async run(input, at) {
          const person = me(at), was = choiceOf(person), ways = { ...was.ways }
          if ((input.way === undefined) !== (input.on === undefined)) no("wrong", "Say both: which way, and whether it is used.", { at: input.way === undefined ? "way" : "on" })
          if (input.way !== undefined) {
            if (input.on && (input.way === "mail" || input.way === "webhook") && !o.carry?.[input.way]) no("not-now", input.way === "mail" ? "This factory cannot send mail yet. The app and the browser work." : "This factory cannot call another program for one person yet. A webhook for the whole factory can: webhooks.create.")
            ways[input.way] = input.on!
          }
          for (const field of ["quietFrom", "quietTo"] as const) if (input[field] !== undefined && !HOUR.test(input[field])) no("wrong", "Write the time as hh:mm, for example 22:00.", { at: field })
          const from = input.quietFrom ?? was.quiet?.from, to = input.quietTo ?? was.quiet?.to
          if ((from === undefined) !== (to === undefined)) no("wrong", "Say both: from when, and until when it is quiet.", { at: from === undefined ? "quietFrom" : "quietTo" })
          // The same time twice means that it is never quiet.
          const quiet = from !== undefined && from !== to ? { from, to: to! } : null
          const about = KINDS.filter(kind => (input.about ?? was.about).includes(kind))
          run("INSERT INTO notice_choice VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET about=excluded.about, ways=excluded.ways, quiet_from=excluded.quiet_from, quiet_to=excluded.quiet_to", person, JSON.stringify(about.includes("answer") ? about : [...about, NO_ANSWERS]), JSON.stringify(ways), quiet?.from ?? null, quiet?.to ?? null)
          return OK
        },
      },
      "notices.mute": {
        async run({ about, hours }, at) {
          run("INSERT INTO mute VALUES(?,?,?) ON CONFLICT DO UPDATE SET until=excluded.until", me(at), about, now() + hours * HOURS)
          return OK
        },
      },

      "me.looked": { run: async (input, at) => ({ at: here.lookedAt(me(at), input.project ?? null) }) },
      "me.look": { run: async (input, at) => { look(me(at), input.project ?? null); return { at: here.lookedAt(me(at), input.project ?? null) } } },
      "questions.put_aside": {
        async run(input, at) {
          const items = itemsOf(input.project, input.question)
          if (!items.length) no("not-now", "Nothing waits here any more.")
          for (const { id } of items) here.putAside(me(at), id, input.until ?? null)
          return OK
        },
      },
      "questions.take_back": { run: async (input, at) => { for (const { id } of itemsOf(input.project, input.question)) here.takeBack(me(at), id); return OK } },

      "questions.assign": {
        async run(input, at) {
          const by = byOf(at), port = at.port ?? no("not-found", "There is no project with that id.", { at: "project" })
          needRole(at, "member")
          const question = openOnly(await port.read("questions.get", { project: input.project, question: input.question }, at.signal)), ask = askOf(question)
          const to = people.book.get(input.person) ?? no("not-found", "There is no person with that id here.", { at: "person" }), role = people.book.role(to.id, input.project)!
          if (role === "viewer") no("not-now", `${to.name} only looks, so a question cannot wait for ${to.name}.`)
          // Handing a question on is for every member. Giving somebody a right that they do not have is for an owner.
          if (signedIn(at).person.role !== "owner" && !mayAnswer({ id: to.id, role }, ask, { ...people.book.named(input.project, input.question, question.class), item: null, right: false }))
            no("role", `${to.name} may not decide this. An owner can give ${to.name} this question, or somebody with the ${needs(ask)} role can answer it.`)
          people.book.giveTurn(input.project, input.question, to.id, by.person)
          tell({ kind: "question", project: input.project, about: { kind: "question", id: input.question }, says: `${signedIn(at).person.name} gave you a question: "${short(question.title)}".`, news: `given:${input.project}:${input.question}:${now()}`, to: [to.id] })
          return { ...question, waitsOn: people.turnOf(input.project, input.question, ask).says }
        },
      },
      "questions.remind": {
        async run(input, at) {
          needRole(at, "member")
          const port = at.port ?? no("not-found", "There is no project with that id.", { at: "project" })
          const question = openOnly(await port.read("questions.get", { project: input.project, question: input.question }, at.signal))
          const last = people.book.turn(input.project, input.question)?.reminded ?? null, wait = last === null ? 0 : last + REMIND_MS - now()
          if (wait > 0) no("slow-down", "Somebody was reminded in the last four hours. More often does not help.", { retry: Math.ceil(wait / 1000) })
          people.book.reminded(input.project, input.question)
          const news: News = { kind: "question", project: input.project, about: { kind: "question", id: input.question }, says: `${signedIn(at).person.name} reminds you: "${short(question.title)}" still waits for your decision.`, news: `remind:${input.project}:${input.question}:${now()}` }
          // Somebody asks for it by name, so it is told whatever this person hears about otherwise. The quiet hours still count.
          for (const person of people.turnOf(input.project, input.question, askOf(question)).people) if (people.get(person)) put(person, news, choiceOf(person))
          return OK
        },
      },
    },
  }
  return here
}
