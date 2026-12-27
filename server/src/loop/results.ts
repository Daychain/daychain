// What came of a repair. Proven is not better: a goal that ended well is only watched from then on. Better is said after the time of watching, or by a
// number that was measured before and after. No model is asked, and money is no part of it.

import type { Millis } from "../protocol"
import type { GoalNow, Measured } from "./factory"
import { CASES, CHANGED, DAY, FAILED_MOST, LATER_MS, STILL_MS, WATCH_MS } from "./numbers"
import { type GoalRow, type ImprovementRow, type LoopStore, type ProofRow, SERVICE } from "./store"
import type { Proof, Sample, Verdict, Who } from "./types"
import { amount, count, day, idOf, listed, oneLine, quote, typed, upper } from "./words"

type Measure = Pick<Measured, "wants" | "unit">
/** One number. Fewer than ten cases on a side say nothing, and a change of less than a quarter can be chance. */
export function verdictOf(before: Sample | null, after: Sample | null, { wants, unit }: Measure): Verdict {
  if (!before || !after || before.cases < CASES || after.cases < CASES) return "too early"
  // "9 of 10 right" is judged by what was still wrong: from 3 of 10 to 1 of 10.
  const turned = wants === "more" && unit === "share", less = wants === "less" || turned, [was, is] = turned ? [1 - before.value, 1 - after.value] : [before.value, after.value]
  const [bad, good] = less ? [was, is] : [is, was]
  if (good === bad) return "the same"
  if (good <= bad * CHANGED) return "better"
  return bad <= good * CHANGED ? "worse" : "the same"
}
/** Several numbers about one thing. */
export function together(all: Verdict[]): Verdict {
  const told = all.filter(one => one !== "too early")
  if (!told.length) return "too early"
  const better = told.includes("better"), worse = told.includes("worse")
  return better && worse ? "mixed" : worse ? "worse" : better ? "better" : "the same"
}

export type Numbers = NonNullable<Proof["numbers"]>
/** "2 of 10 before, now 9 of 10." With what else changed, because that may be the reason. */
export function numbersSay({ unit, before, after, also }: Numbers): string {
  if (!before || !after) return "There is no number from before and after."
  return `${upper(amount(before.value, unit, before.cases))} before, now ${amount(after.value, unit, after.cases)}.${also.length ? ` In the same time this changed too: ${listed(also.slice(0, 5).map(one => oneLine(one, 120)))}.` : ""}`
}

export function openResults(store: LoopStore, now: () => Millis) {
  const { one, run, row, set, event } = store
  const lineOf = (r: ImprovementRow): string => quote(r.title, 100)

  /** One more that did not help. When it began by itself, that also counts for the project, and after two nothing begins by itself any more. */
  function didNotHelp(r: ImprovementRow, goal: GoalRow | null): void {
    set(r.number, { failed: r.failed + 1 })
    const { failed } = store.sum(r.number), itself = goal?.itself === 1
    let stops = false
    if (itself) {
      const way = store.way(r.project), so = way.failed + 1
      stops = so >= FAILED_MOST && way.way === "itself"
      const why = `${upper(count(so, "repair"))} that began by themselves did not help, the last one for ${lineOf(r)}.`
      run("UPDATE loop_way SET failed=?, way=CASE WHEN ? THEN 'off' ELSE way END, stopped=CASE WHEN ? THEN ? ELSE stopped END WHERE project=?", so, stops ? 1 : 0, stops ? 1 : 0, why, r.project)
      if (stops) store.news(r, `stopped:${r.project}:${goal!.id}`, "stopped", `${why} Nothing begins by itself any more until you switch it on again.${failed >= FAILED_MOST ? ` ${lineOf(r)} waits for somebody to look at it.` : ""}`)
    }
    if (failed >= FAILED_MOST && !stops && itself) store.news(r, `failed:${r.number}:${goal!.id}`, "failed", `${lineOf(r)} was repaired ${failed === 2 ? "twice" : `${failed} times`} and it did not help. It does not begin by itself any more. Somebody has to look at it.`)
  }
  const goalOfProof = (proof: ProofRow | null): GoalRow | null => (proof?.goal == null ? null : one<GoalRow>("SELECT * FROM improvement_goal WHERE id=?", proof.goal))

  return {
    /** A goal ended, or is gone. One step: the goal, the proof, the state, the news and the count of failures together. */
    ended(goalId: number, is: GoalNow | null): void {
      store.write(() => {
        const goal = one<GoalRow>("SELECT * FROM improvement_goal WHERE id=?", goalId)!
        if (goal.state !== "open") return
        const r = row(goal.improvement)!, end = (state: GoalRow["state"], says: string): void => void run("UPDATE improvement_goal SET state=?, says=?, ended=? WHERE id=?", state, says, is?.ended ?? now(), goal.id)
        if (is === null) {
          end("gone", "The engine does not know this goal any more.")
          set(r.number, { state: "ready", reason: `The engine does not know goal ${goal.goal} any more, so nobody can say what came of it.`, held: "Its goal got lost. Somebody has to look at it first." })
          return event(r, "canceled", SERVICE, `The engine does not know goal ${goal.goal} any more.`)
        }
        if (is.state === "open") return
        if (is.state === "canceled" || (is.state === "partly" && is.byPerson)) {
          const why = typed(is.reason, 500), did = is.state === "canceled" ? "canceled" : "stopped", says = `Goal ${goal.goal} was ${did}${why ? `: ${quote(why, 500)}` : "."}`
          end("canceled", why)
          // Somebody decided that. It is no failure, and nothing begins again behind their back. They are not asked about it the next minute either.
          set(r.number, { state: "ready", reason: says, held: `Its goal was ${did}, so somebody has to start it again.`, not_before: now() + LATER_MS })
          return event(r, "canceled", SERVICE, says)
        }
        const open = is.points.filter(point => !point.proven)
        if (is.state === "done" && is.points.length && !open.length) {
          const many = count(is.points.length, "point"), says = `Proven in the factory: ${is.points.length === 1 ? "one point of one" : `all ${many}`}. Not measured in use. The repair waits to be merged. When it is on the main branch it is watched for ${count(WATCH_MS / DAY, "day")}.`
          end("proven", says)
          run("INSERT INTO improvement_proof(improvement, goal, how, at, began, revision, points, watch_until) VALUES(?,?,'goal',?,?,?,?,?)", r.number, goal.id, now(), goal.at, is.revision, JSON.stringify(is.points.slice(0, 100).map(({ what, proven }) => ({ what: typed(what, 300), proven }))), now() + WATCH_MS)
          set(r.number, { state: "watching", reason: says, pin: null, pin_by: "", held: null })
          return event(r, "proven", SERVICE, says)
        }
        const why = open.length ? `Not proven: ${listed(open.slice(0, 3).map(point => quote(typed(point.what, 300), 120)))}${open.length > 3 ? ` and ${count(open.length - 3, "more point")}` : ""}.` : is.points.length ? `The goal ended early${is.reason ? `: ${quote(typed(is.reason, 300), 300)}` : "."}` : "The goal ended without any proof."
        end("failed", why)
        set(r.number, { state: "ready", reason: `The repair did not help. ${why}` })
        event(r, "failed", SERVICE, `Goal ${goal.goal} did not help. ${why}`)
        didNotHelp(row(r.number)!, goal)
      })
    },

    /** The goal goes on, or it stands still until a person does something. Then its improvement says so, and after a day a person hears what it keeps waiting. */
    still(goalId: number, why: string | null): void {
      const before = one<GoalRow>("SELECT * FROM improvement_goal WHERE id=?", goalId)
      if (!before || before.state !== "open" || (why === null && before.still === null)) return
      store.write(() => {
        const r = row(before.improvement)!, reason = why === null ? `Goal ${before.goal} is on it.` : `Goal ${before.goal} stands still and needs you: ${quote(typed(why, 500), 500)}`
        if (before.still === null || why === null) {
          run("UPDATE improvement_goal SET still=? WHERE id=?", why === null ? null : now(), goalId)
          event(r, "noted", SERVICE, why === null ? `Goal ${before.goal} goes on.` : reason)
        }
        if (r.reason !== reason) set(r.number, { reason })
        if (why !== null && before.still !== null && now() - before.still >= STILL_MS) store.news(r, `still:${goalId}:${before.still}`, "still", `The repair of ${lineOf(r)} has stood still for a day. Nothing else begins until goal ${before.goal} goes on or is canceled.`)
      })
    },

    /** On the main branch. The time of watching begins now: before this nobody but the factory has used it. */
    merged(r: ImprovementRow, proof: ProofRow): void {
      store.write(() => {
        if (run("UPDATE improvement_proof SET on_main=1 WHERE id=? AND on_main=0", proof.id) === 0) return
        event(r, "noted", SERVICE, "The repair is on the main branch.")
        if (row(r.number)!.state !== "watching" || proof.used_by !== null) return
        const until = now() + WATCH_MS
        run("UPDATE improvement_proof SET watch_until=max(watch_until, ?) WHERE id=?", until, proof.id)
        set(r.number, { reason: `Proven in the factory, and on the main branch since ${day(now())}. Not measured in use. It is watched until ${day(until)}.` })
      })
    },
    /** Squashed or taken over by hand, a repair is never seen on the main branch. After the usual time a person is asked once. */
    inUse(r: ImprovementRow, proof: ProofRow): void {
      if (now() - proof.at < WATCH_MS) return
      store.write(() => store.news(r, `used:${proof.id}`, "used", `The repair of ${lineOf(r)} is proven, and nobody can see that it is on the main branch. Is it in use? Then say so, and the time of watching begins: daychain improvements:repaired ${idOf(r.number)} "It is in use."`))
    },

    /** It is there again after the repair. Joined ones included, only the one on top has a state. `held`: somebody has to say yes before it begins again. */
    back(r: ImprovementRow, by: Who, says: string, held: string | null = null): void {
      const proof = store.proof(r.number)
      run("DELETE FROM sighting WHERE improvement=?", r.number)
      if (proof) run("UPDATE improvement_proof SET ended=? WHERE id=?", now(), proof.id)
      set(r.number, { state: "ready", came_back: r.came_back + 1, reason: `Came back. ${says}`, ...(held === null ? {} : { held }) })
      event(r, "back", by, `It came back. ${says}`)
      didNotHelp(row(r.number)!, goalOfProof(proof))
    },

    better(r: ImprovementRow, proof: ProofRow, says: string): void {
      run("UPDATE improvement_proof SET ended=?, verdict='better' WHERE id=?", now(), proof.id)
      store.forgive(r.number)
      set(r.number, { state: "better", reason: says })
      event(r, "better", SERVICE, says)
      // One that helped. What went wrong before it does not add up with what goes wrong after it.
      if (goalOfProof(proof)?.itself === 1) run("UPDATE loop_way SET failed=0 WHERE project=? AND way='itself'", r.project)
    },

    /** Proven, watched, and the number says that nothing got better. */
    noBetter(r: ImprovementRow, proof: ProofRow, verdict: Verdict, says: string): void {
      run("UPDATE improvement_proof SET ended=?, verdict=? WHERE id=?", now(), verdict, proof.id)
      set(r.number, { state: "ready", reason: says })
      event(r, "failed", SERVICE, says)
      didNotHelp(row(r.number)!, goalOfProof(proof))
    },
  }
}
export type Results = ReturnType<typeof openResults>
