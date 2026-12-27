// Adapter → store → bus, for one workstream.
// A pass reads what is new from the engine, writes it in one transaction and then
// publishes only what really changed. Cursors live in the store, so a restart resumes.
// Every pass asks the adapter for a snapshot; how often that reaches the engine itself
// is the adapter's business (the host adapter asks its socket at most every 30 seconds).

import type { EngineAdapter, EngineAttempt, EngineEvent, EngineSnapshot, EngineTask } from "./adapters/adapter"
import type { Bus } from "./bus"
import { narrate as defaultNarrate } from "./narrate"
import { policy as defaultPolicy, type MatchedEvent } from "./policy"
import type { Agent, Attempt, Attention, Decision, Id, Message, Millis, Task, TaskStatus, Workstream } from "./protocol"
import type { Store, TaskFacts, WorkstreamExtra } from "./store"
import { createSeatBook, place, seatOf, type SeatBook } from "./team"

export type SyncOptions = {
  store: Store
  bus: Bus
  adapter: EngineAdapter
  /** Id and display name from the configuration. */
  workstream: { id: Id; name: string }
  /** The clock. Defaults to Date.now. */
  now?: () => Millis
  /** Most attempts and most events read in one pass. Defaults to 200. */
  chunk?: number
  /** Replace the narrator or the policy, for tests. */
  narrate?: typeof defaultNarrate
  policy?: typeof defaultPolicy
  /** Where the engine counts its days. Left out: as this computer does. */
  zone?: () => string
  /** Told when several rounds in a row could not be finished, with the reason, and with null when one is finished again. Left out: it is printed. */
  failing?: (error: Error | null) => void
}
/** One round can fail because an engine just ended. So many in a row are a fault. */
const FAILING = 3

/** How many rows a pass really changed. */
export type Changes = { tasks: number; attempts: number; agents: number; messages: number; attention: number; decisions: number }

export type PassResult = {
  /** False when the engine could not be read at all. */
  ok: boolean
  /** False while more attempts or events are waiting to be read. */
  caughtUp: boolean
  changes: Changes
}

export type Sync = {
  /** One bounded pass. Two passes never run at the same time: a second call waits for the first. */
  pass(): Promise<PassResult>
  /** Passes back to back until nothing is left to read, giving the event loop a turn between them. Returns the summed changes. */
  catchUp(): Promise<PassResult>
  /** Catches up, then runs a pass every `everyMs` (default 3000) until stop(). */
  start(everyMs?: number): void
  /** Something is new: the next round begins now, and not only when its time has come. */
  soon(): void
  stop(): void
}

const STATUSES: TaskStatus[] = ["todo", "in_progress", "in_review", "done", "canceled"]

// What a running attempt of each kind is doing, for the task's reason line and the agent's activity.
const DOING: Record<string, string> = {
  tests: "writing the tests",
  code: "writing the code",
  review: "reviewing the work",
  sign: "checking a sensitive change",
  rescue: "repairing the task",
  spec: "planning the work",
  solve: "looking for the cause of the failures",
  direct: "looking at the whole plan",
  settle: "answering a question",
}
const WORK: Record<string, string> = {
  tests: "Tests",
  code: "Code",
  review: "Review",
  sign: "Sign-off",
  rescue: "Repair",
  spec: "Plan",
  solve: "Search for the cause",
  direct: "Review of the plan",
  settle: "The answer",
}
const STAGE: Record<string, string> = { tests: "tests", code: "code", check: "review", review: "review", merge: "review", solve: "review" }

/** An event may be logged this long before the attempt it announces has started. */
const MATCH_SLACK = 2000
/** An engine that could not be read for less than this is taken to have stayed in the state it was in. */
const BLIP = 2 * 60_000
/** The task id an engine files its reviews of the whole plan under. */
const PLAN_REVIEW = "DIRECTION"

/** First line of a text, cut to `max` characters. */
const firstLine = (text: string, max = 200) => {
  const line = text.split("\n").find(l => l.trim())?.trim() ?? ""
  return line.length > max ? line.slice(0, max - 1) + "…" : line
}

/** Status, stage and reason of a task. `holder` is its running attempt with the agent's name, when there is one. */
export function taskStatus(t: EngineTask, holder: { name: string; kind: string } | null): Pick<Task, "status" | "stage" | "reason"> {
  switch (t.state) {
    case "ready":
      return { status: "todo", stage: STAGE[t.phase] ?? "", reason: "Ready to start." }
    case "waiting": {
      const shown = t.blocked.slice(0, 3).join(", ")
      const more = t.blocked.length > 3 ? ` and ${t.blocked.length - 3} more` : ""
      return { status: "todo", stage: "blocked", reason: `Blocked by ${shown}${more}` }
    }
    case "held":
      return { status: "todo", stage: "blocked", reason: "On hold." }
    case "running": {
      const doing = holder && DOING[holder.kind]
      const reason = doing
        ? `${holder.name} is ${doing}.`
        : t.phase === "check"
          ? "The automatic checks are running."
          : t.phase === "merge"
            ? "Being merged."
            : "In progress."
      // The running attempt says what is being done. The engine's own phase can still name the step before it.
      return { status: "in_progress", stage: (doing && STAGE[holder.kind]) ?? STAGE[t.phase] ?? "", reason }
    }
    case "approval":
      return { status: "in_review", stage: "sign-off", reason: "Waiting for the validator" }
    case "stuck":
      return {
        status: t.tries > 0 ? "in_progress" : "todo",
        stage: "blocked",
        reason: firstLine(t.lastFail) || "Every attempt failed. The director decides what happens next.",
      }
    case "done":
      return { status: "done", stage: "", reason: t.commit ? `Merged as ${t.commit.slice(0, 8)}` : "Done." }
    case "cancelled":
      return { status: "canceled", stage: "", reason: "Canceled." }
  }
}

/** One line about an agent's current or latest attempt, from the attempt record alone. */
export function activity(a: Attempt): string {
  // A review of the whole plan has no task of its own, and its filing id means nothing to a reader.
  const about = a.task === PLAN_REVIEW ? "" : ` for ${a.task}`
  // A kind this service has no words for is not shown raw: an engine's own label is not a sentence.
  if (a.outcome === "running") return `${(DOING[a.kind] ?? "working").replace(/^./, c => c.toUpperCase())}${about}.`
  const work = WORK[a.kind] ?? "Work"
  if (a.outcome === "accepted") return `${work}${about} finished${a.reason ? ` (${a.reason})` : ""}.`
  if (a.outcome === "rejected") return `${work}${about} was refused${a.reason ? ` (${a.reason})` : ""}.`
  return `${work}${about} was interrupted${a.reason ? ` (${a.reason})` : ""}.`
}

/**
 * The attempt an event belongs to. `attempts` are those of the event's task.
 * An attempt that was running at the event's time wins; otherwise the one whose start or end is nearest.
 * Attempts that started more than two seconds after the event are not considered.
 */
export function matchAttempt(event: EngineEvent, attempts: Attempt[]): Attempt | null {
  let best: Attempt | null = null
  let bestGap = Infinity
  for (const a of attempts) {
    if (a.started > event.at + MATCH_SLACK) continue
    const inside = a.started <= event.at && (a.ended === null || event.at <= a.ended)
    const gap = inside ? 0 : Math.min(Math.abs(event.at - a.started), a.ended === null ? Infinity : Math.abs(event.at - a.ended))
    if (gap < bestGap || (gap === bestGap && best !== null && a.id > best.id)) {
      best = a
      bestGap = gap
    }
  }
  return best
}

const CUT_OFF = "It was cut off when its engine stopped, and is taken up again when the engine runs."

/** Lets timers and requests run before the next piece of work. */
const turn = () => new Promise<void>(resolve => setImmediate(resolve))

const noChanges = (): Changes => ({ tasks: 0, attempts: 0, agents: 0, messages: 0, attention: 0, decisions: 0 })

export function createSync(o: SyncOptions): Sync {
  const { store, bus, adapter } = o
  const ws = o.workstream.id
  const now = o.now ?? Date.now
  const chunk = o.chunk ?? 200
  const narrate = o.narrate ?? defaultNarrate
  const policy = o.policy ?? defaultPolicy

  let book: SeatBook | null = null
  let lastGood: EngineSnapshot | null = null
  let running: Promise<PassResult> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = true
  let loop = 0
  let kick = () => {}

  /** Tasks whose stored attempts were moved to another seat by rebuildSeats and still need their agent list redone. */
  let reseated = new Set<Id>()

  /**
   * Tasks and attention items the last readable pass no longer listed. They are removed or closed when the
   * next one does not list them either: one read that misses something (a file caught mid-checkout) is not proof.
   */
  let unlisted = { tasks: new Set<Id>(), attention: new Set<Id>() }
  /** The state the engine was in before it could not be read, to pick its clock up again after a short gap. */
  let lost: { state: Workstream["state"]; since: number; at: number } | null = null

  /** Seats recomputed from the stored attempt table. Rows whose stored seat differs are corrected. */
  const rebuildSeats = (): SeatBook => {
    const fresh = createSeatBook()
    store.transaction(() => {
      for (const row of store.seatRows(ws)) {
        const seat = place(fresh, row)
        if (seat.agent !== row.agent) {
          const a = store.attempt(ws, row.id)!
          store.upsertAttempt(ws, { ...a, agent: seat.agent })
          reseated.add(a.task)
        }
      }
    })
    return fresh
  }

  async function onePass(): Promise<PassResult> {
    const at = now()
    let snapshot: EngineSnapshot
    let readable = true
    try {
      snapshot = await adapter.snapshot()
      lastGood = snapshot
    } catch {
      // Nothing can be read. Keep what is stored and say so.
      readable = false
      snapshot = {
        ...(lastGood ?? emptySnapshot(store.copied(ws), store.workstreamExtra(ws))),
        at,
        state: "unreachable",
        reason: "The engine's records cannot be read.",
      }
    }

    // Reading, seating and writing each get their own turn of the event loop.
    await turn()
    const before = store.copied(ws)
    const extra = store.workstreamExtra(ws)
    if (readable && before && extra.epoch !== snapshot.epoch) {
      // A different history: ids start over, so the copy is read again from the beginning.
      store.clearEngineData(ws)
      book = null
    }
    book ??= rebuildSeats()

    let attempts: EngineAttempt[] = []
    let events: EngineEvent[] = []
    let caughtUp = true
    if (readable) {
      // Events are read before attempts, so an attempt is never older than a line that reports on it.
      const lines = await adapter.events(store.cursor(ws, "event"), chunk)
      const after = store.cursor(ws, "attempt")
      attempts = await adapter.attempts(after, store.runningAttempts(ws), chunk)
      const behind = attempts.filter(a => a.id > after).length >= chunk
      // Events are matched to attempts, so they wait until the attempts are all in.
      if (!behind) events = lines
      caughtUp = !behind && events.length < chunk
    }

    await turn()
    const changes = noChanges()
    const out = {
      workstream: null as Workstream | null,
      tasks: [] as Task[],
      agents: [] as Agent[],
      messages: new Map<Id, Message>(),
      attention: [] as Attention[],
      decisions: [] as Decision[],
    }
    const seats = book
    let pending: typeof unlisted | null = null

    try {
      store.transaction(() => {
        // 1. Attempts, each on its seat.
        const touched = new Set<Id>(reseated)
        for (const a of attempts.sort((x, y) => x.id - y.id)) {
          const row: Attempt = { ...a, agent: place(seats, a).agent }
          if (store.upsertAttempt(ws, row)) {
            changes.attempts++
            touched.add(a.task)
          }
        }
        const lastAttempt = attempts.at(-1)?.id ?? 0
        if (lastAttempt > store.cursor(ws, "attempt")) store.setCursor(ws, "attempt", lastAttempt)

        // 2. Tasks. A failed read leaves them as they are.
        const stored = new Map(store.tasks(ws).map(t => [t.id, t]))
        const tasks = new Map<Id, { task: Task; facts: TaskFacts; position: number }>()
        if (readable)
          snapshot.tasks.forEach((t, position) => {
            const old = stored.get(t.id)
            const agents = !old || touched.has(t.id) ? store.taskAgents(ws, t.id) : old.agents
            let holder: { name: string; kind: string } | null = null
            if (t.state === "running" && !snapshot.resting) {
              const latest = store.latestAttempt(ws, t.id)
              if (latest?.outcome === "running") holder = { name: seatOf(latest.agent)?.name ?? latest.agent, kind: latest.kind }
            }
            const task: Task = {
              workstream: ws,
              id: t.id,
              title: t.title,
              ...taskStatus(t, holder),
              ...(t.state === "running" && snapshot.resting ? { reason: CUT_OFF } : {}),
              waiting: old?.waiting ?? false,
              blockedBy: t.state === "waiting" ? t.blocked : [],
              agents,
              cost: t.cost,
              tokens: t.tokens,
              tries: t.tries,
              updated: t.changed,
            }
            const facts = { goal: t.goal, accept: t.accept, paths: t.paths, commit: t.commit, hasPatch: t.hasPatch, hasTests: t.hasTests }
            tasks.set(t.id, { task, facts, position })
          })

        // 3. Events become messages.
        const matched: MatchedEvent[] = []
        const attemptsOf = new Map<Id, Attempt[]>()
        const reviews = events.length ? store.attempts(ws, PLAN_REVIEW) : []
        for (const event of events) {
          let known: Attempt[] = []
          if (event.task !== null) {
            known = attemptsOf.get(event.task) ?? store.attempts(ws, event.task)
            attemptsOf.set(event.task, known)
          }
          const m: MatchedEvent = {
            event,
            attempt: matchAttempt(event, known),
            task: event.task === null ? null : (tasks.get(event.task)?.task ?? null),
            attempts: known,
            // The director's lines about the plan carry no task, so the review they came out of is matched by time.
            review: reviews.find(a => a.started <= event.at + MATCH_SLACK && (a.ended === null || event.at <= a.ended + MATCH_SLACK)) ?? null,
          }
          matched.push(m)
          const message = narrate({
            ...m,
            workstream: ws,
            id: `${ws}:e${event.id}`,
            thread: event.task ?? "general",
            seat: seatOf,
            previous: (author, thread) => store.lastMessage(ws, author, thread),
            latest: thread => store.lastInThread(ws, thread),
          })
          if (message && store.upsertMessage(message)) out.messages.set(message.id, message)
        }
        const lastEvent = events.at(-1)?.id ?? 0
        if (lastEvent > store.cursor(ws, "event")) store.setCursor(ws, "event", lastEvent)
        changes.messages = out.messages.size

        // 4. Decisions and the attention queue.
        let stateSince = before && before.state === snapshot.state && extra.stateSince ? extra.stateSince : at
        if (before && before.state !== snapshot.state) {
          if (snapshot.state === "unreachable") lost = { state: before.state, since: extra.stateSince, at }
          // Back in the state it was in before a short gap: its clock goes on, so an item about that state keeps its id.
          else if (lost?.state === snapshot.state && lost.since && at - lost.at < BLIP) stateSince = lost.since
        }
        if (snapshot.state !== "unreachable") lost = null
        const open = store.attention(ws, true)
        const verdict = policy({
          workstream: ws,
          now: at,
          zone: o.zone?.(),
          snapshot,
          stateSince,
          tasks: readable ? [...tasks.values()].map(t => t.task) : [...stored.values()],
          questions: snapshot.questions,
          events: matched,
        })
        for (const d of verdict.decisions) if (store.insertDecision(d)) out.decisions.push(d)
        const wanted = new Set(verdict.attention.map(a => a.id))
        for (const item of verdict.attention) {
          const old = store.attentionItem(item.id)
          // What a person closed stays closed. What closed itself because its cause went away opens again when the cause is back.
          const closed = old != null && old.resolved !== null
          if (closed && old.resolvedBy !== "system") continue
          const row: Attention = { ...item, opened: old && !closed ? old.opened : item.opened, resolved: null, resolvedBy: null, answer: null }
          if (store.upsertAttention(row)) out.attention.push(row)
        }
        // Only a real read may close items: what is not listed after a failed read is unknown, not gone.
        const missing = { tasks: new Set<Id>(), attention: new Set<Id>() }
        if (readable || lastGood)
          for (const item of open)
            if (!wanted.has(item.id)) {
              if (!unlisted.attention.has(item.id)) {
                missing.attention.add(item.id)
                continue
              }
              const closed = store.resolveAttention(item.id, "system", null, at)
              if (closed) out.attention.push(closed)
            }
        const waitingOn = store.attention(ws, true)
        const waitingTasks = new Set(waitingOn.map(a => a.task).filter((t): t is Id => t !== null))

        // 5. Write tasks with their waiting mark. Tasks the engine no longer has are removed.
        if (readable) {
          for (const { task, facts, position } of tasks.values()) {
            task.waiting = waitingTasks.has(task.id)
            if (store.upsertTask(task, facts, position)) out.tasks.push(task)
          }
          for (const id of stored.keys())
            if (!tasks.has(id)) {
              if (unlisted.tasks.has(id)) store.deleteTask(ws, id)
              else missing.tasks.add(id)
            }
        } else
          for (const task of stored.values())
            if (store.setTaskWaiting(ws, task.id, waitingTasks.has(task.id))) out.tasks.push({ ...task, waiting: !task.waiting })

        // 6. Agents, from the attempt table.
        const final = store.tasks(ws)
        const isTask = new Set(final.map(t => t.id))
        const waitingAgents = new Set(final.filter(t => t.waiting && t.agents.length).map(t => t.agents[0]!))
        let working = 0
        for (const f of store.agentFacts(ws)) {
          const open = f.latest.outcome === "running", busy = open && !snapshot.resting
          if (busy) working++
          const agent: Agent = {
            workstream: ws,
            id: f.agent,
            name: seatOf(f.agent)?.name ?? f.agent,
            role: f.role,
            model: f.latest.model,
            harness: f.latest.harness,
            state: busy ? "working" : waitingAgents.has(f.agent) ? "waiting" : "idle",
            activity: open && !busy ? CUT_OFF : activity(f.latest),
            task: isTask.has(f.latest.task) ? f.latest.task : null,
            since: f.latest.ended ?? f.latest.started,
            done: f.done,
            refused: f.refused,
          }
          if (store.upsertAgent(agent)) out.agents.push(agent)
        }

        // 7. The workstream row.
        const counts = Object.fromEntries(STATUSES.map(s => [s, 0])) as Record<TaskStatus, number>
        for (const t of final) counts[t.status]++
        const row: Workstream = {
          id: ws,
          name: o.workstream.name,
          engine: adapter.kind,
          repo: snapshot.repo || before?.repo || "",
          branch: snapshot.branch || before?.branch || "",
          state: snapshot.state,
          reason: snapshot.reason,
          counts,
          waiting: waitingOn.length,
          working,
          spend: snapshot.spend,
          synced: at,
        }
        if (store.upsertWorkstream(row)) out.workstream = row
        store.setWorkstreamExtra(ws, { direction: snapshot.direction.text, stateSince, epoch: snapshot.epoch })
        // A failed read says nothing about the tasks, so it neither confirms nor clears what was missed before.
        pending = { tasks: readable ? missing.tasks : unlisted.tasks, attention: readable || lastGood ? missing.attention : unlisted.attention }
      })
    } catch (e) {
      // The transaction is rolled back; the seats in memory may be ahead of it.
      book = null
      throw e
    }
    reseated = new Set()
    if (pending) unlisted = pending

    changes.tasks = out.tasks.length
    changes.agents = out.agents.length
    changes.attention = out.attention.length
    changes.decisions = out.decisions.length
    if (out.workstream) bus.publish({ type: "workstream", workstream: out.workstream })
    if (out.tasks.length) bus.publish({ type: "tasks", workstream: ws, tasks: out.tasks })
    if (out.agents.length) bus.publish({ type: "agents", workstream: ws, agents: out.agents })
    if (out.messages.size) bus.publish({ type: "messages", workstream: ws, messages: [...out.messages.values()] })
    if (out.attention.length) bus.publish({ type: "attention", workstream: ws, items: out.attention })
    if (out.decisions.length) bus.publish({ type: "decisions", workstream: ws, decisions: out.decisions })
    return { ok: readable, caughtUp, changes }
  }

  const pass = (): Promise<PassResult> => {
    const next = (running ?? Promise.resolve()).catch(() => {}).then(onePass)
    running = next
    return next.finally(() => {
      if (running === next) running = null
    })
  }

  const catchUp = async (): Promise<PassResult> => {
    const total = noChanges()
    for (;;) {
      const r = await pass()
      for (const k of Object.keys(total) as (keyof Changes)[]) total[k] += r.changes[k]
      if (r.caughtUp || !r.ok) return { ...r, changes: total }
      await turn()
    }
  }

  return {
    pass,
    catchUp,
    start(everyMs = 3000) {
      if (!stopped) return
      stopped = false
      const mine = ++loop
      const tell = o.failing ?? (error => { if (error) console.error(`sync ${ws}: ${error.message}`) })
      let failed = 0, hurry = false
      const tick = async () => {
        timer = null
        try {
          await catchUp()
          if (failed >= FAILING) tell(null)
          failed = 0
        } catch (e) {
          // A pass that was cut off by stop() has nothing to report.
          if (!stopped && ++failed === FAILING) tell(e as Error)
        }
        // A loop that was stopped while it was reading must not come back to life after a new start.
        if (!stopped && mine === loop) timer = setTimeout(tick, hurry ? 0 : everyMs)
        hurry = false
      }
      kick = () => {
        // One that runs already may have read before the new thing was there, so another one follows it.
        if (!timer) { hurry = true; return }
        clearTimeout(timer)
        timer = null
        void tick()
      }
      void tick()
    },
    soon() { if (!stopped) kick() },
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}

/** Stands in when the engine could not be read even once: only what the store already shows. */
function emptySnapshot(w: Workstream | null, extra: WorkstreamExtra): EngineSnapshot {
  return {
    at: 0,
    epoch: extra.epoch,
    state: "unreachable",
    reason: "",
    repo: w?.repo ?? "",
    branch: w?.branch ?? "",
    spend: w?.spend ?? { today: 0, cap: null, total: 0 },
    direction: { text: extra.direction, at: 0, asked: false, running: false },
    tasks: [],
    questions: [],
    held: null,
  }
}
