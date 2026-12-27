// One branch and one pull request per task. Every step can be repeated: what is
// about to be sent is written down first, and after a lost answer or a restart
// the forge is asked what really happened before anything is sent again.

import type { Database } from "bun:sqlite"
import type { DecisionClass, Id, Millis } from "../contract"
import { commitId, taskName } from "../git/repository"
import { BRANCHES, ForgeError, MARK, OWN_CHECK, type Forge, type Pull } from "./forge"
import { decideMerge, type Approval, type MergePolicy } from "./policy"
import type { Remote } from "./remote"
import { sha256 } from "../text"
import { redact } from "../secrets"
import { type Scanner, type ScanResult } from "./scan"
import { pullTitle, walkthrough, type ChangeFacts } from "./walkthrough"

/** Something stands in the way. `retryAt` is set when it can pass by itself, `needs` when only a person can settle it. */
export type Problem = { why: string; retryAt: Millis | null; needs: DecisionClass | null }

export type Change = {
  task: Id
  branch: string
  /** What the pull request merges into: the base branch, or the branch of the unmerged task it builds on. */
  base: string
  head: string
  number: number | null
  url: string
  state: "local" | "draft" | "open" | "merged" | "closed"
  /** Why the merge has not happened yet, or what was last done. */
  note: string
  problem: Problem | null
  updated: Millis
}

export type PublisherOptions = {
  db: Database
  forge: Forge
  remote: Remote
  scanner: Scanner
  /** Branch on the forge that finished work goes into. */
  base: string
  /** What the owner agreed to when connecting. Code is never sent to another repository, or to one that became public. */
  binding: { id: string; private: boolean }
  policy: MergePolicy
  now: () => Millis
}

export interface Publisher {
  /** Pushes the task's commits and opens or updates its draft pull request. Problems are in the result, not thrown. */
  publish(facts: ChangeFacts): Promise<Change>
  /** Looks at the pull request again and merges it when the policy allows. */
  settle(task: Id, approvals: Approval[]): Promise<Change>
  /** Posts a comment once per key. Throws when it could not be posted; asking again is safe. */
  say(task: Id, key: string, text: string): Promise<void>
  change(task: Id): Change | null
}

type Row = { task: string; branch: string; base: string; head: string; number: number | null; url: string; state: Change["state"]; note: string; why: string | null; retry_at: number | null; needs: string | null; gate: number; since: number; updated: number }

const MINUTE = 60_000
const digest = (...parts: string[]) => sha256(JSON.stringify(parts)).slice(0, 32)

class Blocked extends Error {
  constructor(message: string, readonly needs: DecisionClass | null = null, readonly retry = false) {
    super(message)
  }
}

export function createPublisher(o: PublisherOptions): Publisher {
  const { db, forge, remote } = o
  db.run(`CREATE TABLE IF NOT EXISTS change (task TEXT PRIMARY KEY, branch TEXT NOT NULL, base TEXT NOT NULL, head TEXT NOT NULL, number INTEGER, url TEXT NOT NULL, state TEXT NOT NULL,
    note TEXT NOT NULL, why TEXT, retry_at INTEGER, needs TEXT, gate INTEGER NOT NULL, since INTEGER NOT NULL, updated INTEGER NOT NULL)`)
  db.run("CREATE TABLE IF NOT EXISTS operation (id TEXT PRIMARY KEY, task TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('sent', 'confirmed', 'failed')), result TEXT NOT NULL, at INTEGER NOT NULL)")

  db.run("CREATE TABLE IF NOT EXISTS merged (head TEXT PRIMARY KEY)")

  const row = (task: Id) => db.query("SELECT * FROM change WHERE task = ?").get(task) as Row | null
  const save = (task: Id, change: Partial<Row>) => {
    const fields = { ...change, updated: o.now() }
    db.query(`UPDATE change SET ${Object.keys(fields).map((key) => `${key} = ?`).join(", ")} WHERE task = ?`).run(...Object.values(fields), task)
  }
  const show = (r: Row): Change => ({
    task: r.task, branch: r.branch, base: r.base, head: r.head, number: r.number, url: r.url, state: r.state, note: r.note, updated: r.updated,
    problem: r.why === null ? null : { why: r.why, retryAt: r.retry_at, needs: r.needs as DecisionClass | null },
  })

  /**
   * Sends one change to the forge at most once. An operation found as "sent"
   * has an unknown end, so `find` looks for its result before it is sent again.
   */
  async function once(task: Id, kind: string, target: string, find: () => Promise<string | null>, send: () => Promise<string>): Promise<string> {
    const id = digest(task, kind, target)
    const known = db.query("SELECT state, result FROM operation WHERE id = ?").get(id) as { state: string; result: string } | null
    if (known?.state === "confirmed") return known.result
    const finish = (state: "confirmed" | "failed", result: string) => {
      db.query("UPDATE operation SET state = ?, result = ?, at = ? WHERE id = ?").run(state, result, o.now(), id)
      return result
    }
    if (known?.state === "sent") {
      const found = await find()
      if (found !== null) return finish("confirmed", found)
    }
    db.query("INSERT INTO operation VALUES (?, ?, ?, ?, 'sent', '', ?) ON CONFLICT (id) DO UPDATE SET state = 'sent', at = excluded.at").run(id, task, kind, target, o.now())
    try {
      return finish("confirmed", await send())
    } catch (error) {
      if (!(error instanceof ForgeError)) throw error
      // "Refused" can also mean that an earlier, lost request already did it.
      if (error.problem === "lost" || error.problem === "refused") {
        const found = await find()
        if (found !== null) return finish("confirmed", found)
      }
      if (error.problem !== "lost") finish("failed", error.message)
      throw error
    }
  }

  /** Sets something that can be sent twice without harm, and skips it when the forge already has exactly this. */
  async function latest(task: Id, kind: string, target: string, send: () => Promise<void>) {
    const id = digest(task, kind)
    const known = db.query("SELECT target, state FROM operation WHERE id = ?").get(id) as { target: string; state: string } | null
    if (known?.target === target && known.state === "confirmed") return
    db.query("INSERT OR REPLACE INTO operation VALUES (?, ?, ?, ?, 'sent', '', ?)").run(id, task, kind, target, o.now())
    await send()
    db.query("UPDATE operation SET state = 'confirmed', at = ? WHERE id = ?").run(o.now(), id)
  }

  // One writer. Two calls at the same time would both see "not there yet".
  let line: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = line.then(work)
    line = mine.catch(() => {})
    return mine
  }

  /** Runs a step and turns what went wrong into a plain problem on the change. */
  async function step(task: Id, work: () => Promise<void>): Promise<Change> {
    try {
      await work()
      save(task, { why: null, retry_at: null, needs: null })
    } catch (error) {
      if (error instanceof Blocked) save(task, { why: error.message, retry_at: error.retry ? o.now() + MINUTE : null, needs: error.needs })
      else if (error instanceof ForgeError) {
        const passing = ["rate", "unreachable", "lost", "moved"].includes(error.problem)
        save(task, { why: redact(error.message), retry_at: passing ? (error.retryAt ?? o.now() + MINUTE) : null, needs: null })
      } else throw error
    }
    return show(row(task)!)
  }

  /** Asked before anything is sent, every time: settings on the forge change without telling us. */
  async function checkBinding() {
    const facts = await forge.repository()
    if (facts.id !== o.binding.id) throw new Blocked("The address now leads to another repository than the one that was connected. Nothing is sent.", "data_policy")
    if (o.binding.private && !facts.private) throw new Blocked("The repository was private when it was connected and is public now. Nothing is sent.", "data_policy")
    if (facts.archived) throw new Blocked("The repository is archived, so nothing can be changed there.")
    if (!facts.canPush) throw new Blocked("The credential may not push to this repository.")
  }

  /** Commits that pull requests brought into the base branch. This machine may not have the merge commits themselves. */
  const mergedHeads = () => (db.query("SELECT head FROM merged").all() as { head: string }[]).map((r) => r.head)
  const markMerged = (head: string) => void db.query("INSERT OR IGNORE INTO merged VALUES (?)").run(head)

  /** The base branch when it holds everything this work started from, else the open pull request it builds on. */
  async function chooseBase(facts: ChangeFacts, baseHead: string): Promise<string> {
    if (!(await remote.outgoing(facts.parent, [baseHead, ...mergedHeads()])).length) return o.base
    const under = db.query("SELECT branch FROM change WHERE head = ? AND task <> ? AND number IS NOT NULL AND state IN ('draft', 'open')").get(facts.parent, facts.task.id) as { branch: string } | null
    if (under) return under.branch
    throw new Blocked(`This work builds on ${facts.parent.slice(0, 10)}, which is not in ${o.base} on the forge yet.`, null, true)
  }

  async function refuseSecrets(where: string, scan: () => Promise<ScanResult>) {
    let result
    try {
      result = await scan()
    } catch (error) {
      throw new Blocked(`Nothing is sent: ${where} could not be checked for secrets. ${redact(error instanceof Error ? error.message : "")}`.trim())
    }
    if (result.ok) return
    const places = result.findings.slice(0, 5).map((f) => `${f.rule} in ${f.file}${f.line ? ` line ${f.line}` : ""}${f.commit ? ` (commit ${f.commit.slice(0, 10)})` : ""}`)
    throw new Blocked(`Nothing is sent: there seems to be a secret in ${where}: ${places.join("; ")}${result.findings.length > 5 ? `; and ${result.findings.length - 5} more` : ""}.`)
  }

  const record = (task: Id, pull: Pull) => {
    save(task, { number: pull.number, url: pull.url, base: pull.base, state: pull.state === "open" ? (pull.draft ? "draft" : "open") : pull.state })
    if (pull.state === "merged" && pull.base === o.base) markMerged(pull.head)
  }

  return {
    change: (task) => {
      const found = row(task)
      return found && show(found)
    },

    publish: (facts) =>
      inTurn(async () => {
        const task = taskName(facts.task.id)
        const head = commitId(facts.head)
        commitId(facts.parent)
        const branch = `${BRANCHES}${task}`
        db.query("INSERT INTO change VALUES (?, ?, ?, ?, NULL, '', 'local', '', NULL, NULL, NULL, 0, ?, ?) ON CONFLICT (task) DO NOTHING").run(task, branch, o.base, head, o.now(), o.now())
        return step(task, async () => {
          await checkBinding()
          const branches = await remote.branches()
          const baseHead = branches.get(o.base)
          if (!baseHead) throw new Blocked(`The branch ${o.base} does not exist on the forge yet.`)
          const base = await chooseBase(facts, baseHead)
          const own = await remote.outgoing(head, [facts.parent])
          if (!own.length) throw new Blocked("There are no commits to publish.")
          const foreign = own.filter((commit) => commit.task !== task)
          if (foreign.length) throw new Blocked(`The commits of this task include ${foreign.length} that belong to other work, starting with ${foreign[0]!.commit.slice(0, 10)}.`)

          await refuseSecrets("the outgoing commits", () => remote.local([...branches.values(), ...mergedHeads()]).then((known) => o.scanner.commits(head, known)))
          const title = pullTitle(facts)
          const body = walkthrough(facts)
          await refuseSecrets("the text of the pull request", () => o.scanner.text(`${title}\n${body}`))

          let pull = await forge.findPull(branch)
          if (pull?.state === "closed") {
            record(task, pull)
            throw new Blocked("The pull request was closed by hand, so it is left alone.")
          }
          if (pull?.state === "merged" && pull.head === head) return record(task, pull)

          // The branch may be where any earlier push of ours left it, including one that never got its answer.
          const there = branches.get(branch) ?? null
          const pushed = (commit: string) => db.query("SELECT 1 FROM operation WHERE task = ? AND kind = 'push' AND target = ?").get(task, commit)
          if (there !== head) {
            const taken = new Blocked(`Someone else changed the branch ${branch} on the forge, so it is left alone.`)
            if (there && !pushed(there)) throw taken
            db.query("INSERT OR REPLACE INTO operation VALUES (?, ?, 'push', ?, 'sent', '', ?)").run(digest(task, "push", head), task, head, o.now())
            if (!(await remote.push(head, branch, there))) throw taken
            db.query("UPDATE operation SET state = 'confirmed', at = ? WHERE id = ?").run(o.now(), digest(task, "push", head))
          }
          const gate = facts.gate?.commit === head ? facts.gate : null
          const fresh = there !== head || row(task)!.head !== head
          // New work after a merge is not merged. It is only here until it has its own pull request.
          save(task, { head, gate: gate?.passed ? 1 : 0, ...(pull?.state === "open" ? {} : { state: "local" }), ...(fresh ? { since: o.now() } : {}) })

          if (!pull || pull.state === "merged") {
            const before = pull?.number ?? 0
            const newer = async () => {
              const found = await forge.findPull(branch)
              return found && found.state === "open" && found.number !== before ? String(found.number) : null
            }
            const number = await once(task, "open", `${head}:${before}`, newer, async () => String((await forge.openPull({ branch, base, title, body })).number))
            pull = await forge.pull(Number(number))
          }
          const { number } = pull
          record(task, pull)
          await latest(task, "describe", `${number}:${base}:${digest(title, body)}`, async () => record(task, await forge.updatePull(number, { title, body, base })))

          const state = !gate ? "pending" : gate.passed ? "passing" : "failing"
          const description = !gate ? "The gate has not run on this commit." : `${gate.passed ? "Passed" : "Failed"} in attempt ${gate.attempt}.`
          await latest(task, "status", `${head}:${state}:${description}`, () => forge.setStatus(head, { context: `${OWN_CHECK}gate`, state, description, url: "" }))
          save(task, { note: "Published." })
        })
      }),

    settle: (task, approvals) =>
      inTurn(async () => {
        const start = row(task)
        if (!start?.number) throw new Error(`${task} has no pull request yet.`)
        const number = start.number
        return step(task, async () => {
          let pull = await forge.pull(number)
          record(task, pull)
          if (pull.state !== "open") return save(task, { note: pull.state === "merged" ? "Merged." : "Closed by hand." })
          await checkBinding()
          if (pull.base !== o.base && db.query("SELECT 1 FROM change WHERE branch = ? AND state = 'merged'").get(pull.base)) {
            pull = await forge.updatePull(number, { base: o.base })
            record(task, pull)
          }
          const [checks, reviews, threads, self] = await Promise.all([forge.checks(start.head), forge.reviews(number), forge.threads(number), forge.whoami()])
          const decision = decideMerge(o.policy, {
            pull, checks, reviews, threads, approvals, head: start.head, gatePassed: start.gate === 1, base: o.base, self: self.login, since: start.since, now: o.now(),
          })
          save(task, { note: decision.why })
          if (decision.ready && pull.draft) {
            // Leaving draft can start new checks, so the wait for checks begins again before anyone is asked or anything
            // is merged. Written first, because the answer to the next request can get lost.
            save(task, { since: o.now(), note: "Taken out of draft. Waiting for checks to finish." })
            await forge.markReady(number)
            return save(task, { state: "open" })
          }
          if (decision.needs) throw new Blocked(decision.why, decision.needs)
          if (!decision.merge) return
          const merged = async () => {
            const now = await forge.pull(number)
            return now.state === "merged" ? (now.mergeCommit ?? "merged") : null
          }
          await once(task, "merge", start.head, merged, async () => (await forge.merge(number, { expectedHead: start.head, title: `Merge ${task}` })).commit)
          markMerged(start.head)
          save(task, { state: "merged", note: "Merged." })
        })
      }),

    say: (task, key, text) =>
      inTurn(async () => {
        const change = row(task)
        if (!change?.number) throw new Error(`${task} has no pull request yet.`)
        const number = change.number
        const mark = `<!-- daychain:${digest(task, "comment", key)} -->`
        const body = `${MARK}\n${mark}\n${redact(text)}`
        const scan = await o.scanner.text(body)
        if (!scan.ok) throw new Error("The comment contains what looks like a secret, so it was not posted.")
        const self = await forge.whoami()
        const find = async () => (await forge.comments(number)).find((comment) => comment.author === self.login && comment.body.includes(mark))?.id ?? null
        await once(task, "comment", key, find, async () => (await forge.comment(number, body)).id)
      }),
  }
}
