// Texts out: one comment of ours under each issue, changed in place; closing with proof; a new issue for an improvement. Everything is written down
// before it is sent, and what got no answer is looked for before anything is sent again. So the worst that a lost line can do is to make it late.

import { APART_MS, DAY, ISSUES_A_DAY, LOOK_AFTER_MS, WRITES_A_PASS, WRITES_AN_HOUR } from "./numbers"
import type { GitHubStore, Link, Out, Row, What } from "./github-store"
import type { Take } from "./github-take"
import { type Tracker, type TrackerIssue, type TrackerKind, troubleIn } from "./github-tracker"
import { issueText, markOf, remarkText, sameText, type Written } from "./github-words"
import type { Loop } from "./loop"
import type { Improvement } from "./types"

export type Coming = { improvement: number; issue: number | null; title: string; text: string }
export type Staying = { improvement: number; why: string }

/** Nothing may be written there now, and that is no fault. `reads`: whether there still is something to read. */
export class Stop extends Error {
  constructor(message: string, readonly reads: boolean) { super(message) }
}

export function createGive({ store, loop, take, now, pause, kindOf }: { store: GitHubStore; loop: Loop; take: Take; now: () => number; pause: (ms: number) => Promise<void>; kindOf: (link: Link) => TrackerKind }) {
  // ── What there is to say ───────────────────────────────────────────────────

  type Wanted = { row: Row; root: Improvement; written: Written; /** What the proof is bound to, when the issue may be closed with it. */ proof: string | null }
  function wantedFor(link: Link, row: Row, root = take.rootOf(link, row)): Wanted | null {
    if (!root) return null
    const text = loop.textFor(root.number, { public: link.public === 1 }), other = root.issue
    const change = text.ok && text.mayClose && text.revision ? kindOf(link).changeUrl(link, text.revision) : null
    return {
      row, root, written: remarkText(text, { mark: markOf("remark", link.salt, row.number), with_: other && other.place === link.place && other.number !== row.number ? other.number : null, change }),
      proof: text.ok && text.mayClose ? (text.revision ?? String(root.proof?.at ?? "")) || null : null,
    }
  }
  /** A comment that is not there yet, or says something else by now. Nobody is written to only to hear that nothing happened. */
  const needsSaying = ({ row, root, written }: Wanted): boolean => (row.remark !== null || (row.open === 1 && !["new", "quiet", ...(row.ours ? ["ready"] : [])].includes(root.state))) && (!written.ok || row.said === null || !sameText(row.said, written.text))
  /** Closed only with proof on the main branch, and once for each proof. Opened again only when we closed it and it came back. */
  const needsTurn = ({ row, root, written, proof }: Wanted): boolean =>
    written.ok && row.said !== null && sameText(row.said, written.text) && (row.open === 1 ? proof !== null && row.closed_with !== proof : row.closed_ours === 1 && proof === null && ["new", "ready", "working"].includes(root.state))

  /**
   * Issues that need nothing, by what they and their improvement were when that was found out. There can be hundreds of them, and this is asked
   * every half minute, so only what changed since is looked at again. Forgotten when the service starts, which costs one longer look.
   */
  const calm = new Map<string, string>()
  function needs(link: Link): { coming: Wanted[]; turns: Wanted[]; staying: Staying[] } {
    const coming: Wanted[] = [], turns: Wanted[] = [], staying: Staying[] = [], roots = new Map<number, Improvement>()
    for (let after: number | undefined, more = true; more; ) {
      const { items, next } = loop.list({ project: link.project, limit: 500, ...(after === undefined ? {} : { after }) })
      for (const root of items) for (const number of [root.number, ...root.parts]) roots.set(number, root)
      more = next !== null; after = next ?? undefined
    }
    for (const row of store.rows(link, "improvement IS NOT NULL AND stopped IS NULL AND (open = 1 OR remark IS NOT NULL)")) {
      const root = roots.get(take.numberOf(link, row)!), name = `${link.project} ${link.place} ${row.number}`
      if (!root) continue
      // Everything that a text is made of. Not the version of the improvement: its proof reaches the main branch without a new one.
      const now_ = JSON.stringify([root.number, root.title, root.sentence, root.state, root.stays, root.proof, root.issue, link.public, link.url, row.open, row.remark, row.closed_with, row.closed_ours])
      if (calm.get(name) === now_) continue
      const wanted = wantedFor(link, row, root)!
      if (needsSaying(wanted)) { if (wanted.written.ok) coming.push(wanted); else staying.push({ improvement: root.number, why: wanted.written.why }) }
      else if (needsTurn(wanted)) turns.push(wanted)
      else calm.set(name, now_)
    }
    return { coming, turns, staying }
  }
  type New = { of: Improvement; written: Extract<Written, { ok: true }>; mark: string }
  const fresh = (link: Link, of: Improvement): { written: Written; mark: string } => { const mark = markOf("improvement", link.salt, of.number); return { written: issueText(loop.textFor(of.number, { public: link.public === 1 }), mark), mark } }
  /**
   * Improvements that nobody outside knows of, in the order of the list. How the team works stays here: it says nothing to anybody else. `most`: so many
   * are enough. `all`: what the switch would let out, and not only what a person asked for one by one.
   */
  function issues(link: Link, most = Infinity, every = true): { coming: New[]; staying: Staying[] } {
    const coming: New[] = [], staying: Staying[] = []
    const known = new Set([...store.unknown(link).filter(({ what }) => what === "issue").map(({ improvement }) => improvement), ...store.rows(link, "improvement IS NOT NULL").map(({ improvement }) => improvement)])
    // What a person asked for comes first.
    const asked = store.asked(link).flatMap(number => loop.get(number) ?? []), rest = every ? loop.list({ project: link.project, states: ["ready", "working"], limit: 500 }).items.filter(({ number }) => !asked.some(one => one.number === number)) : []
    for (const of of [...asked, ...rest]) {
      if (coming.length >= most) break
      if (of.issue || of.about === "team" || [of.number, ...of.parts].some(number => known.has(number))) continue
      const { written, mark } = fresh(link, of)
      if (written.ok) coming.push({ of, written, mark })
      else staying.push({ improvement: of.number, why: written.why })
    }
    return { coming, staying }
  }

  // ── Sending ────────────────────────────────────────────────────────────────

  /** When the last text left, for any project: they all go to the same place, most of them with the same account. */
  let last = 0
  const left = (link: Link): number => WRITES_AN_HOUR - store.sentSince(link, now() - 3_600_000)

  /** `work` sends it and gives back what to write down once it is there. */
  async function send(link: Link, out: Pick<Out, "improvement" | "issue" | "what" | "title" | "text" | "mark">, work: () => Promise<(id: number) => void>): Promise<void> {
    const id = store.send({ ...out, project: link.project, place: link.place, at: now() })
    let done: (id: number) => void
    try { done = await work().finally(() => { last = now() }) } catch (error) {
      const found = troubleIn(error)
      // An answer that makes no sense says nothing about what was done. It counts as lost.
      if (found && found.problem !== "lost" && found.problem !== "invalid") store.setOut(id, { state: "refused", ended: now(), why: found.message })
      throw error
    }
    store.together(() => { store.setOut(id, { state: "there", ended: now() }); done(id) })
  }

  /** Looks for everything that got no answer. Until that is settled, nothing more is written for the same issue or improvement. */
  async function settle(link: Link, tracker: Tracker): Promise<void> {
    for (const out of store.unknown(link)) {
      if (out.at + LOOK_AFTER_MS > now()) continue
      const end = (state: "there" | "never", more: () => void = () => {}, url = "") => store.together(() => { store.setOut(out.id, { state, ended: now(), url, why: state === "never" ? "It got no answer, and it is not there." : "" }); more() })
      if (out.what === "issue") {
        const found = await tracker.findIssue(out.mark, out.at)
        found ? store.together(() => take.stands(link, out, found)) : end("never")
        continue
      }
      const row = store.row(link, out.issue!)
      if (!row) { end("never"); continue }
      const issue = await tracker.issue(row.number)
      if ("gone" in issue) { end("never", () => leave(row, issue.gone)); continue }
      if (out.what === "remark") {
        const found = await tracker.findRemark(row.number, out.mark, out.at)
        // `said` is what we sent and not what stands there: if somebody changed it since, that shows at the next look.
        found ? end("there", () => store.setRow(row, { remark: found.id, said: out.text }), found.url) : end("never")
      } else if (out.what === "change") {
        const found = row.remark && (await tracker.remark(row.remark))
        found && sameText(found.text, out.text) ? end("there", () => store.setRow(row, { said: out.text }), found.url) : end("never")
      } else if (issue.open === (out.what === "open")) end("there", () => turnedByUs(row, issue, out.mark), issue.url)
      else end("never")
    }
  }
  const busy = (link: Link, number: number): boolean => store.unknown(link).some(({ issue }) => issue === number)
  /** `with_`: the proof with which it was closed. */
  const turnedByUs = (row: Row, issue: TrackerIssue, with_: string) => store.setRow(row, { open: issue.open ? 1 : 0, closed_with: with_ || null, closed_ours: issue.open ? 0 : 1 })

  const GONE = { moved: "The issue was moved to another repository. Nothing is written there.", deleted: "The issue was deleted.", hidden: "The issue is not there any more, or the key may not see it." }
  const leave = (row: Row, gone: keyof typeof GONE) => store.setRow(row, { stopped: GONE[gone], due: 0, looked: now() })

  /** Whether there is anything to write that may go now. Asks nobody outside. */
  function due(link: Link): boolean {
    if (left(link) <= 0) return false
    if (link.remarks) { const { coming, turns } = needs(link); if ([...coming, ...turns].some(({ row }) => !busy(link, row.number))) return true }
    return (link.issues === 1 || store.asked(link).length > 0) && store.sentSince(link, now() - DAY, "issue") < ISSUES_A_DAY && issues(link, 1, link.issues === 1).coming.length > 0
  }

  /** Writes what there is to write. `check`: looks at the place again, and throws a Stop when nothing may go there. */
  async function write(link: Link, tracker: Tracker, check: () => Promise<unknown>): Promise<void> {
    let sent = 0
    /** Before every single text: settings there change without telling us, a person can switch it off meanwhile, and an hour has only so many. */
    const turn = async (which: "remarks" | "issues"): Promise<Link | null> => {
      if (sent >= WRITES_A_PASS || left(link) <= 0) return null
      sent++
      if (last + APART_MS > now()) await pause(last + APART_MS - now())
      await check()
      const present = store.link(link.project)
      return present?.place === link.place && (present[which] || (which === "issues" && store.asked(present).length)) ? present : null
    }

    if (link.remarks) for (const which of ["coming", "turns"] as const) for (const { row: { number } } of needs(link)[which]) {
      if (busy(link, number)) continue
      const present = await turn("remarks")
      if (!present) return
      // Read again: the place may be public since a moment ago, and the improvement may have moved on.
      const wanted = wantedFor(present, store.row(link, number)!)
      if (!wanted || wanted.row.stopped !== null) continue
      if (which === "coming" && needsSaying(wanted) && wanted.written.ok) await say(present, tracker, wanted.row, wanted.written.text, wanted.root.number)
      if (which === "turns" && needsTurn(wanted)) await close(present, tracker, wanted)
    }
    for (const { of } of issues(link, ISSUES_A_DAY, link.issues === 1).coming) {
      if (store.sentSince(link, now() - DAY, "issue") >= ISSUES_A_DAY) return
      const present = await turn("issues")
      if (!present) return
      const again = issues(present, Infinity, present.issues === 1).coming.find(item => item.of.number === of.number)
      if (again) await send(present, { improvement: of.number, issue: null, what: "issue", title: again.written.title, text: again.written.text, mark: again.mark }, async () => {
        const issue = await tracker.addIssue(again.written.title, again.written.text)
        return id => { store.askNoMore(present, of.number); take.stands(present, { ...store.out(id)!, state: "sent" }, issue) }
      })
    }
  }

  /** Writes or changes our one comment. */
  async function say(link: Link, tracker: Tracker, row: Row, text: string, improvement: number): Promise<void> {
    const issue = await tracker.issue(row.number)
    if ("gone" in issue) return leave(row, issue.gone)
    if (issue.open !== (row.open === 1)) {
      differs(link, row, issue)
      // Nobody reads a first comment under something that is over.
      if (row.remark === null && !issue.open) return
    }
    const out = { improvement, issue: row.number, title: "", text, mark: markOf("remark", link.salt, row.number) }
    if (row.remark === null) {
      if (issue.locked) return store.setRow(row, { stopped: "Nobody may write under this issue: it is locked." })
      return onlyThis(row, false, () => send(link, { ...out, what: "remark" }, async () => { const { id, url } = await tracker.addRemark(row.number, text); return sent => { store.setRow(row, { remark: id, said: text }); store.setOut(sent, { url }) } }))
    }
    const there = await tracker.remark(row.remark)
    if (!there) return store.setRow(row, { stopped: "Somebody removed our comment, so no other one is written." })
    // Ours, but not as we left it. What somebody else wrote is not overwritten.
    if (!sameText(there.text, row.said ?? "") && !sameText(there.text, text) && row.over === 0) return store.setRow(row, { stopped: "Somebody changed our comment, so it is left as it is." })
    if (sameText(there.text, text)) return store.setRow(row, { said: text })
    return onlyThis(row, issue.locked, () => send(link, { ...out, what: "change" }, async () => { const { url } = await tracker.changeRemark(row.remark!, text); return sent => { store.setRow(row, { said: text, over: 0 }); store.setOut(sent, { url }) } }))
  }

  async function close(link: Link, tracker: Tracker, { row, proof, root }: Wanted): Promise<void> {
    const issue = await tracker.issue(row.number), open = row.open === 0, what: What = open ? "open" : "close"
    if ("gone" in issue) return leave(row, issue.gone)
    // Somebody was there first. Whoever reads the changes sees who, and takes it over.
    if (issue.open !== (row.open === 1)) return differs(link, row, issue)
    try {
      await send(link, { improvement: root.number, issue: row.number, what, title: "", text: "", mark: proof ?? "" }, async () => { const after = await tracker.setOpen(row.number, open); return () => turnedByUs(row, after, proof ?? "") })
    } catch (error) {
      // To write comments and to close what others wrote are two rights. Without the second one the comment says it, and the issue stays as it is.
      if (troubleIn(error)?.status !== 403) throw error
      store.setRow(row, { closed_with: proof, closed_ours: 0 })
    }
  }

  /** Somebody opened or closed it. While issues come in, who it was is asked and taken over at the next reading. Else it is only seen. */
  function differs(link: Link, row: Row, issue: TrackerIssue): void {
    if (!link.reads) return store.setRow(row, { open: issue.open ? 1 : 0, closed_ours: 0 })
    store.setRow(row, { due: 1 })
    if (link.read_fails === 0) store.setLink(link, { read_next: now() })
  }

  /** A refusal of this one issue ends nothing for the others. GitHub answers in the same way when the key may not write at all, so it goes by `locked`. */
  async function onlyThis(row: Row, locked: boolean, work: () => Promise<void>): Promise<void> {
    try { await work() } catch (error) {
      const found = troubleIn(error)
      if (!found || !(found.problem === "refused" || found.problem === "missing" || (locked && found.problem === "auth"))) throw error
      store.setRow(row, { stopped: `GitHub did not take our comment: ${found.message}` })
    }
  }

  return { needs, issues, fresh, left, due, settle, write, leave }
}
