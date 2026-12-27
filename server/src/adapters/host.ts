// Adapter for the Daychain project host.
// It reads the host's SQLite database (opened read-only) and the task files in the repository,
// and asks the host's Unix socket for its state at most every 30 seconds. The only writes are
// the actions in act(). When the socket is down the database still gives the whole picture.

import { Database } from "bun:sqlite"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import type { AttemptOutcome, EngineState, Id, Millis, Spend } from "../protocol"
import type { EngineAction, EngineAdapter, EngineAttempt, EngineEvent, EngineQuestion, EngineSnapshot, EngineTask, EngineTaskState } from "./adapter"

export type HostOptions = {
  /** The host's Unix socket. */
  socket: string
  /** The host's SQLite database. Opened read-only. */
  db: string
  /** The repository the host works on. Task files are read from plan/tasks inside it. */
  repo: string
  /** The clock. Defaults to Date.now. */
  now?: () => Millis
}

/** Asking the host for its report costs it about a second, so the answer is kept this long. */
const REPORT_EVERY = 30_000
/** A report that could not be fetched is asked for again after this long. */
const REPORT_RETRY = 5000
/** While the host does not answer, its last report still counts for this long. One slow answer is not an outage. */
const REPORT_KEEP = 60_000
const SOCKET_TIMEOUT = 8000
const TASK_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.yaml$/
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/
const MAX_FILE = 1_000_000
const STATES = new Set(["ready", "running", "approval", "stuck", "done", "cancelled"])
const OUTCOMES = new Set(["running", "accepted", "rejected", "infra"])

/** What the adapter uses from the host's report. */
type Report = { generation: string; paused: boolean; halted: string; idle: string; branch: string; cap: number | null; reviewing: boolean }
type FileTask = { id: Id; title: string; goal: string; accept: string[]; paths: string[]; depends: Id[]; approve: boolean; tests: boolean; written: Millis }
type PlanItem = { id: Id; stage: number; deps: Id[]; ask: string; quick: unknown }
type Row = Record<string, any>

// Engine values are untrusted: everything is forced into the expected type before it is used.
const text = (v: unknown, max = 100_000): string => (typeof v === "string" ? v.slice(0, max) : "")
const whole = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0)
const amount = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
const texts = (v: unknown, max = 200): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : [])
const sentence = (s: string) => {
  const t = s.trim().replace(/^./, c => c.toUpperCase())
  return /[.!?]$/.test(t) ? t : t + "."
}
const pause = () => new Promise<void>(resolve => setImmediate(resolve))

/** Lines the host logs when a question is put: to its owner, or by one agent to the director. */
const ASKS_OWNER = /^needs you: /
const ASKING = "text GLOB 'needs you: *' OR text GLOB '*goes to the director' OR text = 'the architect asks the director'"
/** Lines about pausing and starting again. The first two forms are the host stopping itself. */
const HELD = /^(?:Dispatch held\b|PAUSED: )/
const PAUSING = "text GLOB 'Dispatch held*' OR text GLOB 'PAUSED: *' OR text GLOB 'Paused *' OR text GLOB 'Resumed *' OR text GLOB 'Started by *' OR text GLOB 'Stopped by *'"

function toQuestion(id: Id, task: Id | null, raw: unknown, asking: Row | null = null): EngineQuestion | null {
  const q = raw as { q?: unknown; background?: unknown; options?: unknown } | null
  const question = text(typeof raw === "string" ? raw : q?.q, 600)
  if (!question) return null
  const options = Array.isArray(q?.options) ? q.options : []
  return {
    id,
    task,
    question,
    background: text(q?.background, 2000),
    options: options
      .slice(0, 5)
      .map((o: any) => ({ answer: text(o?.answer, 300), result: text(o?.result, 600) }))
      .filter(o => o.answer),
    // Without a line about it, the question is shown: a missed question for the owner is worse than an extra one.
    for: !asking || ASKS_OWNER.test(text(asking.text)) ? "owner" : "agent",
    asked: asking ? String(whole(asking.id)) : "",
  }
}

export function createHost(o: HostOptions): EngineAdapter {
  const now = o.now ?? Date.now
  let db: Database | null = null
  /** The last report the host gave, and when asking last failed. */
  let report: { at: Millis; value: Report } | null = null
  let failed = -Infinity
  const files = new Map<string, { stamp: string; task: FileTask | null }>()
  let backlog: { stamp: string; items: PlanItem[] } = { stamp: "", items: [] }

  /** Runs one short read. A failure drops the connection, so the next read opens a fresh one. */
  const read = <T>(fn: (all: (sql: string, ...args: (string | number)[]) => Row[]) => T): T => {
    try {
      db ??= openReadOnly(o.db)
      const handle = db
      return handle.transaction(() => fn((sql, ...args) => handle.query<Row, (string | number)[]>(sql).all(...args)))()
    } catch (e) {
      db?.close()
      db = null
      throw e
    }
  }

  const call = (path: string, init: RequestInit = {}) =>
    fetch(`http://localhost${path}`, { ...init, unix: o.socket, signal: AbortSignal.timeout(SOCKET_TIMEOUT) })

  /**
   * The host's report, at most REPORT_EVERY old unless `fresh`. A failed read is not kept: it is tried
   * again after REPORT_RETRY, and until REPORT_KEEP the last good report stands in. Null when the host
   * has not answered for longer than that, or when a `fresh` read fails.
   */
  const getReport = async (fresh = false): Promise<Report | null> => {
    const kept = () => (!fresh && report && now() - report.at < REPORT_KEEP ? report.value : null)
    if (!fresh && report && now() - report.at < REPORT_EVERY) return report.value
    if (!fresh && now() - failed < REPORT_RETRY) return kept()
    let value: Report | null = null
    try {
      const res = await call("/api/report")
      if (res.ok) {
        const r = (await res.json()) as Row
        const generation = text(r?.engine?.generation, 200)
        if (generation)
          value = {
            generation,
            paused: r.paused === true || r.engine?.paused === true,
            halted: text(r.halted, 200),
            idle: text(r.engine?.reason, 200),
            branch: text(r.branch, 200),
            cap: typeof r.cap === "number" && Number.isFinite(r.cap) ? r.cap : null,
            reviewing: r.direction?.running === true,
          }
      }
    } catch {}
    if (!value) {
      failed = now()
      return kept()
    }
    report = { at: now(), value }
    return value
  }

  /**
   * Task files, parsed once and again only when a file changes. Gives the event loop a turn while many are new.
   * Null when the folder is not there: that is a plan that cannot be read (a volume that is away, a checkout
   * in progress) or a project without tasks yet, and only the database can tell which.
   */
  const taskFiles = async (): Promise<FileTask[] | null> => {
    const dir = join(o.repo, "plan/tasks")
    if (!existsSync(dir)) return null
    const names = readdirSync(dir).filter(n => TASK_FILE.test(n)).sort()
    let parsed = 0
    for (const name of names) {
      const path = join(dir, name)
      const info = statSync(path, { throwIfNoEntry: false })
      if (!info?.isFile() || info.size > MAX_FILE) continue
      const stamp = `${info.mtimeMs}:${info.size}`
      const old = files.get(name)
      if (old?.stamp === stamp) continue
      let task: FileTask | null = null
      try {
        const y = Bun.YAML.parse(readFileSync(path, "utf8")) as Row
        const id = text(y?.id, 100)
        if (TASK_ID.test(id))
          task = {
            id,
            title: text(y.title, 300) || id,
            goal: text(y.goal, 20_000),
            accept: texts(y.accept),
            paths: texts(y.paths),
            depends: texts(y.depends).filter(d => TASK_ID.test(d)),
            approve: y.approve === true,
            tests: !!y.tests,
            written: Math.trunc(info.mtimeMs),
          }
      } catch {}
      // A file caught half-written keeps its last good content.
      files.set(name, { stamp, task: task ?? old?.task ?? null })
      if (++parsed % 40 === 0) await pause()
    }
    for (const name of [...files.keys()]) if (!names.includes(name)) files.delete(name)
    const seen = new Set<Id>()
    return names.flatMap(n => {
      const t = files.get(n)?.task
      if (!t || seen.has(t.id)) return []
      seen.add(t.id)
      return [t]
    })
  }

  /** The plan outline. Only what decides whether a task or a decision is finished or due. Null when the file is not there. */
  const planItems = (): PlanItem[] | null => {
    const path = join(o.repo, "plan/backlog.yaml")
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info?.isFile()) return null
    if (info.size > 8 * MAX_FILE) return []
    const stamp = `${info.mtimeMs}:${info.size}`
    if (backlog.stamp === stamp) return backlog.items
    try {
      const y = Bun.YAML.parse(readFileSync(path, "utf8")) as Row
      const items: PlanItem[] = []
      for (const stage of Array.isArray(y?.stages) ? y.stages : [])
        for (const item of Array.isArray(stage?.tasks) ? stage.tasks : []) {
          const id = text(item?.id, 100)
          if (TASK_ID.test(id)) items.push({ id, stage: Number(stage.stage), deps: texts(item.deps), ask: text(item.ask, 2000), quick: item.quick })
        }
      backlog = { stamp, items }
    } catch {}
    return backlog.items
  }

  const dayStart = () => new Date(now()).setHours(0, 0, 0, 0)

  return {
    kind: "host",

    async snapshot(): Promise<EngineSnapshot> {
      const rep = await getReport()
      const listed = await taskFiles()
      const outline = planItems()
      const tasks = listed ?? []
      const plan = outline ?? []
      await pause()
      const at = now()
      const today = dayStart()

      const d = read(all => ({
        rows: all("SELECT id, state, phase, last_fail, tests_patch IS NOT NULL tested, patch IS NOT NULL patched, commit_id, changed, position, held FROM task"),
        usage: all(
          `SELECT a.task, coalesce(sum(r.cost), 0) cost,
             coalesce(sum(coalesce(r.fresh,0) + coalesce(r.written,0) + coalesce(r.cached,0) + coalesce(r.output,0)), 0) tokens,
             count(DISTINCT CASE WHEN a.kind IN ('code','tests') THEN a.id END) tries
           FROM attempt a LEFT JOIN request r ON r.attempt = a.id WHERE a.kind != 'bench' GROUP BY a.task`,
        ),
        settings: all(
          `SELECT name, value FROM setting WHERE name IN ('paused', 'day_usd', 'direct:last', 'direct:now')
             OR (name LIKE 'question:%' AND value != '') OR (name LIKE 'answer:%' AND value != '') OR name LIKE 'idea:%'`,
        ),
        spend: all("SELECT coalesce(sum(cost), 0) total, coalesce(sum(CASE WHEN at >= ? THEN cost END), 0) today FROM request", today)[0]!,
        first: all("SELECT at FROM event ORDER BY id LIMIT 1")[0],
        // The newest line that put each open question, and the newest line about pausing or starting again.
        asking: new Map<Id, Row>(
          all("SELECT substr(name, 10) id FROM setting WHERE name LIKE 'question:%' AND value != ''").flatMap(q => {
            const line = all(`SELECT id, text FROM event WHERE task = ? AND (${ASKING}) ORDER BY id DESC LIMIT 1`, q.id)[0]
            return line ? [[q.id, line] as [Id, Row]] : []
          }),
        ),
        pausing: all(`SELECT id, at, text FROM event WHERE ${PAUSING} ORDER BY id DESC LIMIT 1`)[0],
      }))

      // A plan folder that is away while the engine has tasks on record was not read. Saying "no tasks" would be false.
      if ((listed === null || outline === null) && d.rows.length) throw new Error("The plan in the engine's repository cannot be read.")

      const row = new Map<Id, Row>(d.rows.map(r => [r.id, r]))
      const usage = new Map<Id, Row>(d.usage.map(u => [u.task, u]))
      const setting = new Map<string, string>(d.settings.map(s => [s.name, text(s.value)]))

      // Ideas queued through the host are plan items too.
      const items = [...plan]
      for (const [name, value] of setting)
        if (name.startsWith("idea:"))
          try {
            const id = text(JSON.parse(value)?.id, 100)
            if (TASK_ID.test(id)) items.push({ id, stage: NaN, deps: [], ask: "", quick: null })
          } catch {}

      // Finished means: merged or cancelled; a decision that is answered; a plan item whose tasks are all finished.
      const done = new Set<Id>(d.rows.filter(r => r.state === "done" || r.state === "cancelled").map(r => r.id))
      for (const item of items) {
        const parts = tasks.filter(t => t.id.startsWith(item.id + "."))
        if (item.ask ? setting.has(`answer:${item.id}`) : parts.length > 0 && parts.every(t => done.has(t.id))) done.add(item.id)
      }

      const position = (id: Id) => (typeof row.get(id)?.position === "number" ? row.get(id)!.position : Infinity)
      const engineTasks = tasks
        .map((t): EngineTask => {
          const r = row.get(t.id)
          const u = usage.get(t.id)
          const blocked = t.depends.filter(dep => !done.has(dep))
          const own = STATES.has(r?.state) ? (r!.state as EngineTaskState) : "ready"
          const state: EngineTaskState = r?.held ? "held" : own === "ready" && blocked.length ? "waiting" : own
          return {
            id: t.id,
            title: t.title,
            state,
            phase: state === "done" ? "done" : state === "approval" ? "merge" : state === "running" ? text(r?.phase, 40) || "spec" : t.tests && !r?.tested ? "tests" : "code",
            blocked,
            goal: t.goal,
            accept: t.accept,
            paths: t.paths,
            approve: t.approve,
            lastFail: text(r?.last_fail, 6000),
            commit: text(r?.commit_id, 80),
            hasPatch: !!r?.patched,
            hasTests: !!r?.tested,
            changed: whole(r?.changed) || t.written,
            cost: amount(u?.cost),
            tokens: whole(u?.tokens),
            tries: whole(u?.tries),
          }
        })
        .sort((a, b) => position(a.id) - position(b.id))

      // Open questions: the ones stored for a task or plan item, and plan decisions that are due.
      const isTask = new Set(tasks.map(t => t.id))
      const questions: EngineQuestion[] = []
      for (const [name, value] of setting) {
        if (!name.startsWith("question:")) continue
        const id = name.slice("question:".length)
        let raw: unknown = value
        try {
          raw = JSON.parse(value)
        } catch {}
        const q = toQuestion(id, isTask.has(id) ? id : null, raw, d.asking.get(id) ?? null)
        if (q) questions.push(q)
      }
      const asks = (id: Id) => !!items.find(x => x.id === id)?.ask
      const stage = items.find(i => !i.ask && !done.has(i.id))?.stage
      for (const item of items) {
        if (!item.ask || done.has(item.id) || questions.some(q => q.id === item.id)) continue
        const inStage = stage === undefined || item.stage <= stage
        // A decision is only due once it is the last thing holding something up.
        const due = items.some(i => i.deps.includes(item.id) && !done.has(i.id) && i.deps.every(dep => done.has(dep) || asks(dep)))
        const q = inStage && due ? toQuestion(item.id, null, item.quick ?? item.ask) : null
        if (q) questions.push(q)
      }

      let direction = { text: "", at: 0 }
      try {
        const last = JSON.parse(setting.get("direct:last") ?? "{}")
        direction = { text: text(last?.report, 20_000), at: whole(last?.at) }
      } catch {}

      const busy = engineTasks.filter(t => t.state === "running").length
      let state: EngineState = "unreachable"
      let reason = "The engine does not answer. This is what its records show."
      if (rep) {
        if (rep.paused || rep.halted === "paused") {
          state = "paused"
          reason = "Paused. No new work starts."
        } else if (rep.halted) {
          state = "stopped"
          reason = sentence(rep.halted)
        } else {
          state = "running"
          reason = busy ? `Working on ${busy} ${busy === 1 ? "task" : "tasks"}.` : sentence(rep.idle || "Waiting for a task")
        }
      }

      const cap = rep?.cap ?? (setting.has("day_usd") && Number.isFinite(Number(setting.get("day_usd"))) ? Number(setting.get("day_usd")) : null)
      return {
        at,
        epoch: `host:${whole(d.first?.at)}`,
        state,
        reason,
        repo: basename(o.repo),
        branch: rep?.branch ?? "",
        spend: { today: amount(d.spend.today), cap, total: amount(d.spend.total) },
        direction: { ...direction, asked: !!setting.get("direct:now"), running: rep?.reviewing ?? false },
        tasks: engineTasks,
        questions,
        held: state === "paused" && d.pausing && HELD.test(text(d.pausing.text)) ? { id: whole(d.pausing.id), at: whole(d.pausing.at), text: text(d.pausing.text, 2000) } : null,
      }
    },

    async attempts(after, also, limit) {
      const select = `SELECT a.id, a.task, a.kind, a.role, a.model, a.harness, a.started, a.ended, a.outcome, a.reason, a.detail,
          coalesce(sum(r.cost), 0) cost,
          coalesce(sum(coalesce(r.fresh,0) + coalesce(r.written,0) + coalesce(r.cached,0) + coalesce(r.output,0)), 0) tokens
        FROM attempt a LEFT JOIN request r ON r.attempt = a.id WHERE a.kind NOT IN ('chat', 'bench')`
      const again = also.filter(id => Number.isInteger(id) && id <= after).slice(0, 500)
      const rows = read(all => [
        ...(again.length ? all(`${select} AND a.id IN (${again.map(() => "?").join(",")}) GROUP BY a.id ORDER BY a.id`, ...again) : []),
        ...all(`${select} AND a.id > ? GROUP BY a.id ORDER BY a.id LIMIT ?`, after, limit),
      ])
      return rows.map((r): EngineAttempt => {
        // An attempt is running exactly when it has no end.
        const running = r.ended === null || r.outcome === "running"
        return {
          id: whole(r.id),
          task: text(r.task, 100),
          kind: text(r.kind, 40),
          role: text(r.role, 40),
          model: text(r.model, 200),
          harness: text(r.harness, 60),
          started: whole(r.started),
          ended: running ? null : whole(r.ended),
          outcome: running ? "running" : OUTCOMES.has(r.outcome) ? (r.outcome as AttemptOutcome) : "infra",
          reason: text(r.reason, 400),
          detail: text(r.detail, 8000),
          cost: amount(r.cost),
          tokens: whole(r.tokens),
        }
      })
    },

    async events(after, limit) {
      return read(all => all("SELECT id, at, task, text FROM event WHERE id > ? ORDER BY id LIMIT ?", after, limit)).map(
        (r): EngineEvent => ({ id: whole(r.id), at: whole(r.at), task: typeof r.task === "string" && r.task ? r.task.slice(0, 100) : null, text: text(r.text, 4000) }),
      )
    },

    async patch(task) {
      const r = read(all => all("SELECT patch, tests_patch FROM task WHERE id = ?", task))[0]
      return { patch: text(r?.patch, 2_000_000), tests: text(r?.tests_patch, 2_000_000) }
    },

    async spend(): Promise<Spend> {
      const rep = await getReport()
      const today = dayStart()
      const from = today - 13 * 24 * 3_600_000
      const d = read(all => ({
        sums: all(
          `SELECT coalesce(sum(r.cost), 0) total, coalesce(sum(CASE WHEN r.at >= ?1 THEN r.cost END), 0) today,
             coalesce(sum(CASE WHEN a.outcome IN ('rejected', 'infra') THEN r.cost END), 0) wasted
           FROM request r LEFT JOIN attempt a ON a.id = r.attempt`,
          today,
        )[0]!,
        days: all("SELECT date(at / 1000, 'unixepoch', 'localtime') day, sum(cost) cost FROM request WHERE at >= ? GROUP BY 1", from),
        merged: all("SELECT date(at / 1000, 'unixepoch', 'localtime') day, count(*) n FROM event WHERE at >= ? AND text LIKE 'merged into %' GROUP BY 1", from),
        roles: all(
          `SELECT a.role, a.model, coalesce(sum(c.cost), 0) cost, coalesce(sum(c.tokens), 0) tokens, count(*) attempts, sum(a.outcome = 'accepted') accepted
           FROM attempt a LEFT JOIN (
             SELECT attempt, sum(cost) cost, sum(coalesce(fresh,0) + coalesce(written,0) + coalesce(cached,0) + coalesce(output,0)) tokens
             FROM request GROUP BY attempt) c ON c.attempt = a.id
           WHERE a.kind NOT IN ('chat', 'bench') GROUP BY a.role, a.model ORDER BY cost DESC, a.role, a.model`,
        ),
        cap: all("SELECT value FROM setting WHERE name = 'day_usd'")[0],
      }))
      const days = new Map<string, { day: string; cost: number; merged: number }>()
      for (const r of d.days) days.set(text(r.day, 10), { day: text(r.day, 10), cost: amount(r.cost), merged: 0 })
      for (const r of d.merged) {
        const day = days.get(text(r.day, 10)) ?? { day: text(r.day, 10), cost: 0, merged: 0 }
        day.merged = whole(r.n)
        days.set(day.day, day)
      }
      const stored = Number(d.cap?.value)
      return {
        today: amount(d.sums.today),
        cap: rep?.cap ?? (d.cap && Number.isFinite(stored) ? stored : null),
        total: amount(d.sums.total),
        days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
        roles: d.roles.map(r => ({
          role: text(r.role, 40),
          model: text(r.model, 200),
          cost: amount(r.cost),
          tokens: whole(r.tokens),
          attempts: whole(r.attempts),
          accepted: whole(r.accepted),
        })),
        wasted: amount(d.sums.wasted),
      }
    },

    // The host's routes take exactly one field, so `actor` cannot be passed on. The caller records it in the audit log.
    async act(action: EngineAction) {
      const note = "text" in action ? action.text.trim() : ""
      if (action.kind === "idea" && (!note || note.length > 600 || note.includes("\0")))
        return { ok: false, note: "An idea needs a text of at most 600 characters." }
      if (action.kind === "direct" && (!note || note.length > 4000 || note.includes("\0")))
        return { ok: false, note: "A note for the director needs a text of at most 4000 characters." }

      const rep = await getReport(true)
      if (!rep) return { ok: false, note: "The engine does not answer. Nothing was changed." }
      const [path, body] =
        action.kind === "pause"
          ? ["/api/pause", { on: true }]
          : action.kind === "resume"
            ? ["/api/pause", { on: false }]
            : action.kind === "idea"
              ? ["/api/idea", { text: note }]
              : ["/api/direct", { text: note }]
      let status: number
      try {
        const res = await call(path, {
          method: "POST",
          headers: { "content-type": "application/json", "X-Daychain-Generation": rep.generation },
          body: JSON.stringify(body),
        })
        status = res.status
      } catch {
        return { ok: false, note: "The engine did not answer in time. It is not known whether the change was made." }
      }
      // The next snapshot must show the new state, not a report from before the action.
      report = null
      if (status >= 200 && status < 300)
        return {
          ok: true,
          note: {
            pause: "Paused. No new work starts.",
            resume: "Resumed. Work starts again.",
            idea: "The idea is queued for the architect.",
            direct: "The director will look at the whole plan.",
          }[action.kind],
        }
      if (status === 403) return { ok: false, note: "The engine restarted or is shutting down. Try again." }
      if (status === 409)
        return { ok: false, note: action.kind === "resume" ? "The engine is held for a check and cannot be resumed from here." : "The engine is shutting down." }
      if (status === 400 && action.kind === "direct") return { ok: false, note: "The director is already asked to look at the plan." }
      return { ok: false, note: "The engine refused the request. Nothing was changed." }
    },

    close() {
      db?.close()
      db = null
    },
  }
}

function openReadOnly(path: string): Database {
  const db = new Database(path, { readonly: true })
  db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 2000;")
  return db
}
