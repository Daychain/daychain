// The life of an improvement as others change it: a report comes in, the foreman or a person looks at it, puts it first, puts it aside, brings it back.
// What goes on by itself is in progress.ts, and starting in start.ts.

import { no } from "../no"
import type { Id, Millis } from "../protocol"
import { DAY, LATER_MS, NEW_A_DAY, NEW_A_DAY_LENT, NEW_A_DAY_UNSIGNED, OPEN_LENT, OPEN_MOST, OPEN_OUTSIDE, OPEN_UNSIGNED, PUT_AWAY_MS, REST_MS, TITLE, WATCH_MS } from "./numbers"
import { before, orderOf, type Placed, plainer } from "./order"
import { alike, type Clean, clean, factKey } from "./reports"
import type { Same } from "./same"
import { itselfRules } from "./start"
import { type ImprovementRow, type LoopStore, OPEN, type ReportRow, SERVICE, type Sum, whoOf } from "./store"
import { sha256 } from "../../../engine/src/text"
import type { Fact, Improvement, Issue, Proof, Report, Said, Severity, Source, State, Taken, Try, Who, Whole } from "./types"
import { BAD, count, day, idOf, oneLine, quote, typed, upper } from "./words"

/** The order of the groups in the list. */
const GROUPS: readonly State[] = ["working", "ready", "new", "watching", "better", "quiet", "declined", "joined"]
const FROM: Record<Source, string> = { person: "people here", tester: "the tester", engine: "the engine", check: "checks", live: "the live product", github: "GitHub", inlet: "an address for other services" }

/** A report that a program made for somebody. */
const lent = (who: Who): string | null => (who.kind === "person" ? (who.through ?? null) : null)
/** In the table of what was only counted, each program stands for itself. */
const LENT = "program:"
/** And so does each address, with its number first: somebody has to be able to do something about it. */
const ADDRESS = "address:"
const addressOf = ({ source, by }: Pick<Clean, "source" | "by">): string | null => (source === "inlet" && by.id.startsWith("inlet:") ? by.id.slice("inlet:".length) : null)

export type Edit = { title?: string; sentence?: string; kind?: Improvement["kind"]; severity?: Severity }

/** Why nothing of it goes outside while nobody has read what a program wrote. */
export const unread = (program: string, number: number): string => `${oneLine(program, 60)} wrote some of its words for a person here, and nobody has looked at them since. When they are right, say so: daychain improvements:edit ${idOf(number)} --understood`

export function openImprovements(store: LoopStore, same: Same, now: () => Millis) {
  const { all, one, run, row, rootOf, set, event, sum, sums } = store

  /** What a person or the foreman said by hand goes before what the reports say. */
  const byHand = (r: ImprovementRow, s: Sum): Sum => ({ ...s, kind: r.kind ?? s.kind, severity: r.severity ?? s.severity, judged: r.severity !== null || s.judged })

  // ── Reading ──
  function proofOf(number: number): Proof | null {
    const p = store.proof(number)
    if (!p) return null
    const numbers = p.numbers === null ? null : (JSON.parse(p.numbers) as NonNullable<Proof["numbers"]>), points = JSON.parse(p.points) as Proof["points"]
    const how = p.how === "goal" ? "Proven in the factory." : p.how === "said" ? "A person says that it is repaired. The factory has not proven it." : "The team was told to do it differently."
    const measured = numbers?.after && p.verdict && p.verdict !== "too early" ? "Measured before and after." : "Not measured in use."
    return { how: p.how, at: p.at, revision: p.revision, onMain: p.on_main === 1, usedBy: p.used_by, points, watchUntil: p.watch_until, verdict: p.verdict, numbers, says: `${how} ${measured}` }
  }
  function show(r: ImprovementRow, s: Sum, placed?: Placed["order"]): Improvement {
    const goals = store.goals(r.number), last = goals.findLast(goal => goal.goal !== null), whole = byHand(r, s), { kind, severity } = whole
    return {
      number: r.number, project: r.project, title: r.title, sentence: r.sentence, kind, about: r.about, severity, state: r.state, reason: r.reason, times: s.inside + s.outside, timesOutside: s.outside, first: s.first || r.made, last: s.last || r.made,
      cameBack: s.cameBack, order: placed ?? orderOf(whole, now()), itself: itselfRules(r, whole), into: r.into_number, parts: store.members(r.number).filter(part => part !== r.number), goal: last?.goal ?? null,
      proof: ["watching", "better"].includes(r.state) || (r.state === "ready" && s.cameBack > 0) ? proofOf(r.number) : null,
      stays: s.stays ?? (s.hole ? "It is about a hole in security. Nothing of it goes to a place that strangers can read." : r.words_by === null ? null : unread(r.words_by, r.number)), issue: store.issueOf(r), made: r.made, changed: r.changed, version: r.version,
    }
  }
  /** Everything of a project in these states, each group in its order. */
  function placed(project: Id, states: readonly State[]): (Placed & { row: ImprovementRow })[] {
    const marks = states.map(() => "?").join(",")
    const rows = all<ImprovementRow>(`SELECT * FROM improvement WHERE project=? AND state IN (${marks})`, project, ...states), said = sums(`project=? AND state IN (${marks})`, project, ...states), at = now()
    const found = rows.map(r => { const s = byHand(r, said.get(r.number)!); return { number: r.number, row: r, sum: s, order: orderOf(s, at) } })
    return GROUPS.filter(state => states.includes(state)).flatMap(state => plainer(found.filter(({ row }) => row.state === state).sort(before), at).map((one, at) => ({ ...one, order: { ...one.order, place: at + 1 } })))
  }
  const here = (number: number): ImprovementRow => (Number.isSafeInteger(number) ? row(number) : null) ?? no("not-found", `There is no improvement with the number ${number}.`, { at: "number" })
  /** With its place, which needs the others beside it. */
  function get(number: number): Improvement {
    const r = here(number)
    if (r.state === "joined") return show(r, sum(number))
    const found = placed(r.project, [r.state]).find(one => one.number === number)!
    return show(r, found.sum, found.order)
  }
  function whole(number: number): Whole | null {
    if (!Number.isSafeInteger(number) || !row(number)) return null
    return {
      ...get(number),
      reports: all<ReportRow>(`SELECT * FROM report WHERE improvement IN (${store.members(number).join(",")}) ORDER BY first, id`).map(saidOf),
      goals: store.goals(number).map(({ goal, itself, by_name, at, ended, state, says }): Try => ({ goal, itself: itself === 1, by: by_name, at, ended, state, says })), events: store.events(number),
    }
  }
  const saidOf = (r: ReportRow): Said => ({ id: r.id, home: r.improvement, source: r.source, kind: r.kind, severity: r.severity, title: r.title, text: r.text, by: whoOf(r), version: r.version, first: r.first, last: r.last, times: r.times })
  /** The newest first. `by`: only what this person reported, or with `through` only what this program reported for them. */
  function reports({ project, by, before, limit = 100 }: { project: Id; by?: { id: Id; through?: string }; before?: number; limit?: number }): { items: (Said & { number: number })[]; next: number | null } {
    const most = Math.max(1, Math.min(500, limit)), rows = all<ReportRow>(`SELECT * FROM report WHERE project=? AND id<?${by ? ` AND who='person' AND who_id=?${by.through === undefined ? "" : " AND through=?"}` : ""} ORDER BY id DESC LIMIT ?`,
      project, before ?? Number.MAX_SAFE_INTEGER, ...(by ? [by.id, ...(by.through === undefined ? [] : [by.through])] : []), most + 1)
    const items = rows.slice(0, most).map(r => ({ ...saidOf(r), number: rootOf(r.improvement).number }))
    return { items, next: rows.length > most ? items.at(-1)!.id : null }
  }
  /** What a person should know of the whole list, and what they can do about it. */
  function notes(project: Id): string[] {
    const today = Math.floor(now() / DAY), of = (sql: string, ...args: (string | number)[]): number => one<{ n: number }>(sql, ...args)!.n
    const unread = of("SELECT count(*) n FROM improvement WHERE project=? AND state='new'", project), away = of("SELECT count(*) n FROM improvement WHERE project=? AND state='quiet' AND since>?", project, now() - PUT_AWAY_MS)
    return [
      // Nobody asks about them and none of them begins. So whoever can change that has to hear it.
      ...(unread ? [`${upper(count(unread, "improvement"))} ${unread === 1 ? "waits" : "wait"} until somebody marks ${unread === 1 ? "it" : "them"} as understood. See ${unread === 1 ? "it" : "them"} with: daychain improvements --state new. Mark one with: daychain improvements:edit im_12 --understood`] : []),
      ...(away ? [`${upper(count(away, "old improvement"))} ${away === 1 ? "was" : "were"} put away in the last week, because nobody reported ${away === 1 ? "it" : "them"} again. See ${away === 1 ? "it" : "them"} with: daychain improvements --state quiet`] : []),
      ...all<{ source: string; times: number }>("SELECT source, sum(times) times FROM report_over WHERE project=? AND day>=? GROUP BY source ORDER BY source", project, today - 1)
        .map(({ source, times }) => {
          const [, id, name] = /^address:(\S+) (.*)$/.exec(source) ?? []
          return `${upper(count(times, "more report"))} came from ${id ? `the address ${quote(name!, 60)}` : source.startsWith(LENT) ? quote(source.slice(LENT.length), 60) : FROM[source as Source]} than there is room for. ${times === 1 ? "It was" : "They were"} counted and not kept.${id ? ` When they are invented, somebody else has its key. Give it a new one with: daychain inlets:renew ${id}. Or close it with: daychain inlets:remove ${id}` : ""}`
        }),
    ]
  }

  // ── A report comes in ──
  const taken = (source: Source, delivery: string): boolean => run("INSERT OR IGNORE INTO delivery VALUES(?,?,?)", source, sha256(delivery), now()) === 1
  const countUp = (report: number, day: Millis, by = 1): void => void run("INSERT INTO report_day VALUES(?,?,?) ON CONFLICT DO UPDATE SET times=times+excluded.times", report, Math.floor(day / DAY), by)

  /** Why there is no room for something that nobody has reported before, or null. */
  function full(r: Clean, fresh: boolean): string | null {
    // Each address for itself: whoever has the key of one could otherwise silence all the others for a day.
    const program = lent(r.by), address = addressOf(r), most = program !== null ? NEW_A_DAY_LENT : r.unsigned ? NEW_A_DAY_UNSIGNED : NEW_A_DAY
    const { n } = one<{ n: number }>(`SELECT count(*) n FROM report WHERE project=? AND source=? AND made>? AND through IS ?${address === null ? "" : " AND who_id=?"}`, r.project, r.source, now() - DAY, program, ...(address === null ? [] : [r.by.id]))!
    if (n >= most) return `More than ${most} new reports came from ${program !== null ? quote(program, 60) : address !== null ? `the address ${quote(r.by.name, 60)}` : FROM[r.source]} in a day. Further ones are only counted until it is calmer.`
    if (!fresh) return null
    const states = `project=? AND state IN (${OPEN.map(() => "?").join(",")})`, open = one<{ all_: number; outside: number }>(`SELECT count(*) all_, coalesce(sum(outside), 0) outside FROM improvement WHERE ${states}`, r.project, ...OPEN)!
    if (program !== null && one<{ n: number }>(`SELECT count(*) n FROM improvement i WHERE ${states} AND outside=0 AND NOT EXISTS (SELECT 1 FROM report r WHERE r.improvement=i.number AND r.through IS NULL)`, r.project, ...OPEN)!.n >= OPEN_LENT) return `${OPEN_LENT} improvements that only programs reported are open. Put some aside, then new ones are taken again.`
    if (r.by.kind === "outside" && open.outside >= OPEN_OUTSIDE) return `${OPEN_OUTSIDE} improvements that came from outside are open. Put some aside, then new ones are taken again.`
    if (r.unsigned && open.outside >= OPEN_UNSIGNED) return `${OPEN_UNSIGNED} improvements that came from outside are open. The rest of the room is for services that sign what they send. Put some aside, then new ones are taken again.`
    return open.all_ >= OPEN_MOST ? `${OPEN_MOST} improvements are open, and that is the most. Put some aside first.` : null
  }

  function put(report: Report): Taken {
    const r = clean(report, now())
    return store.write((): Taken => {
      if (report.delivery !== undefined && !taken(r.source, report.delivery)) return { taken: false, is: "again", number: null, why: "This message was taken before." }
      const old = one<ReportRow>("SELECT * FROM report WHERE project=? AND source=? AND key=?", r.project, r.source, r.key)
      if (old) return again(old, r, report.rewritten)
      const found = same.home(r), why = full(r, found === null)
      if (why) {
        // The thing itself is known, so it counts where it is known. Else only that something came.
        const known = found && one<ReportRow>(`SELECT r.* FROM report r JOIN report_fact f ON f.report=r.id WHERE r.improvement=? AND f.fact IN (${r.facts.map(() => "?").join(",")}) ORDER BY r.id LIMIT 1`, found.home, ...r.facts.map(({ fact }) => fact))
        if (known && known.who !== "outside" === (r.by.kind !== "outside") && known.through === lent(r.by)) return again(known, { ...r, kind: known.kind, title: known.title, text: known.text, facts: [], severity: Math.max(known.severity, r.severity) as Severity, judged: known.judged === 1 || r.judged })
        const program = lent(r.by), address = addressOf(r)
        run("INSERT INTO report_over VALUES(?,?,?,1) ON CONFLICT DO UPDATE SET times=times+1", r.project, program !== null ? `${LENT}${oneLine(program, 100)}` : address !== null ? `${ADDRESS}${address} ${oneLine(r.by.name, 100)}` : r.source, Math.floor(now() / DAY))
        return { taken: false, is: "full", number: null, why }
      }
      const home = found?.home ?? make(r), id = keep(r, home)
      if (found) {
        event(rootOf(home), "report", r.by, `${r.by.kind === "outside" ? "Somebody outside" : by(r.by)} reported it as well: ${quote(r.title)}.`)
        adopt(home, r)
      }
      wait(home, r, found === null)
      same.connect(r, home)
      arrive(home, r, id)
      return { taken: true, is: found ? "known" : "new", number: rootOf(home).number, report: id }
    })
  }
  const by = (who: Who): string => (who.kind === "factory" ? upper(who.name) : who.kind === "person" && who.through ? `${oneLine(who.through, 60)} for ${who.name}` : who.name)

  /** What nobody but a person begins, although the factory saw it itself: the work was stopped, or somebody put the same aside before. */
  function wait(home: number, r: Clean, fresh: boolean): void {
    const root = rootOf(home)
    if (r.by.kind !== "factory" || root.held !== null || !["new", "ready", "quiet"].includes(root.state)) return
    const before = r.held === null && fresh ? aside(r) : null, held = r.held ?? (before && `Number ${before.number}, ${quote(before.title, 120)}, says the same and was put aside. Only a person begins this one.`)
    // Whoever said no to it is not asked about it the next minute.
    if (held) set(root.number, { held, not_before: now() + LATER_MS })
  }
  /** One that somebody put aside and that says the same in other surroundings: the tester has no name for a thing that holds beyond one goal. */
  function aside(r: Clean): ImprovementRow | null {
    const title = alike(r.title), first = alike(r.text.split("\n")[0]!)
    for (const old of all<ImprovementRow & { said: string | null; text: string | null }>("SELECT i.*, r.title said, r.text text FROM improvement i LEFT JOIN report r ON r.improvement=i.number WHERE i.project=? AND i.state='declined' ORDER BY i.number DESC", r.project))
      if ([old.title, old.said ?? ""].some(one => alike(one) === title) || (first !== "" && first !== title && old.text !== null && alike(old.text.split("\n")[0]!) === first)) return old
    return null
  }

  function make(r: Clean): number {
    const outside = r.by.kind === "outside", number = one<{ number: number }>("INSERT INTO improvement(project, title, title_by, about, measure, state, reason, since, outside, made, changed, words_by) VALUES(?,?,'report',?,?,?,?,?,?,?,?,?) RETURNING number",
      r.project, r.title, r.about, r.measure, "new", "Nobody has looked at it yet.", now(), outside ? 1 : 0, now(), now(), lent(r.by))!.number
    event({ number, project: r.project }, "made", r.by, `${outside ? "Somebody outside" : by(r.by)} reported it.`)
    return number
  }
  function keep(r: Clean, home: number): number {
    const { id } = one<{ id: number }>("INSERT INTO report(project, source, key, improvement, kind, severity, title, text, who, who_id, who_name, through, version, paths, hole, personal, touches, first, last, times, made, judged) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?) RETURNING id",
      r.project, r.source, r.key, home, r.kind, r.severity, r.title, r.text, r.by.kind, r.by.id, oneLine(r.by.name, 100), r.by.kind === "person" ? (r.by.through ?? null) : null, r.version, JSON.stringify(r.paths), r.hole ? 1 : 0, r.personal, r.touches, r.at, r.at, now(), r.judged ? 1 : 0)!
    facts(id, r)
    countUp(id, r.at)
    return id
  }
  const facts = (id: number, r: Clean): void => { for (const { fact, says } of r.facts) run("INSERT OR IGNORE INTO report_fact VALUES(?,?,?)", id, fact, says) }

  /** The first words of somebody here say it better than those of a stranger. */
  function adopt(home: number, r: Clean): void {
    const own = row(home)!
    if (r.by.kind === "outside" || !own.outside) return
    set(home, { outside: 0, ...(own.title_by === "report" ? { title: r.title, words_by: lent(r.by) } : {}), ...(own.measure === null && r.measure ? { measure: r.measure } : {}) })
  }

  function again(old: ReportRow, r: Clean, rewritten = false): Taken {
    const root = rootOf(old.improvement), own = row(old.improvement)!
    // The newest words count. That it is about a hole, a rule or something a person decides stays: other words the next time do not undo that.
    run("UPDATE report SET times=times+?, last=max(last, ?), first=min(first, ?), severity=?, judged=?, kind=?, title=?, text=?, version=coalesce(?, version), paths=?, hole=max(hole, ?), personal=coalesce(?, personal), touches=coalesce(?, touches) WHERE id=?",
      rewritten ? 0 : 1, rewritten ? 0 : r.at, r.at, r.severity, r.judged ? 1 : 0, r.kind, r.title, r.text, r.version, JSON.stringify(r.paths), r.hole ? 1 : 0, r.personal, r.touches, old.id)
    if (!rewritten) countUp(old.id, r.at)
    facts(old.id, r)
    if (r.title !== old.title && own.title_by === "report" && own.title === old.title) set(own.number, { title: r.title })
    store.nudge(root)
    if (r.facts.length) same.connect(r, old.improvement)
    if (!rewritten) arrive(old.improvement, r, old.id)
    return { taken: true, is: "known", number: rootOf(old.improvement).number, report: old.id }
  }

  /** What a report changes about the state. From outside: nothing that somebody decided or that was proven. */
  function arrive(home: number, r: Clean, report: number): void {
    const root = rootOf(home), outside = r.by.kind === "outside", direct = !outside && lent(r.by) === null && r.by.kind !== "foreman"
    // A check, a crash, a point of a goal says what is wrong and where, and whoever is here has looked at what they write. So nobody has to find it out first.
    const clear = direct && (r.facts.length > 0 || r.by.kind === "person")
    switch (root.state) {
      case "new":
        if (clear) { const says = r.by.kind === "person" ? `${r.by.name} reported it` : "It says what is wrong and where"; set(root.number, { state: "ready", reason: `${says}, so it stands in the order.` }); event(root, "looked", SERVICE, `${says}, so it stands in the order.`) }
        return
      case "quiet":
        set(root.number, { state: clear ? "ready" : "new", reason: "It was not seen for a long time, and now again." })
        event(root, "opened", SERVICE, "It was seen again, so it is open again.")
        return
      case "declined": {
        // Somebody said no, and that stays until a person takes it back. When it got worse they hear it, once for each step.
        const { severity } = byHand(root, sum(root.number))
        if (!direct || severity <= root.was_bad) return
        set(root.number, { was_bad: severity })
        event(root, "noted", SERVICE, `It got worse after it was put aside: ${BAD[severity]}. It stays put aside until a person brings it back.`)
        return store.news(root, `worse:${root.number}:${root.since}:${severity}`, "worse", `${quote(root.title, 100)} was put aside, and since then it got worse: ${BAD[severity]}. It stays put aside until you bring it back: daychain improvements:open ${idOf(root.number)}`)
      }
      case "watching": case "better": {
        const proof = store.proof(root.number)
        if (!proof || r.at <= proof.at) return
        if (outside) {
          const says = "Somebody outside says that it is there again. That decides nothing: whoever sees it here can say that it came back."
          if (!one("SELECT 1 FROM improvement_event WHERE improvement=? AND what='noted' AND at>? LIMIT 1", root.number, proof.at)) event(root, "noted", r.by, says)
        } else run("INSERT INTO sighting VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET at=max(at, excluded.at)", root.number, report, r.version ?? "", r.at)
      }
    }
  }

  // ── People and the foreman change it ──
  const inside = (who: Who, what: string): void => { if (who.kind !== "person" && who.kind !== "foreman") no("person-only", `Only a person here or the foreman ${what}.`) }
  const person = (who: Who, what: string): void => { if (who.kind !== "person") no("person-only", `Only a person here ${what}.`) }
  /** The one on top, because a part has no life of its own. */
  function top(number: number, seen?: number): ImprovementRow {
    const r = here(number)
    if (r.into_number !== null) no("not-now", `Number ${number} is part of number ${rootOf(number).number}. Use that one, or take it apart first.`, { now: get(rootOf(number).number) })
    if (seen !== undefined && seen !== r.version) no("changed", "It changed while you read it. Look at it again.", { now: get(number) })
    return r
  }
  /** One decision: checked and done in one step, and given back as it is then. */
  const decide = (number: number, work: (r: ImprovementRow) => void, seen?: number): Improvement => store.write(() => { work(top(number, seen)); return get(number) })

  function fields(o: Edit, who: Who, r: ImprovementRow): Partial<ImprovementRow> {
    const title = o.title === undefined ? undefined : typed(o.title, TITLE) || no("wrong", "It needs a title.", { at: "title" })
    if (o.severity !== undefined && ![0, 1, 2, 3].includes(o.severity)) no("wrong", "How bad it is goes from 0 to 3, and 3 is the worst.", { at: "severity" })
    // The foreman has read the reports. A title of a person stays theirs.
    const mine = title !== undefined && (who.kind === "person" || who.kind === "outside" || !r.title_by.startsWith("person"))
    // Its words become the title of a goal and go outside. So what a program wrote waits for somebody who reads it, and whoever read it has said yes to it.
    const read = who.kind !== "person" ? {} : { words_by: who.through ?? null, ...(!who.through && r.words_by !== null && r.title_by === "report" ? { title_by: "person" } : {}) }
    return { ...read, ...(mine && { title, title_by: who.kind }), ...(o.sentence !== undefined && { sentence: typed(o.sentence, 400) }), ...(o.kind && { kind: o.kind }), ...(o.severity !== undefined && { severity: o.severity }) }
  }

  const life = {
    put, get, whole, here, placed, show, top, decide, reports,
    seen: (source: Source, delivery: string): boolean => one("SELECT 1 FROM delivery WHERE source=? AND id=?", source, sha256(delivery)) !== null,
    once<T>(source: Source, delivery: string, work: () => T): { first: true; gave: T } | { first: false } {
      return store.write(() => {
        if (!taken(source, delivery)) return { first: false as const }
        const gave = work()
        // What waits would be written after the mark, and be lost if the service is killed in between.
        if (typeof (gave as { then?: unknown } | null)?.then === "function") throw new Error("What once() runs may not wait for anything.")
        return { first: true as const, gave }
      })
    },
    find: (project: Id, fact: Fact): number | null => same.find(project, factKey(fact)),
    list({ project, states = GROUPS.filter(state => state !== "joined"), limit = 100, after }: { project: Id; states?: State[]; limit?: number; after?: number }) {
      const rows = placed(project, states), from = after === undefined ? 0 : rows.findIndex(one => one.number === after) + 1, items = rows.slice(from, from + Math.max(1, Math.min(500, limit)))
      if (after !== undefined && from === 0) no("changed", "The list changed. Read it from the start.", { at: "after" })
      return { items: items.map(one => show(one.row, one.sum, one.order)), next: from + items.length < rows.length ? items.at(-1)!.number : null, notes: notes(project) }
    },

    look: (number: number, o: Edit, who: Who): Improvement => decide(number, r => {
      inside(who, "says what an improvement is about")
      set(number, { ...fields(o, who, r), ...(r.state === "new" ? { state: "ready", reason: "It is understood and stands in the order." } : {}) })
      event(r, "looked", who, `${by(who)} looked at it.`)
    }),
    edit: (number: number, o: Edit & { seen?: number }, who: Who): Improvement => decide(number, r => {
      const { seen: _seen, ...wanted } = o
      if (who.kind === "outside") {
        // The words of an issue belong to whoever wrote it. Nothing else of an improvement does.
        if (wanted.sentence !== undefined || wanted.kind || wanted.severity !== undefined || !sum(number).posted) no("person-only", "From outside only the title of what is written there can change.")
      } else inside(who, "changes an improvement")
      set(number, fields(wanted, who, r))
      event(r, "edited", who, `${who.kind === "outside" ? "Its title was changed outside" : `${by(who)} changed it`}: ${quote(row(number)!.title)}.`)
    }, o.seen),
    place: (number: number, where: "first" | null, who: Who): Improvement => decide(number, r => {
      person(who, "puts one first")
      if (where === "first" && !OPEN.includes(r.state)) no("not-now", "It is over. Bring it back first.")
      const { top } = one<{ top: number }>("SELECT coalesce(max(pin), 0) + 1 top FROM improvement WHERE project=?", r.project)!
      if (where === "first") set(number, { pin: top, pin_by: who.name })
      // Those that are part of it keep nothing either, or it would stay first because of them.
      else for (const part of store.members(number)) if (row(part)!.pin !== null || part === number) set(part, { pin: null, pin_by: "" })
      event(r, "placed", who, where === "first" ? `${by(who)} put it first.` : `${by(who)} gave it back to the order of points.`)
    }),
    join: (from: number, into: number, why: string, who: Who): Improvement => store.write(() => {
      same.join(here(from), here(into), why, who)
      // What a program puts together is not what a person said yes to before.
      if (lent(who) !== null) set(rootOf(into).number, { words_by: lent(who) })
      return get(into)
    }),
    part: (number: number, who: Who): Improvement => store.write(() => { same.part(here(number), who); return get(number) }),
    decline: (number: number, why: string, who: Who): Improvement => decide(number, r => {
      person(who, "puts an improvement aside")
      const reason = typed(why, 500)
      if (!reason) no("wrong", "Say why, so that nobody has to ask later.", { at: "why" })
      if (r.state === "declined") no("settled", "It was put aside already.", { now: get(number) })
      if (r.state === "working") {
        // Nobody knows yet whether the engine has it. It is not asked to begin any more, and if it began all the same, that goal is canceled.
        if (run("UPDATE improvement_goal SET stopped=? WHERE improvement=? AND state='asked' AND stopped IS NULL", `${by(who)} put it aside before the factory had answered.`, number) === 0) no("not-now", "A goal is on it. Cancel the goal first.")
      }
      set(number, { state: "declined", reason: `${by(who)}: ${quote(reason, 500)}`, was_bad: byHand(r, sum(number)).severity, pin: null, pin_by: "", state_before: null, reason_before: null })
      event(r, "declined", who, `${by(who)} put it aside: ${quote(reason, 500)}`)
    }),
    /** `held`: it comes back into the list, and somebody has to say yes before it begins. What did not help before still counts then. */
    open: (number: number, why: string, who: Who, held: string | null = null): Improvement => decide(number, r => {
      person(who, "brings an improvement back")
      if (!["declined", "quiet", "better", "watching"].includes(r.state)) no("not-now", "It is open already.", { now: get(number) })
      const reason = typed(why, 500), says = `${by(who)} brought it back${reason ? `: ${quote(reason, 500)}` : "."}`
      if (held === null) store.forgive(number)
      set(number, { state: "ready", reason: says, not_before: 0, ...(held === null ? {} : { held }) })
      event(r, "opened", who, says)
    }),
    keepHere: (number: number, why: string | null, who: Who): Improvement => decide(number, r => {
      inside(who, "keeps an improvement in the factory")
      const own = sum(number)
      if (why !== null && !typed(why, 300)) no("wrong", "Say why it stays here.", { at: "why" })
      if (why === null) person(who, "lets an improvement out")
      set(number, { stays: why === null ? null : typed(why, 300) })
      if (why === null) for (const part of store.members(number)) if (row(part)!.stays !== null) set(part, { stays: null })
      event(r, "kept", who, why === null ? `${by(who)} says that it may be told outside${own.hole ? ", but it is about a hole in security, so strangers still read nothing of it" : ""}.` : `${by(who)} says that it stays in the factory: ${quote(typed(why, 300), 300)}`)
    }),
    /** Those with a report that this program made for somebody. */
    from: (project: Id, program: string): number[] => all<{ n: number }>("SELECT DISTINCT improvement n FROM report WHERE project=? AND through=?", project, program).map(({ n }) => n),
    /** Those with all of these words, in their own words or in one report. */
    saying(project: Id, words: string): number[] {
      const parts = [...new Set(alike(words).split(" ").filter(Boolean))].slice(0, 20), has = (text: string): string => parts.map(() => `instr(lower(${text}), ?)>0`).join(" AND ")
      return parts.length ? all<{ n: number }>(`SELECT number n FROM improvement WHERE project=? AND ${has("title||' '||sentence")} UNION SELECT improvement FROM report WHERE project=? AND ${has("title||' '||text")}`, project, ...parts, project, ...parts).map(({ n }) => n) : []
    },
    like: same.like,
    link: (number: number, issue: Issue | null, who: Who): Improvement => store.write(() => {
      if (who.kind === "outside") no("person-only", "Nobody outside says which issue stands for something here.")
      // Also for one that is part of another: the issue goes on standing for it.
      const r = here(number), own = sum(number)
      if (issue && !own.posted && own.stays !== null) no("not-now", `It stays in the factory: ${own.stays}`)
      const fact = issue && factKey({ kind: "issue", tracker: issue.tracker, place: issue.place, number: issue.number }).fact
      const other = fact === null ? null : one<{ number: number }>("SELECT number FROM improvement WHERE project=? AND issue_fact=? AND number<>?", r.project, fact, number)
      if (other) no("settled", `Issue ${issue!.number} stands for number ${other.number} already.`)
      const same = fact !== null && r.issue_fact === fact
      set(number, { issue: issue && JSON.stringify(issue), issue_fact: fact })
      event(r, "linked", who, issue === null ? "No issue stands for it outside any more." : issue.closed ? `Issue ${issue.number} is closed outside.` : same ? `Issue ${issue.number} is open outside.` : `Issue ${issue.number} stands for it outside.`)
      return get(number)
    }),
    later: (number: number, who: Who): Improvement => decide(number, r => {
      person(who, "says when")
      if (r.state !== "ready" && r.state !== "new") no("not-now", "It is not waiting to begin.", { now: get(number) })
      set(number, { not_before: now() + LATER_MS, reason: `Put off by ${by(who)} until ${day(now() + LATER_MS)}.` })
      run("UPDATE loop_way SET rest=? WHERE project=?", now() + REST_MS, r.project)
      event(r, "placed", who, `${by(who)} said: not now.`)
    }),
    repaired: (number: number, o: { how: "said" | "lesson"; note: string; revision: string | null }, who: Who): Improvement => decide(number, r => {
      if (o.how === "said") person(who, "says that something is repaired")
      else if (who.kind === "outside") no("person-only", "Nobody outside says how the team works.")
      if (r.state === "working") no("not-now", "A goal is on it. Wait for it, or cancel it first.")
      const proof = r.state === "watching" ? store.proof(number) : null, note = typed(o.note, 500)
      if (proof) {
        // An issue is closed with this, so it takes somebody who has seen it in use.
        if (lent(who) !== null) no("person-only", "Only a person says that a repair is in use.")
        if (o.how !== "said" || proof.how !== "goal" || proof.on_main || proof.used_by !== null) no("settled", "It is watched already.", { now: get(number) })
        const until = now() + WATCH_MS, says = `${by(who)} says that the repair is in use${note ? `: ${quote(note, 500)}` : "."} It is watched until ${day(until)}.`
        run("UPDATE improvement_proof SET used_by=?, watch_until=max(watch_until, ?) WHERE id=?", who.name, until, proof.id)
        set(number, { reason: `Proven in the factory. ${says}` })
        return event(r, "noted", who, says)
      }
      const says = o.how === "said" ? `${by(who)} says that it is repaired${note ? `: ${quote(note, 500)}` : "."} Nothing here has proven it. It is watched now.` : `The team was told to do it differently: ${quote(note, 500)}. It is watched now.`
      run("INSERT INTO improvement_proof(improvement, how, at, began, revision, points, watch_until) VALUES(?,?,?,?,?,'[]',?)", number, o.how, now(), now(), o.revision, now() + WATCH_MS)
      set(number, { state: "watching", reason: says, pin: null, pin_by: "" })
      event(r, "proven", who, says)
    }),
  }
  return life
}
export type Improvements = ReturnType<typeof openImprovements>
