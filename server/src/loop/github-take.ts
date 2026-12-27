// Issues in. An issue becomes a report, and that is all it can become: its words are quoted and never obeyed, its labels put nothing in order, and
// whoever wrote it is somebody outside. Only opening and closing is taken over, and only from an account that belongs to a person here.

import { sha256 } from "../../../engine/src/text"
import { codeIn } from "../no"
import type { Id } from "../protocol"
import type { GitHubStore, Link, Out, Row } from "./github-store"
import type { Tracker, TrackerIssue } from "./github-tracker"
import type { Loop } from "./loop"
import type { Improvement, Report, Who } from "./types"

type Turn = Awaited<ReturnType<Tracker["turn"]>>
/** One issue with what had to be asked about it, so that everything can be written in one step afterwards. */
export type Seen = { issue: TrackerIssue; turn: Turn; /** What we sent and it is: it has our mark and our name on it. */ mine: Out | null; /** Who here has the account that opened or closed it. */ who: Extract<Who, { kind: "person" }> | null }

/** Whoever has the account can be a program with its key. So it comes back into the list, and that is all. */
const AGAIN = "It was opened again on GitHub. Somebody here has to say yes before it begins."
const MARKED = /<!-- daychain:improvement:[0-9a-f]{32} -->/

export type TakeOptions = {
  store: GitHubStore
  loop: Loop
  now: () => number
  name: (link: Link) => string
  /** Which person here an account of the tracker belongs to, when that person may decide about improvements. Null: nobody has said so. */
  person: (tracker: string, account: string) => { id: Id; name: string } | null
}
export function createTake({ store, loop, now, name, person }: TakeOptions) {
  const factOf = (link: Pick<Link, "tracker" | "place">, number: number) => ({ kind: "issue", tracker: link.tracker, place: link.place, number }) as const
  /** The code of this window. It ties an issue to an improvement and decides nothing. */
  const itself = (link: Link): Who => ({ kind: "factory", id: link.tracker, name: name(link) })

  type Of = Pick<Row, "number" | "improvement">
  /** The improvement on top of all that this issue is part of. Asked each time, because people join and take apart. */
  const numberOf = (link: Link, row: Of): number | null => (row.improvement === null ? null : (loop.find(link.project, factOf(link, row.number)) ?? row.improvement))
  function rootOf(link: Link, row: Of): Improvement | null {
    const number = numberOf(link, row)
    let found: Improvement | null = number === null ? null : loop.get(number)
    for (let step = 0; found?.into != null && step < 100; step++) found = loop.get(found.into)
    return found
  }

  /** Null: the list is full. It is kept here and brought again. */
  function put(link: Link, issue: TrackerIssue, more: Pick<Report, "delivery" | "rewritten" | "at"> = {}): number | null {
    const report: Report = {
      // Seen when it was written there and not when it came in here: an issue of five years ago is not news.
      at: issue.created,
      project: link.project, source: "github", key: `${link.place}#${issue.number}`, facts: [factOf(link, issue.number)], kind: issue.kind ?? "wish", severity: null, title: issue.title, text: issue.text, version: null,
      by: { kind: "outside", id: `${link.tracker}:${issue.by.name}`, name: issue.by.name }, ...more,
    }
    let number: number | null = null
    // One issue that the list cannot take must not keep all the others out.
    try { number = loop.put(report).number } catch (error) { if (!codeIn(error)) throw error }
    if (number !== null && !loop.get(number)?.issue) tie(link, number, issue)
    return number
  }
  /** Whether the issue still stands open there, for the list: one that does is not put away because nobody repeats it. */
  function stood(link: Link, number: number, issue: TrackerIssue): void {
    const is = loop.get(number)?.issue
    if (is && is.place === link.place && is.number === issue.number && (is.closed === true) === issue.open) loop.link(number, { tracker: is.tracker, place: is.place, number: is.number, url: is.url, ...(issue.open ? {} : { closed: true }) }, itself(link))
  }
  /** The list can refuse it, because the improvement has to stay here or has another issue. The issue is there all the same. */
  function tie(link: Link, number: number, issue: TrackerIssue): void {
    try { loop.link(number, { tracker: link.tracker, place: link.place, number: issue.number, url: issue.url }, itself(link)) } catch (error) { if (!codeIn(error)) throw error }
  }

  /** What has to be asked before anything is written: who closed it, and whether an issue with our mark is really ours. */
  async function ask(link: Link, tracker: Tracker, issue: TrackerIssue): Promise<Seen> {
    const row = store.row(link, issue.number), mark = row ? null : MARKED.exec(issue.text)?.[0]
    // A mark can be copied by whoever reads the issue. The name of the account cannot.
    const mine = mark && issue.by.name === (await tracker.self()).name ? store.byMark(link, mark) : null
    const turn = row && row.improvement !== null && (row.open === 1) !== issue.open ? await tracker.turn(issue) : null
    return { issue, mine, turn, who: turn && !turn.program && turn.by ? await whose(link, tracker, turn.by) : null }
  }
  /** The key says itself whose account it is: that of the person who connected it. For other accounts somebody has to have said so. */
  async function whose(link: Link, tracker: Tracker, account: string): Promise<Seen["who"]> {
    const self = await tracker.self(), found = self.person && self.name === account ? { id: link.by_id, name: link.by_name } : person(link.tracker, account)
    return found && { kind: "person", ...found, through: name(link) }
  }

  const basic = (issue: TrackerIssue) => ({ url: issue.url, open: issue.open ? 1 : 0, words: sha256(JSON.stringify([issue.title, issue.text])).slice(0, 32), looked: now(), due: 0 }) as const
  const fresh = (link: Link, issue: TrackerIssue): Row =>
    ({ place: link.place, number: issue.number, project: link.project, improvement: null, ours: 0, remark: null, said: null, closed_with: null, closed_ours: 0, stopped: null, over: 0, note: null, wants: null, wants_by: null, ...basic(issue) })

  /** An issue that we wrote is there, whether its answer came or it was found later. It is no report of anybody. Belongs into a transaction. */
  function stands(link: Link, out: Out, issue: TrackerIssue): void {
    // It came so late that it was given up and written again. The second one counts, and this one is left alone.
    const late = out.state === "there" && out.issue !== issue.number
    store.putRow({ ...fresh(link, issue), improvement: out.improvement, ours: 1, stopped: late ? "The same improvement has another issue already." : null })
    if (late) return
    store.setOut(out.id, { state: "there", issue: issue.number, ended: now(), url: issue.url, why: "" })
    tie(link, out.improvement, issue)
  }

  /** Belongs into a transaction, together with the place in the list up to which was read. */
  function take(link: Link, { issue, turn, mine, who }: Seen): void {
    const row = store.row(link, issue.number), base = basic(issue)
    if (!row) {
      if (mine) stands(link, mine, issue)
      // What was closed before anybody here knew of it is over.
      else if (issue.open) store.putRow({ ...fresh(link, issue), improvement: put(link, issue) })
      return
    }
    // Whether our own closing arrived is not known yet, so this may be it. It is settled first, and then this issue is looked at again.
    if ((row.open === 1) !== issue.open && store.unknown(link).some(out => out.issue === issue.number && (out.what === "close" || out.what === "open"))) return store.setRow(row, { due: 1, looked: now() })
    const to: Partial<Row> = { ...base }
    if (row.improvement === null) {
      if (issue.open) to.improvement = put(link, issue)
    } else {
      // What a person writes there is right there, and the work goes by it.
      if (base.words !== row.words && row.ours === 0) put(link, issue, { rewritten: true })
      if ((row.open === 1) !== issue.open) { stood(link, row.improvement, issue); Object.assign(to, { closed_ours: 0 }, turned(link, row, issue, turn, who)) }
    }
    store.setRow(row, to)
    if (to.wants) follow(link, { ...row, ...to })
  }

  function turned(link: Link, row: Row, issue: TrackerIssue, turn: Turn, who: Seen["who"]): Pick<Row, "wants" | "wants_by" | "note"> {
    const none = { wants: null, wants_by: null, note: null }
    if (!turn || turn.open !== issue.open) return none
    if (who) return { ...none, wants: issue.open ? "open" : (issue.reason ?? "done"), wants_by: JSON.stringify(who) }
    // Somebody says that it is still there. That is the same report once more, and opens nothing by itself.
    if (issue.open && !turn.program) put(link, issue, { delivery: `again:${link.place}#${row.number}:${turn.at}`, at: turn.at })
    return { ...none, note: `Somebody ${issue.open ? "opened it again" : "closed it"} on ${name(link)}, with an account that belongs to nobody here. That changes nothing in the factory.` }
  }

  /** Takes over what a person decided there. While the list cannot do it, because a goal is on it, it is tried again. */
  function follow(link: Link, row: Row): void {
    const found = rootOf(link, row), by = JSON.parse(row.wants_by ?? "null") as Who | null, over = () => store.setRow(row, { wants: null, wants_by: null })
    // One issue of several does not decide for all of them.
    if (!found || !row.wants || !by || (found.issue && found.issue.number !== row.number)) return over()
    try {
      const says = `It was ${row.wants === "open" ? "opened again" : row.wants === "done" ? "closed as completed" : "closed as not planned"} on ${name(link)}.`, open = ["new", "ready", "working"].includes(found.state)
      // "Completed" is what a person says, and also what happens when a change with "fixes #12" is merged there. It is no proof, so it is watched.
      if (row.wants === "done") { if (open) loop.repaired(found.number, { how: "said", note: says, revision: null }, by) }
      else if (row.wants === "dropped") { if (open) loop.decline(found.number, says, by) }
      else if (found.state === "watching") loop.back(found.number, says, by, AGAIN)
      else if (["better", "declined", "quiet"].includes(found.state)) loop.open(found.number, says, by, AGAIN)
      over()
    } catch (error) {
      if (codeIn(error) === "not-now") return
      over()
      if (!codeIn(error)) throw error
    }
  }

  return { ask, take, follow, stands, numberOf, rootOf }
}
export type Take = ReturnType<typeof createTake>
