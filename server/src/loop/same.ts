// Which reports are about the same thing. By code only where something hard is the same: the same source and key, or the same fact. Everything weaker
// is joined by the foreman, who gives a reason, or by a person, and can be taken apart again. Never across projects.
//
// A report belongs to one improvement for good, and an improvement can be part of another one. So joining moves nothing, and taking apart gives both
// back exactly what they had.

import { no } from "../no"
import type { Id } from "../protocol"
import { LIKE_MOST, LIKE_SHARE } from "./numbers"
import { alike, type Clean } from "./reports"
import { type ImprovementRow, type LoopStore, SERVICE, type Sum } from "./store"
import type { State, Who } from "./types"
import { quote, typed } from "./words"

/** Nothing is under way and nothing was decided, so it can become part of another one without losing anything. */
const LOOSE: readonly State[] = ["new", "ready", "quiet"]
const BUSY: readonly State[] = ["working", "watching", "better"]
/** Words that say nothing about what something is about. */
const SMALL = new Set("the and for with when that this not does can cannot from has have are was were you your our please would like should could into there then than but its one all any every get see add make".split(" "))
/** What stays here must not get to a tracker by being joined with something that is there. */
const stays = (sum: Pick<Sum, "stays" | "hole">): boolean => sum.stays !== null || sum.hole

export function openSame(store: LoopStore) {
  const { all, one, run, rootOf, set, event, sum, members } = store

  const apart = (one_: number, other: number): boolean => {
    const mine = members(one_), theirs = new Set(members(other))
    return mine.some(number => all<{ one: number; other: number }>("SELECT one, other FROM apart WHERE one=? OR other=?", number, number).some(pair => theirs.has(pair.one === number ? pair.other : pair.one)))
  }

  /** Every improvement that shares a fact with this report, whoever had the fact first coming first. */
  function sharing(report: Pick<Clean, "project" | "facts" | "source" | "hole">): { root: ImprovementRow; home: number; says: string }[] {
    if (!report.facts.length) return []
    const marks = report.facts.map(() => "?").join(","), keys = report.facts.map(({ fact }) => fact)
    const rows = [
      ...all<{ home: number; fact: string }>(`SELECT r.improvement home, f.fact fact FROM report_fact f JOIN report r ON r.id=f.report WHERE r.project=? AND f.fact IN (${marks}) ORDER BY f.report`, report.project, ...keys),
      ...all<{ home: number; fact: string }>(`SELECT number home, issue_fact fact FROM improvement WHERE project=? AND issue_fact IN (${marks}) ORDER BY number`, report.project, ...keys),
    ]
    const found = new Map<number, { root: ImprovementRow; home: number; says: string }>()
    for (const { home, fact } of rows) {
      const root = rootOf(home)
      if (!found.has(root.number)) found.set(root.number, { root, home, says: report.facts.find(own => own.fact === fact)!.says })
    }
    // Something about a hole in security never goes to one that strangers can read about.
    return [...found.values()].filter(({ root }) => { const own = sum(root.number); return !(report.hole && !own.hole && own.posted) && !(report.source === "github" && stays(own) && !own.posted) })
  }

  function put(from: ImprovementRow, into: ImprovementRow, by: Who, why: string): void {
    set(from.number, { state: "joined", into_number: into.number, joined_by: by.name, state_before: from.state, reason_before: from.reason, reason: why })
    const root = rootOf(into.number)
    // What was reported about it after the repair of the other one was seen after that repair.
    if (root.state === "watching" || root.state === "better") {
      const proof = store.proof(root.number)
      if (proof) run(`INSERT OR IGNORE INTO sighting SELECT ?, id, coalesce(version, ''), last FROM report WHERE improvement IN (${members(from.number).join(",")}) AND last>? AND who<>'outside'`, root.number, proof.at)
    }
    set(root.number, {})
    event(from, "joined", by, why)
    event(root, "joined", by, `Number ${from.number}, ${quote(from.title)}, is part of this one now. ${why}`)
  }

  /** What a title is about. A check, a crash or a point of a goal has something exact to be known by, so its words say nothing more. */
  const about = (title: string): Set<string> => new Set(alike(title).split(" ").filter(word => word.length > 2 && !SMALL.has(word)))
  const EXACT = "EXISTS (SELECT 1 FROM report r WHERE r.improvement=i.number AND r.source IN ('check', 'live', 'engine'))"

  return {
    apart, sharing,

    /** Others that are open and use much the same words, the most alike first. It is a proposal: likeness joins nothing, or strangers could write themselves into anything. */
    like(number: number): { number: number; title: string }[] {
      const own = rootOf(number), mine = about(own.title)
      if (mine.size < 2 || one(`SELECT 1 FROM improvement i WHERE number=? AND ${EXACT}`, own.number)) return []
      return all<{ number: number; title: string }>(`SELECT number, title FROM improvement i WHERE project=? AND number<>? AND state IN ('new', 'ready') AND NOT ${EXACT}`, own.project, own.number).flatMap(other => {
        const theirs = about(other.title), both = [...theirs].filter(word => mine.has(word)).length, share = both / Math.min(mine.size, theirs.size)
        return both > 1 && share >= LIKE_SHARE ? [{ ...other, share }] : []
      }).toSorted((a, b) => b.share - a.share || a.number - b.number).filter(other => !apart(own.number, other.number)).slice(0, LIKE_MOST).map(({ number, title }) => ({ number, title }))
    },

    /** The improvement with this fact, or the one that it is part of. */
    find: (project: Id, fact: { fact: string; says: string }): number | null => sharing({ project, facts: [fact], source: "engine", hole: false })[0]?.root.number ?? null,

    /** Which one a new report belongs to. One that is open goes before one that somebody put aside. */
    home: (report: Clean): { home: number } | null => { const found = sharing(report); return found.find(({ root }) => root.state !== "declined") ?? found[0] ?? null },

    /** A report has two facts, and each is known from another improvement. So they were one all along. */
    connect(report: Clean, home: number): void {
      if (report.by.kind === "outside") return
      for (const { root: other, says } of sharing(report)) {
        const mine = rootOf(home)
        if (other.number === mine.number || mine.state === "declined" || other.state === "declined" || apart(mine.number, other.number)) continue
        const a = sum(mine.number), b = sum(other.number)
        if ((stays(a) && b.posted) || (stays(b) && a.posted)) continue
        // The one that is under way stays, else the older one. Two that are both under way are left alone.
        const [from, into] = BUSY.includes(mine.state) ? [other, mine] : BUSY.includes(other.state) ? [mine, other] : mine.number < other.number ? [other, mine] : [mine, other]
        if (LOOSE.includes(from.state)) put(from, into, SERVICE, `One report showed that they are the same: ${says}.`)
      }
    },

    join(from: ImprovementRow, into: ImprovementRow, why: string, by: Who): void {
      if (by.kind !== "person" && by.kind !== "foreman") no("person-only", "Only a person here or the foreman joins two improvements.")
      if (from.number === into.number) no("wrong", "That is the same improvement twice.", { at: "into" })
      if (from.project !== into.project) no("wrong", "They belong to two projects. Each project has a list of its own.", { at: "into" })
      for (const one of [from, into]) if (one.into_number !== null) no("not-now", `Number ${one.number} is part of number ${one.into_number}. Join with that one, or take it apart first.`)
      if (!LOOSE.includes(from.state)) no("not-now", from.state === "working" ? `A goal is on number ${from.number}. Join the other one into it instead.` : `Number ${from.number} is over. Bring it back first, or join the other one into it.`)
      if (into.state === "declined") no("not-now", `Number ${into.number} was put aside. Bring it back first.`)
      const a = sum(from.number), b = sum(into.number)
      if ((stays(a) && b.posted) || (stays(b) && a.posted)) no("not-now", "One of them has to stay in the factory, and the other one has an issue outside. They are never joined.")
      const reason = typed(why, 500)
      // A program that works for somebody here is no more than the foreman: nobody looked.
      if (by.kind === "foreman" || (by.kind === "person" && by.through)) {
        // Likeness is only an opinion. What strangers wrote must not get weight by it, or weight for something else.
        if (a.outsider || b.outsider) no("person-only", "One of them came from outside. Only a person joins those.")
        if (!reason) no("wrong", "Say why they are the same.", { at: "why" })
        if (apart(from.number, into.number)) no("person-only", "A person said that these are two. Only a person joins them again.")
      }
      run(`DELETE FROM apart WHERE one IN (${members(from.number).join(",")}) AND other IN (${members(into.number).join(",")}) OR one IN (${members(into.number).join(",")}) AND other IN (${members(from.number).join(",")})`)
      put(from, into, by, reason ? `${by.name}: ${quote(reason, 500)}` : `${by.name} says that they are the same.`)
    },

    part(row: ImprovementRow, by: Who): void {
      if (by.kind !== "person") no("person-only", "Only a person takes improvements apart.")
      if (row.into_number === null) no("not-now", `Number ${row.number} is not part of another one.`)
      const into = rootOf(row.number)
      run("INSERT OR REPLACE INTO apart VALUES(?,?,?,?)", row.number, row.into_number, by.name, one<{ at: number }>("SELECT changed at FROM improvement WHERE number=?", row.number)!.at)
      set(row.number, { state: row.state_before ?? "new", into_number: null, joined_by: null, state_before: null, reason_before: null, reason: row.reason_before ?? "" })
      // Whether it came back is judged for the one that the report belongs to.
      run(`DELETE FROM sighting WHERE improvement=? AND report IN (SELECT id FROM report WHERE improvement IN (${members(row.number).join(",")}))`, into.number)
      set(into.number, {})
      event(row, "parted", by, `${by.name} took it out of number ${into.number}. It stands for itself again.`)
      event(into, "parted", by, `${by.name} took number ${row.number}, ${quote(row.title)}, out of this one.`)
    },
  }
}
export type Same = ReturnType<typeof openSame>
