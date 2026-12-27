// What goes on by itself. One look at everything that is under way: starts that were not answered, goals that ended, repairs that are watched, what
// went quiet, what is old. Each thing it finds is one step of the store, so the service can be killed between any two of them and goes on from there.

import type { Id, Millis } from "../protocol"
import type { Factory, News } from "./factory"
import { CASES, COMPARE_MOST_MS, COMPARE_MS, DAY, DELIVERIES_KEPT_MS, LOOK_MS, QUIET_MS, REPORTS_KEPT_MS, TIDY_MS, WATCH_MS } from "./numbers"
import { type Numbers, numbersSay, type Results, verdictOf } from "./results"
import type { Starter } from "./start"
import { type GoalRow, type ImprovementRow, type LoopStore, type ProofRow, SERVICE } from "./store"
import type { Verdict } from "./types"
import { count, day, idOf, quote } from "./words"

type Sighting = { improvement: number; report: number; version: string; at: Millis }

export function openProgress(o: { store: LoopStore; starter: Starter; results: Results; factory: Factory; now: () => Millis; trouble: (project: Id | null, line: string) => void }) {
  const { store, starter, results, factory, now } = o, { all, one, run, row, set, event, sum } = store
  const looked = new Map<number, Millis>()
  let tidied = 0, closed = false

  async function goals(project: Id): Promise<void> {
    for (const goal of all<GoalRow>("SELECT * FROM improvement_goal WHERE project=? AND state='asked' ORDER BY id", project)) await starter.ask(goal)
    for (const goal of all<GoalRow>("SELECT * FROM improvement_goal WHERE project=? AND state='open' ORDER BY id", project)) {
      const is = await factory.goal(project, goal.goal!)
      if (is === null || is.state !== "open") results.ended(goal.id, is)
      else results.still(goal.id, is.still)
    }
  }

  /** Seen again after the repair. It only came back when that version has the repair in it. */
  async function sightings(project: Id): Promise<void> {
    for (const seen of all<Sighting>("SELECT s.* FROM sighting s JOIN improvement i ON i.number=s.improvement WHERE i.project=? ORDER BY s.at, s.report", project)) {
      const proof = store.proof(seen.improvement), has = !proof || !proof.revision || !seen.version ? null : await factory.contains(project, seen.version, proof.revision)
      // Whoever repaired it by hand named no version, so whatever is seen after that is seen after the repair.
      const byHand = proof?.how === "said" && proof.revision === null
      store.write(() => {
        const r = row(seen.improvement)!, still = one<Sighting>("SELECT * FROM sighting WHERE improvement=? AND report=? AND version=?", seen.improvement, seen.report, seen.version)
        if (!still || !proof || store.proof(r.number)?.id !== proof.id) return
        const gone = (): void => void run("DELETE FROM sighting WHERE improvement=? AND report=? AND version=?", seen.improvement, seen.report, seen.version)
        // How the team works is no thing that is there or not. The number says whether it happens less.
        if ((r.state !== "watching" && r.state !== "better") || r.about === "team" || has === false) return gone()
        if (has || byHand) return results.back(r, SERVICE, `It was seen again on ${day(still.at)}${has ? ` in ${quote(seen.version, 60)}, and that version has the repair` : ", after somebody said that it was repaired"}.`)
        // Nobody can say it. So it is not called better yet, and whoever knows can say that it came back.
        gone()
        const until = still.at + WATCH_MS, says = `It was seen again on ${day(still.at)}, and nobody knows whether that version has the repair. It is watched until ${day(until)}. If the repair was in it, say that it came back.`
        run("UPDATE improvement_proof SET watch_until=max(watch_until, ?), ended=NULL, verdict=NULL WHERE id=?", until, proof.id)
        // A check that fails every few minutes says it once a day.
        if (r.state === "watching" && proof.doubted !== null && still.at - proof.doubted < DAY) return
        run("UPDATE improvement_proof SET doubted=? WHERE id=?", still.at, proof.id)
        set(r.number, { state: "watching", reason: says })
        event(r, "noted", SERVICE, says)
      })
    }
  }

  async function watched(project: Id): Promise<void> {
    for (const r of all<ImprovementRow>("SELECT * FROM improvement WHERE project=? AND state IN ('watching', 'better') ORDER BY number", project)) {
      const proof = store.proof(r.number)
      if (!proof || now() - (looked.get(r.number) ?? 0) < LOOK_MS) continue
      looked.set(r.number, now())
      if (!proof.on_main && proof.revision && (await factory.onMain(project, proof.revision))) results.merged(r, proof)
      if (r.state !== "watching") continue
      const is = store.proof(r.number)!
      // What a goal proved is in use when it is on the main branch, and not before. What a person repaired is where they put it.
      if (is.how === "goal" && !is.on_main && is.used_by === null) results.inUse(r, is)
      else await judge(project, r, is)
    }
  }

  async function judge(project: Id, r: ImprovementRow, proof: ProofRow): Promise<void> {
    const numbers = r.measure === null ? null : await measured(project, r.measure, proof)
    store.write(() => {
      const is = row(r.number)!
      if (is.state !== "watching" || store.proof(r.number)?.id !== proof.id) return
      const verdict = numbers && verdictOf(numbers.before, numbers.after, numbers), text = numbers && JSON.stringify(numbers)
      if (numbers && text !== proof.numbers) run("UPDATE improvement_proof SET numbers=?, verdict=? WHERE id=?", text, verdict, proof.id)
      const since = now() - proof.at, pending = one("SELECT 1 FROM sighting WHERE improvement=?", r.number) !== null, { watch_until } = store.proof(r.number)!
      if (pending) return
      const team = is.about === "team"
      if (numbers || team) {
        const says = numbers ? numbersSay(numbers) : "", ripe = since >= (team ? COMPARE_MS : WATCH_MS) && now() >= watch_until
        // How a team works goes up and down from week to week, so it gets its four weeks on both sides. A number of the product can say it earlier.
        if (verdict === "better" && (ripe || (!team && proof.doubted === null))) return results.better(is, proof, `Better, measured before and after: ${says}`)
        if ((verdict === "worse" || verdict === "the same") && ripe) return results.noBetter(is, proof, verdict as Verdict, `It was done, and the number is ${verdict}. ${says}`)
        if (since < COMPARE_MOST_MS) return
        if (team) {
          run("UPDATE improvement_proof SET ended=?, verdict='too early' WHERE id=?", now(), proof.id)
          set(r.number, { state: "quiet", reason: `There were fewer than ${CASES} cases in ${count(COMPARE_MOST_MS / (7 * DAY), "week")}, so nobody can say whether it helped.` })
          return event(is, "quiet", SERVICE, "There were too few cases to say whether it helped.")
        }
      }
      if (now() < watch_until) return
      const outside = one("SELECT 1 FROM improvement_event WHERE improvement=? AND what='noted' AND who='outside' AND at>?", r.number, proof.at) !== null
      const where = proof.how === "goal" && !proof.on_main ? ` ${proof.used_by} says that the repair is in use.` : ""
      // Counted from when it was in use, and from the last time that somebody doubted it.
      results.better(is, proof, `It did not come back in ${count(Math.round((now() - watch_until + WATCH_MS) / DAY), "day")}.${where}${outside ? " Somebody outside said that it is still there, and nobody here has seen it." : ""}`)
    })
  }
  /** Before is the time until the repair began, after is the time since it was proven. What lies between belongs to neither. */
  async function measured(project: Id, what: string, proof: ProofRow): Promise<Numbers | null> {
    const until = Math.min(now(), proof.at + COMPARE_MOST_MS)
    const [before, after] = [await factory.measure(project, what, proof.began - COMPARE_MS, proof.began), await factory.measure(project, what, proof.at, until)]
    if (!before && !after) return null
    const { unit, wants } = (after ?? before)!, only = (side: typeof before) => side && { cases: side.cases, value: side.value }
    return { what, unit, wants, before: only(before), after: only(after), also: after?.also ?? [] }
  }

  /** An issue that is open outside stands for it. */
  const stands = (number: number): boolean => one(`SELECT 1 FROM improvement WHERE number IN (${store.members(number).join(",")}) AND issue IS NOT NULL AND json_extract(issue, '$.closed') IS NULL LIMIT 1`) !== null
  /**
   * Two kinds of things go away by themselves: what programs and strangers said and nobody has ever looked at, and what a machine would have seen again if
   * it were still there. What a person said or looked at stays until a person says something else, and an open issue stays as long as it is open there.
   */
  function quiet(project: Id): void {
    for (const r of all<ImprovementRow>("SELECT * FROM improvement WHERE project=? AND state IN ('new', 'ready') AND since<=?", project, now() - QUIET_MS)) store.write(() => {
      const is = row(r.number)!, own = sum(r.number)
      if ((is.state !== "new" && is.state !== "ready") || own.pin !== null || stands(r.number) || now() - Math.max(own.last, is.since) < QUIET_MS) return
      const read = one("SELECT 1 FROM improvement_event WHERE improvement=? AND who='person' AND through IS NULL LIMIT 1", r.number) !== null
      const machine = one(`SELECT 1 FROM report WHERE improvement IN (${store.members(r.number).join(",")}) AND source NOT IN ('check', 'live', 'engine', 'inlet') LIMIT 1`) === null
      if (read || !(machine || (is.state === "new" && !own.direct))) return
      set(r.number, { state: "quiet", reason: `Nobody reported it again in ${QUIET_MS / DAY} days.` })
      event(is, "quiet", SERVICE, `Nobody reported it again in ${QUIET_MS / DAY} days.`)
    })
  }

  /** Reports go after a year here, when what they belong to is over. How often and how bad it was stays. An issue can be older than that on the day it comes in. */
  function tidy(): void {
    if (now() - tidied < TIDY_MS) return
    tidied = now()
    store.write(() => {
      run("DELETE FROM delivery WHERE at<?", now() - DELIVERIES_KEPT_MS)
      run("DELETE FROM report_over WHERE day<?", Math.floor((now() - DELIVERIES_KEPT_MS) / DAY))
      run("DELETE FROM report_day WHERE day<?", Math.floor((now() - REPORTS_KEPT_MS) / DAY))
      run("DELETE FROM loop_news WHERE told<?", now() - QUIET_MS)
      for (const { number } of all<{ number: number }>("SELECT DISTINCT improvement number FROM report WHERE last<?1 AND made<?1", now() - REPORTS_KEPT_MS)) {
        if (!["better", "declined", "quiet"].includes(store.rootOf(number).state)) continue
        const r = row(number)!, old = one<{ inside: number; outside: number }>("SELECT sum(CASE WHEN who<>'outside' THEN times ELSE 0 END) inside, sum(CASE WHEN who='outside' THEN times ELSE 0 END) outside FROM report WHERE improvement=?1 AND last<?2 AND made<?2", number, now() - REPORTS_KEPT_MS)!, own = store.sums("number=?", number).get(number)!
        run("UPDATE improvement SET forgotten=forgotten+?, forgotten_outside=forgotten_outside+?, kind=coalesce(kind, ?), severity=coalesce(severity, ?) WHERE number=?", old.inside, old.outside, own.kind, own.severity, r.number)
        run("DELETE FROM report WHERE improvement=?1 AND last<?2 AND made<?2", number, now() - REPORTS_KEPT_MS)
      }
    })
  }

  function tell(): void {
    for (const { news, project, improvement, kind, says } of all<{ news: string; project: Id; improvement: number; kind: News["kind"]; says: string }>("SELECT * FROM loop_news WHERE told IS NULL ORDER BY at, news")) {
      factory.tell({ news, project, number: improvement, kind, says })
      store.write(() => run("UPDATE loop_news SET told=? WHERE news=?", now(), news))
    }
  }

  /** The one question, told once for each time that it is up, with both answers as they are typed. */
  function asks(project: Id): void {
    const number = starter.asks(project)
    if (number === null) return
    const r = row(number)!, id = idOf(number), did = (r.kind ?? sum(number).kind) === "wish" ? "made" : "repaired"
    store.write(() => store.news(r, `asks:${number}:${r.not_before}:${store.goals(number).length}`, "asks", `Shall ${quote(r.title, 100)} be ${did} now? Yes: daychain improvements:start ${id}. Not now: daychain improvements:later ${id}`))
  }

  async function look(): Promise<void> {
    const projects = all<{ project: Id }>("SELECT DISTINCT project FROM improvement ORDER BY project").map(one => one.project)
    for (const project of projects) {
      // One thing that does not answer keeps nothing else from going on.
      const steps: [string, () => void | Promise<void>][] = [["its goals", () => goals(project)], ["what was seen again", () => sightings(project)], ["what is watched", () => watched(project)], ["what went quiet", () => quiet(project)],
        ["what begins next", async () => { await starter.next(project); asks(project) }]]
      for (const [what, step] of steps) try { if (closed) return; await step() } catch (error) { o.trouble(project, `The list of improvements could not look at ${what}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    try { tidy(); tell() } catch (error) { o.trouble(null, `The list of improvements could not finish its look: ${error instanceof Error ? error.message : String(error)}`) }
  }

  let going: Promise<void> | null = null, again = false
  return {
    /** Two at a time are one, but whoever calls while it runs gets a look that began after the call. */
    tick(): Promise<void> {
      if (closed) return Promise.resolve()
      if (going) { again = true; return going }
      going = (async () => { do { again = false; await look() } while (again && !closed) })().finally(() => { going = null })
      return going
    },
    /** Ends after the step that is under way. What it asked and got no answer to is asked again after the next start. */
    async close(): Promise<void> { closed = true; await going?.catch(() => {}) },
  }
}
