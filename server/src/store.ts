// The store: one SQLite file with everything the service knows.
// Upserts report whether the row really changed, so sync publishes only real changes.

import { Database } from "bun:sqlite"
import { randomUUID } from "node:crypto"
import { chmodSync, closeSync, openSync } from "node:fs"
import type { EngineAction } from "./adapters/adapter"
import { adopt, idFrom, PEOPLE } from "./people/schema"
import type {
  Agent,
  Attempt,
  Attention,
  AuditEntry,
  Channel,
  ChatMessage,
  ChatSession,
  Decision,
  Id,
  Message,
  MessageKind,
  Millis,
  Page,
  Proposal,
  Role,
  Task,
  TaskDetail,
  TaskStatus,
  TokenInfo,
  Workstream,
} from "./protocol"

/** What a task carries besides its protocol row. Served as part of TaskDetail. */
export type TaskFacts = { goal: string; accept: string[]; paths: string[]; commit: string; hasPatch: boolean; hasTests: boolean }

/** Per-workstream values that are not on the wire type. */
export type WorkstreamExtra = {
  /** The director's latest view of the plan, for Overview.direction. */
  direction: string
  /** Since when the engine has been in its current state. */
  stateSince: Millis
  /** The engine history this copy was read from. See EngineSnapshot.epoch. */
  epoch: string
}

export type MessageQuery = {
  thread?: Id
  channel?: Channel
  /** Messages written by this agent or addressed to it. */
  agent?: Id
  /** Only messages whose body contains this text, ignoring case. */
  text?: string
  /** A message id: only messages older than it. */
  before?: Id
  /** Only messages written before this time. */
  beforeAt?: Millis
  /** At most this many, 1 to 500. */
  limit: number
}

/** One agent's numbers from the attempt table. */
export type AgentFacts = { agent: Id; role: string; done: number; refused: number; latest: Attempt }

export type StoredProposal = { proposal: Proposal; session: Id; message: Id; action: EngineAction }

/** What a sign-in says about its device. See people/book.ts. */
export type TokenOf = { person?: Id; surface?: string; way?: string; login?: string | null; invite?: Id | null; invitedBy?: Id | null }

/** `person` and `device`: who made it and with which sign-in. Null: whoever runs the server. */
export type Pairing = { hash: string; created: Millis; expires: Millis; by: string; person: Id | null; device: Id | null }

/** For the parts that keep tables of their own in this file: people/, doors/, notices/, shares/. The tables below are only read and written through Store. */
export type Sql = {
  all<T = Row>(sql: string, ...args: Bind[]): T[]
  one<T = Row>(sql: string, ...args: Bind[]): T | null
  /** How many rows changed. */
  run(sql: string, ...args: Bind[]): number
}

/** What is known of a conversation beside its title: whose it is, who reads it, which model was chosen, and how far it knew of the work when it last spoke. */
export type ChatRow = { person: Id | null; private: boolean; model: string | null; mark: string | null; spoke: Millis | null }
/** Who wrote a message, and the most that this sign-in could do then. */
export type ChatBy = { person: Id | null; may?: string | null; through?: string }

/**
 * The conversations with the Orchestrator. A store has them in tables of its own, from before there were rooms. In the service messages/chats.ts takes the
 * place of all of these, over the one table that holds everything people and agents say.
 */
export type Chats = {
  insertChatSession(s: ChatSession, of?: { person: Id | null; private?: boolean }): void
  /** Latest first. */
  chatSessions(workstream: Id): ChatSession[]
  chatSession(id: Id): ChatSession | null
  updateChatSession(id: Id, change: { title?: string | undefined; updated?: Millis } & Partial<Omit<ChatRow, "person">>): void
  removeChatSession(id: Id): void
  chatRow(id: Id): ChatRow | null
  /** Where it last spoke in this project, among the conversations that everybody reads. */
  chatSpoke(workstream: Id): Pick<ChatRow, "mark" | "spoke"> | null
  /** "" for somebody who is no person here, such as a program: they read what everybody reads. */
  readsChat(id: Id, person: Id): boolean
  /** Whose it is, by the first message when it does not say so itself. */
  chatOwner(id: Id): { person: Id | null; name: string | null }
  /** Stores every field except `proposals`, which are kept with addProposal and setProposal. */
  upsertChatMessage(m: ChatMessage, by?: ChatBy): void
  chatMessage(id: Id): ChatMessage | null
  /** Oldest first, each with its proposals. */
  chatMessages(session: Id): ChatMessage[]
  /** The message of a person that this one answers, or itself when a person wrote it. */
  chatAsked(message: Id): { id: Id; person: Id | null; may: string | null; name: string; body: string } | null
  removeChatMessages(ids: Id[]): void
  /** The same places, in this order. */
  orderChatMessages(ids: Id[]): void
  /** Answers that were being written, in their order. */
  openChatAnswers(): Id[]
  /** Adds a proposal to a chat message, with the engine action it stands for. */
  addProposal(message: Id, p: Proposal, action: EngineAction): void
  proposal(id: Id): StoredProposal | null
  setProposal(id: Id, state: Proposal["state"], note: string, change?: { title?: string; action?: EngineAction }): Proposal | null
  /** The open ones, the newest first. Of one conversation, of one project, or all. */
  openProposals(of: { chat?: Id; workstream?: Id | undefined }): { id: Id; chat: Id; action: EngineAction }[]
  newChatId(kind: "chat" | "message"): Id
  /** One step on the disk for what belongs together. */
  chatWrite<T>(work: () => T): T
}

export type Store = Chats & {
  close(): void
  sql: Sql
  /** The conversations of before are rows of messages/ now. Here they are written over, and not only given up. */
  forgetChats(): void
  /** Puts what stands in the log beside the file into the file itself. It waits for nobody. */
  settle(): void
  /** Runs `fn` in one transaction. Nested calls join the outer one. Anything thrown rolls it back. */
  transaction<T>(fn: () => T): T

  // Small named values and sync cursors.
  get(key: string): string | null
  set(key: string, value: string): void
  unset(key: string): void
  /** The cursor `name` of a workstream ("attempt", "event"), 0 when never set. */
  cursor(workstream: Id, name: string): number
  setCursor(workstream: Id, name: string, value: number): void

  // Workstreams.
  /** As they are shown. One that cannot be followed at the moment says so, whatever was read of it last. */
  workstreams(): Workstream[]
  workstream(id: Id): Workstream | null
  /** As it was read last. */
  copied(id: Id): Workstream | null
  /** What this project does now is not known, and why. Null: it is known again. Kept in memory, because the record may be what does not work. */
  unsure(id: Id, why: string | null): void
  /** True when anything other than `synced` changed. `synced` is always stored. */
  upsertWorkstream(w: Workstream): boolean
  workstreamExtra(id: Id): WorkstreamExtra
  setWorkstreamExtra(id: Id, extra: Partial<WorkstreamExtra>): void
  /** Removes everything read from the engine for this workstream, and its cursors. Chat is kept. */
  clearEngineData(workstream: Id): void

  // Tasks.
  /** All tasks of a workstream in the engine's order. */
  tasks(workstream: Id): Task[]
  task(workstream: Id, id: Id): Task | null
  /** `position` is the task's place in the engine's order. */
  upsertTask(task: Task, facts: TaskFacts, position: number): boolean
  /** Sets only the waiting mark. True when it changed. */
  setTaskWaiting(workstream: Id, id: Id, waiting: boolean): boolean
  deleteTask(workstream: Id, id: Id): void
  /** The task with its facts and all its attempts, newest first. */
  taskDetail(workstream: Id, id: Id): TaskDetail | null

  // Attempts.
  upsertAttempt(workstream: Id, a: Attempt): boolean
  attempt(workstream: Id, id: number): Attempt | null
  /** Attempts of one task, newest first. */
  attempts(workstream: Id, task: Id): Attempt[]
  /** The newest attempts of a project, newest first. */
  lastAttempts(workstream: Id, limit: number): Attempt[]
  /** The newest attempt of a task. */
  latestAttempt(workstream: Id, task: Id): Attempt | null
  /** Ids of attempts last stored as running. */
  runningAttempts(workstream: Id): number[]
  /** Every attempt of the workstream, lowest id first, with only what seating needs. */
  seatRows(workstream: Id): { id: number; role: string; started: Millis; ended: Millis | null; agent: Id }[]
  /** Agents that hold or held the task, newest first. */
  taskAgents(workstream: Id, task: Id): Id[]
  /** Per agent: accepted and refused attempts and its latest attempt. */
  agentFacts(workstream: Id): AgentFacts[]

  // Agents.
  agents(workstream: Id): Agent[]
  agent(workstream: Id, id: Id): Agent | null
  upsertAgent(a: Agent): boolean

  // Messages.
  message(id: Id): Message | null
  /** Inserts, or updates the message with the same id in place (it keeps its position). */
  upsertMessage(m: Message): boolean
  /** One page, oldest first inside the page. `more` is true when older messages exist. */
  messages(workstream: Id, q: MessageQuery): Page<Message>
  /** The latest message this author wrote in this thread. */
  lastMessage(workstream: Id, author: Id, thread: Id): Message | null
  /** The newest message in a thread, whoever wrote it. */
  lastInThread(workstream: Id, thread: Id): Message | null
  messageCount(workstream: Id): number

  // Decisions.
  /** False when a decision with this id already exists. */
  insertDecision(d: Decision): boolean
  /** Newest first, optionally only those at or after `since`. */
  decisions(workstream: Id, since?: Millis): Decision[]

  // Attention.
  /** Newest first. With `openOnly`, only unresolved items. */
  attention(workstream: Id, openOnly?: boolean): Attention[]
  attentionItem(id: Id): Attention | null
  upsertAttention(a: Attention): boolean
  /** Marks an open item resolved and returns it. Null when it does not exist or is already resolved. */
  resolveAttention(id: Id, by: string, answer: string | null, at: Millis): Attention | null

  // Tokens. Only the SHA-256 of a token is stored.
  /**
   * A sign-in. Without `of` it belongs to the person with the name in `info.user`, who is made when there is none. With `of.person` it is a device of
   * somebody who is here. The role of somebody who is here never changes by it: a sign-in does no more than its person, and setRole in people/book.ts is
   * the only way to give somebody more.
   */
  insertToken(info: TokenInfo, hash: string, of?: TokenOf): void
  /** The role is the lower one of the sign-in's and the person's, and `user` is the person's name. */
  tokens(): TokenInfo[]
  /** Every token with its hash, for a constant-time comparison by the caller. */
  tokenHashes(): { info: TokenInfo; hash: string }[]
  touchToken(id: Id, used: Millis): void
  /** False when the token does not exist or was revoked before. */
  revokeToken(id: Id, at?: Millis): boolean

  // Pairing codes. Only the SHA-256 of a code is stored.
  insertPairing(p: Pairing): void
  /** Uses up a code. Returns it once, when it exists, is unused and has not expired at `now`; null otherwise. */
  claimPairing(hash: string, now: Millis): Pairing | null
  /** Removes used and expired codes, and ends every invite whose time is over. */
  prunePairings(now: Millis): void

  // Audit log, append-only.
  audit(entry: Omit<AuditEntry, "id">): AuditEntry
  /** Newest first, optionally only entries with an id below `before`. */
  auditLog(q: { before?: number; limit: number }): AuditEntry[]
}

// One entry per schema version, applied in order and never edited afterwards. What SQL alone cannot say is a function.
const MIGRATIONS: (string | ((db: Database) => void))[] = [
  `
  CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  CREATE TABLE workstream(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, engine TEXT NOT NULL, repo TEXT NOT NULL, branch TEXT NOT NULL,
    state TEXT NOT NULL, reason TEXT NOT NULL, counts TEXT NOT NULL, waiting INTEGER NOT NULL, working INTEGER NOT NULL,
    spend_today REAL NOT NULL, spend_cap REAL, spend_total REAL NOT NULL, synced INTEGER NOT NULL,
    direction TEXT NOT NULL DEFAULT '', state_since INTEGER NOT NULL DEFAULT 0, epoch TEXT NOT NULL DEFAULT ''
  ) STRICT;

  CREATE TABLE task(
    workstream TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, stage TEXT NOT NULL,
    waiting INTEGER NOT NULL, reason TEXT NOT NULL, blocked_by TEXT NOT NULL, agents TEXT NOT NULL,
    cost REAL NOT NULL, tokens INTEGER NOT NULL, tries INTEGER NOT NULL, updated INTEGER NOT NULL,
    goal TEXT NOT NULL, accept TEXT NOT NULL, paths TEXT NOT NULL, commit_id TEXT NOT NULL,
    has_patch INTEGER NOT NULL, has_tests INTEGER NOT NULL, position INTEGER NOT NULL,
    PRIMARY KEY(workstream, id)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE attempt(
    workstream TEXT NOT NULL, id INTEGER NOT NULL, task TEXT NOT NULL, kind TEXT NOT NULL, role TEXT NOT NULL,
    agent TEXT NOT NULL, model TEXT NOT NULL, harness TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER,
    outcome TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL, cost REAL NOT NULL, tokens INTEGER NOT NULL,
    PRIMARY KEY(workstream, id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX attempt_task ON attempt(workstream, task, id);
  CREATE INDEX attempt_agent ON attempt(workstream, agent, id);
  CREATE INDEX attempt_running ON attempt(workstream, id) WHERE outcome = 'running';

  CREATE TABLE agent(
    workstream TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, model TEXT NOT NULL,
    harness TEXT NOT NULL, state TEXT NOT NULL, activity TEXT NOT NULL, task TEXT, since INTEGER NOT NULL,
    done INTEGER NOT NULL, refused INTEGER NOT NULL,
    PRIMARY KEY(workstream, id)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE message(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, workstream TEXT NOT NULL, thread TEXT NOT NULL,
    kind TEXT NOT NULL, author TEXT NOT NULL, recipients TEXT NOT NULL, body TEXT NOT NULL, evidence TEXT NOT NULL,
    has_commit INTEGER NOT NULL, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX message_time ON message(workstream, at, seq);
  CREATE INDEX message_thread ON message(workstream, thread, at, seq);
  CREATE INDEX message_author ON message(workstream, author, thread, seq);

  CREATE TABLE decision(
    id TEXT PRIMARY KEY, workstream TEXT NOT NULL, task TEXT, class TEXT NOT NULL, by_agent TEXT NOT NULL,
    summary TEXT NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX decision_time ON decision(workstream, at);

  CREATE TABLE attention(
    id TEXT PRIMARY KEY, workstream TEXT NOT NULL, kind TEXT NOT NULL, class TEXT NOT NULL, task TEXT,
    title TEXT NOT NULL, body TEXT NOT NULL, options TEXT NOT NULL, opened INTEGER NOT NULL,
    resolved INTEGER, resolved_by TEXT, answer TEXT
  ) STRICT;
  CREATE INDEX attention_open ON attention(workstream, opened) WHERE resolved IS NULL;

  CREATE TABLE chat_session(
    id TEXT PRIMARY KEY, workstream TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX chat_session_ws ON chat_session(workstream, updated);

  CREATE TABLE chat_message(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
    session TEXT NOT NULL REFERENCES chat_session(id) ON DELETE CASCADE,
    role TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL, steps TEXT NOT NULL, state TEXT NOT NULL,
    error TEXT NOT NULL, cost REAL NOT NULL, model TEXT NOT NULL, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX chat_message_session ON chat_message(session, seq);

  CREATE TABLE proposal(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
    message TEXT NOT NULL REFERENCES chat_message(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, state TEXT NOT NULL, note TEXT NOT NULL,
    action TEXT NOT NULL
  ) STRICT;
  CREATE INDEX proposal_message ON proposal(message, seq);

  CREATE TABLE token(
    id TEXT PRIMARY KEY, label TEXT NOT NULL, role TEXT NOT NULL, user TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
    created INTEGER NOT NULL, used INTEGER, revoked INTEGER NOT NULL DEFAULT 0
  ) STRICT;

  CREATE TABLE pairing(
    hash TEXT PRIMARY KEY, created INTEGER NOT NULL, expires INTEGER NOT NULL, by_user TEXT NOT NULL, claimed INTEGER
  ) STRICT;

  CREATE TABLE audit(
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, via TEXT NOT NULL,
    action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL
  ) STRICT;
  `,
  // 2: the audit log says which token acted and from which address. Rows from before say neither.
  `
  ALTER TABLE audit ADD COLUMN token TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN token_label TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN token_role TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN source TEXT NOT NULL DEFAULT '';
  `,
  // 3: people with ids of their own, devices, invites, notices, what is shown outside and what left. Every sign-in from before gets its person.
  db => {
    db.exec(PEOPLE)
    adopt(db)
  },
  // 4: conversations that only one person reads, the model of one, and until where the Orchestrator knew what happened when it last spoke. And what
  // the sign-in of whoever wrote a message may do, so that an answer that is written after a restart may do no more.
  `
  ALTER TABLE chat_session ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_session ADD COLUMN model TEXT;
  ALTER TABLE chat_session ADD COLUMN mark TEXT;
  ALTER TABLE chat_session ADD COLUMN spoke INTEGER;
  ALTER TABLE chat_message ADD COLUMN may TEXT;
  `,
  // 5: a pairing code of protocol 1 knows who made it, so that it ends with them. Those from before live for five minutes and are not kept.
  `
  DELETE FROM pairing;
  ALTER TABLE pairing ADD COLUMN person TEXT;
  ALTER TABLE pairing ADD COLUMN device TEXT;
  `,
  // 6: a question about a call to a service outside has the card with exactly what is sent.
  "ALTER TABLE attention ADD COLUMN card TEXT",
]

/** The schema version this code needs. */
export const SCHEMA_VERSION = MIGRATIONS.length

export type Row = Record<string, any>
export type Bind = string | number | null

const ROLES: Role[] = ["viewer", "member", "owner"]
const TOKENS = "SELECT t.*, p.name person_name, p.role person_role FROM token t LEFT JOIN person p ON p.id=t.person ORDER BY t.created, t.id"
const STATUSES: TaskStatus[] = ["todo", "in_progress", "in_review", "done", "canceled"]
const CHANNEL_KINDS: Record<Exclude<Channel, "all">, MessageKind[]> = {
  reviews: ["finding"],
  decisions: ["decision"],
  merges: ["done"],
  blockers: ["objection", "question"],
}

/** Opens (and creates or upgrades) the store at `path`. Use ":memory:" for a store that is gone when closed. */
export function openStore(path: string): Store {
  // Conversations and questions are for whoever runs the service, not for everybody with an account on the computer. SQLite gives its other files the same mode.
  if (path !== ":memory:") { closeSync(openSync(path, "a", 0o600)); chmodSync(path, 0o600) }
  const db = new Database(path, { create: true, strict: true })
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;")
  migrate(db)

  const all = (sql: string, ...args: Bind[]) => db.query<Row, Bind[]>(sql).all(...args)
  const one = (sql: string, ...args: Bind[]) => db.query<Row, Bind[]>(sql).get(...args)
  const run = (sql: string, ...args: Bind[]) => db.query<Row, Bind[]>(sql).run(...args).changes

  /**
   * INSERT, or UPDATE when a compared column differs. Returns whether the row changed.
   * Columns in `quiet` are written on change but never count as one.
   */
  const upsert = (table: string, keys: string[], row: Record<string, Bind>, quiet: string[] = []): boolean => {
    const names = Object.keys(row)
    const rest = names.filter(n => !keys.includes(n))
    const compared = rest.filter(n => !quiet.includes(n))
    const sql = `INSERT INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")})
      ON CONFLICT(${keys.join(",")}) DO UPDATE SET ${rest.map(n => `${n}=excluded.${n}`).join(",")}
      WHERE ${compared.map(n => `${table}.${n} IS NOT excluded.${n}`).join(" OR ")}`
    return run(sql, ...names.map(n => row[n]!)) > 0
  }

  // Savepoints, so a transaction inside a transaction joins the outer one.
  let depth = 0
  const unsure = new Map<Id, string>()
  const asShown = (w: Workstream): Workstream => (unsure.has(w.id) ? { ...w, state: "unreachable", reason: unsure.get(w.id)!, working: 0 } : w)
  const transaction = <T>(fn: () => T): T => {
    const at = depth, name = `sp${at}`
    db.exec(at ? `SAVEPOINT ${name}` : "BEGIN IMMEDIATE")
    depth = at + 1
    try {
      const result = fn()
      db.exec(at ? `RELEASE ${name}` : "COMMIT")
      return result
    } catch (error) {
      // On a full disk SQLite has ended the whole transaction already, and there is nothing left to take back. What went wrong first is what is told.
      try { if (db.inTransaction) db.exec(at ? `ROLLBACK TO ${name}; RELEASE ${name}` : "ROLLBACK") } catch {}
      throw error
    } finally {
      depth = at
    }
  }

  const proposalsOf = (message: Id): Proposal[] =>
    all("SELECT * FROM proposal WHERE message=? ORDER BY seq", message).map(toProposal)
  const toChatMessage = (r: Row): ChatMessage => ({
    id: r.id,
    session: r.session,
    role: r.role,
    author: r.author,
    body: r.body,
    steps: JSON.parse(r.steps),
    proposals: proposalsOf(r.id),
    state: r.state,
    error: r.error,
    cost: r.cost,
    model: r.model,
    at: r.at,
  })

  /** The person that a sign-in with only a name belongs to. */
  const personNamed = (t: TokenInfo): Id => {
    const found = one("SELECT id FROM person WHERE removed IS NULL AND lower(trim(name))=lower(trim(?)) ORDER BY added, rowid LIMIT 1", t.user)
    if (found) return found.id
    const id = idFrom(t.user, id => one("SELECT 1 FROM person WHERE id=?", id) !== null)
    run("INSERT INTO person VALUES(?,?,?,?,NULL)", id, t.user, t.role, t.created)
    return id
  }

  const store: Store = {
    close: () => db.close(),
    sql: { all: all as Sql["all"], one: one as Sql["one"], run },
    forgetChats() { run("DELETE FROM chat_session"); db.exec("PRAGMA wal_checkpoint(TRUNCATE)") },
    settle: () => db.exec("PRAGMA wal_checkpoint(PASSIVE)"),
    transaction,

    get: key => one("SELECT value FROM kv WHERE key=?", key)?.value ?? null,
    set: (key, value) => void run("INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, value),
    unset: key => void run("DELETE FROM kv WHERE key=?", key),
    cursor: (ws, name) => Number(store.get(`cursor:${ws}:${name}`) ?? 0),
    setCursor: (ws, name, value) => store.set(`cursor:${ws}:${name}`, String(value)),

    workstreams: () => all("SELECT * FROM workstream ORDER BY name, id").map(r => asShown(toWorkstream(r))),
    workstream: id => {
      const found = store.copied(id)
      return found && asShown(found)
    },
    copied: id => {
      const r = one("SELECT * FROM workstream WHERE id=?", id)
      return r ? toWorkstream(r) : null
    },
    unsure: (id, why) => void (why === null ? unsure.delete(id) : unsure.set(id, why)),
    upsertWorkstream: w => {
      const counts = JSON.stringify(Object.fromEntries(STATUSES.map(s => [s, w.counts[s] ?? 0])))
      const changed = upsert(
        "workstream",
        ["id"],
        {
          id: w.id, name: w.name, engine: w.engine, repo: w.repo, branch: w.branch, state: w.state, reason: w.reason,
          counts, waiting: w.waiting, working: w.working, spend_today: w.spend.today, spend_cap: w.spend.cap,
          spend_total: w.spend.total, synced: w.synced,
        },
        ["synced"],
      )
      if (!changed) run("UPDATE workstream SET synced=? WHERE id=?", w.synced, w.id)
      return changed
    },
    workstreamExtra: id => {
      const r = one("SELECT direction, state_since, epoch FROM workstream WHERE id=?", id)
      return { direction: r?.direction ?? "", stateSince: r?.state_since ?? 0, epoch: r?.epoch ?? "" }
    },
    setWorkstreamExtra: (id, x) => {
      if (x.direction !== undefined) run("UPDATE workstream SET direction=? WHERE id=?", x.direction, id)
      if (x.stateSince !== undefined) run("UPDATE workstream SET state_since=? WHERE id=?", x.stateSince, id)
      if (x.epoch !== undefined) run("UPDATE workstream SET epoch=? WHERE id=?", x.epoch, id)
    },
    clearEngineData: ws =>
      transaction(() => {
        for (const table of ["task", "attempt", "agent", "message", "decision", "attention"]) run(`DELETE FROM ${table} WHERE workstream=?`, ws)
        // "\" escapes, so a "_" or "%" in the id matches only itself.
        run("DELETE FROM kv WHERE key LIKE ? ESCAPE '\\'", `cursor:${escapeLike(ws)}:%`)
      }),

    tasks: ws => all("SELECT * FROM task WHERE workstream=? ORDER BY position, id", ws).map(toTask),
    task: (ws, id) => {
      const r = one("SELECT * FROM task WHERE workstream=? AND id=?", ws, id)
      return r ? toTask(r) : null
    },
    upsertTask: (t, f, position) =>
      upsert("task", ["workstream", "id"], {
        workstream: t.workstream, id: t.id, title: t.title, status: t.status, stage: t.stage, waiting: t.waiting ? 1 : 0,
        reason: t.reason, blocked_by: JSON.stringify(t.blockedBy), agents: JSON.stringify(t.agents), cost: t.cost,
        tokens: t.tokens, tries: t.tries, updated: t.updated, goal: f.goal, accept: JSON.stringify(f.accept),
        paths: JSON.stringify(f.paths), commit_id: f.commit, has_patch: f.hasPatch ? 1 : 0, has_tests: f.hasTests ? 1 : 0,
        position,
      }),
    setTaskWaiting: (ws, id, waiting) => run("UPDATE task SET waiting=?1 WHERE workstream=?2 AND id=?3 AND waiting<>?1", waiting ? 1 : 0, ws, id) > 0,
    deleteTask: (ws, id) => void run("DELETE FROM task WHERE workstream=? AND id=?", ws, id),
    taskDetail: (ws, id) => {
      const r = one("SELECT * FROM task WHERE workstream=? AND id=?", ws, id)
      if (!r) return null
      return {
        task: toTask(r),
        goal: r.goal,
        accept: JSON.parse(r.accept),
        paths: JSON.parse(r.paths),
        attempts: store.attempts(ws, id),
        commit: r.commit_id,
        hasPatch: !!r.has_patch,
        hasTests: !!r.has_tests,
      }
    },

    upsertAttempt: (ws, a) =>
      upsert("attempt", ["workstream", "id"], {
        workstream: ws, id: a.id, task: a.task, kind: a.kind, role: a.role, agent: a.agent, model: a.model,
        harness: a.harness, started: a.started, ended: a.ended, outcome: a.outcome, reason: a.reason, detail: a.detail,
        cost: a.cost, tokens: a.tokens,
      }),
    attempt: (ws, id) => {
      const r = one("SELECT * FROM attempt WHERE workstream=? AND id=?", ws, id)
      return r ? toAttempt(r) : null
    },
    lastAttempts: (ws, limit) => all("SELECT * FROM attempt WHERE workstream=? ORDER BY id DESC LIMIT ?", ws, limit).map(toAttempt),
    attempts: (ws, task) => all("SELECT * FROM attempt WHERE workstream=? AND task=? ORDER BY id DESC", ws, task).map(toAttempt),
    latestAttempt: (ws, task) => {
      const r = one("SELECT * FROM attempt WHERE workstream=? AND task=? ORDER BY id DESC LIMIT 1", ws, task)
      return r ? toAttempt(r) : null
    },
    runningAttempts: ws => all("SELECT id FROM attempt WHERE workstream=? AND outcome='running' ORDER BY id", ws).map(r => r.id),
    seatRows: ws => all("SELECT id, role, started, ended, agent FROM attempt WHERE workstream=? ORDER BY id", ws) as any,
    // Both name their index: left alone, the planner walks every attempt of the workstream.
    taskAgents: (ws, task) =>
      all("SELECT agent FROM attempt INDEXED BY attempt_task WHERE workstream=? AND task=? GROUP BY agent ORDER BY max(id) DESC", ws, task).map(r => r.agent),
    // With a lone max(), SQLite takes the other columns from the row that holds the maximum.
    agentFacts: ws =>
      all(
        `SELECT *, max(id) latest, sum(outcome='accepted') done, sum(outcome='rejected') refused
         FROM attempt INDEXED BY attempt_agent WHERE workstream=? GROUP BY agent ORDER BY agent`,
        ws,
      ).map(r => ({ agent: r.agent, role: r.role, done: r.done, refused: r.refused, latest: toAttempt(r) })),

    agents: ws => all("SELECT * FROM agent WHERE workstream=? ORDER BY role, length(id), id", ws).map(toAgent),
    agent: (ws, id) => {
      const r = one("SELECT * FROM agent WHERE workstream=? AND id=?", ws, id)
      return r ? toAgent(r) : null
    },
    upsertAgent: a =>
      upsert("agent", ["workstream", "id"], {
        workstream: a.workstream, id: a.id, name: a.name, role: a.role, model: a.model, harness: a.harness, state: a.state,
        activity: a.activity, task: a.task, since: a.since, done: a.done, refused: a.refused,
      }),

    message: id => {
      const r = one("SELECT * FROM message WHERE id=?", id)
      return r ? toMessage(r) : null
    },
    upsertMessage: m =>
      upsert("message", ["id"], {
        id: m.id, workstream: m.workstream, thread: m.thread, kind: m.kind, author: m.author,
        recipients: JSON.stringify(m.to), body: m.body, evidence: JSON.stringify(m.evidence),
        has_commit: m.evidence.some(e => e.kind === "commit") ? 1 : 0, at: m.at,
      }),
    messages: (ws, q) => {
      const where = ["m.workstream=?"]
      const args: Bind[] = [ws]
      if (q.thread !== undefined) where.push("m.thread=?"), args.push(q.thread)
      if (q.channel && q.channel !== "all") {
        const kinds = CHANNEL_KINDS[q.channel]
        where.push(`m.kind IN (${kinds.map(() => "?").join(",")})`), args.push(...kinds)
        if (q.channel === "merges") where.push("m.has_commit=1")
      }
      if (q.agent !== undefined)
        where.push("(m.author=? OR EXISTS (SELECT 1 FROM json_each(m.recipients) WHERE value=?))"), args.push(q.agent, q.agent)
      if (q.text) where.push("m.body LIKE ? ESCAPE '\\'"), args.push(`%${escapeLike(q.text)}%`)
      if (q.before !== undefined) where.push("(m.at, m.seq) < (SELECT at, seq FROM message WHERE id=?)"), args.push(q.before)
      if (q.beforeAt !== undefined) where.push("m.at < ?"), args.push(q.beforeAt)
      const limit = Math.max(1, Math.min(500, Math.trunc(q.limit) || 1))
      const rows = all(`SELECT m.* FROM message m WHERE ${where.join(" AND ")} ORDER BY m.at DESC, m.seq DESC LIMIT ?`, ...args, limit + 1)
      return { items: rows.slice(0, limit).reverse().map(toMessage), more: rows.length > limit }
    },
    lastMessage: (ws, author, thread) => {
      const r = one("SELECT * FROM message WHERE workstream=? AND author=? AND thread=? ORDER BY seq DESC LIMIT 1", ws, author, thread)
      return r ? toMessage(r) : null
    },
    lastInThread: (ws, thread) => {
      const r = one("SELECT * FROM message WHERE workstream=? AND thread=? ORDER BY at DESC, seq DESC LIMIT 1", ws, thread)
      return r ? toMessage(r) : null
    },
    messageCount: ws => one("SELECT count(*) n FROM message WHERE workstream=?", ws)!.n,

    insertDecision: d =>
      run(
        "INSERT OR IGNORE INTO decision(id, workstream, task, class, by_agent, summary, why, at) VALUES(?,?,?,?,?,?,?,?)",
        d.id, d.workstream, d.task, d.class, d.by, d.summary, d.why, d.at,
      ) > 0,
    decisions: (ws, since = 0) => all("SELECT * FROM decision WHERE workstream=? AND at>=? ORDER BY at DESC, id DESC", ws, since).map(toDecision),

    attention: (ws, openOnly = false) =>
      all(`SELECT * FROM attention WHERE workstream=? ${openOnly ? "AND resolved IS NULL" : ""} ORDER BY opened DESC, id`, ws).map(toAttention),
    attentionItem: id => {
      const r = one("SELECT * FROM attention WHERE id=?", id)
      return r ? toAttention(r) : null
    },
    upsertAttention: a =>
      upsert("attention", ["id"], {
        id: a.id, workstream: a.workstream, kind: a.kind, class: a.class, task: a.task, title: a.title, body: a.body,
        options: JSON.stringify(a.options), opened: a.opened, resolved: a.resolved, resolved_by: a.resolvedBy, answer: a.answer, needs: a.needs ?? null, card: a.card ? JSON.stringify(a.card) : null,
      }),
    resolveAttention: (id, by, answer, at) => {
      const done = run("UPDATE attention SET resolved=?, resolved_by=?, answer=? WHERE id=? AND resolved IS NULL", at, by, answer, id)
      return done ? store.attentionItem(id) : null
    },

    insertChatSession: (s, of = { person: null }) =>
      void run("INSERT INTO chat_session(id, workstream, title, created, updated, person, private) VALUES(?,?,?,?,?,?,?)", s.id, s.workstream, s.title, s.created, s.updated, of.person, of.private ? 1 : 0),
    chatSessions: ws => all("SELECT id, workstream, title, created, updated FROM chat_session WHERE workstream=? ORDER BY updated DESC, id", ws) as ChatSession[],
    chatSession: id => one("SELECT id, workstream, title, created, updated FROM chat_session WHERE id=?", id) as ChatSession | null,
    updateChatSession: (id, change) => {
      for (const field of ["title", "updated", "model", "mark", "spoke"] as const) if (change[field] !== undefined) run(`UPDATE chat_session SET ${field}=? WHERE id=?`, change[field] as Bind, id)
      if (change.private !== undefined) run("UPDATE chat_session SET private=? WHERE id=?", change.private ? 1 : 0, id)
    },
    removeChatSession: id => void run("DELETE FROM chat_session WHERE id=?", id),
    chatRow: id => { const r = one("SELECT person, private, model, mark, spoke FROM chat_session WHERE id=?", id); return r && { person: r.person, private: r.private === 1, model: r.model, mark: r.mark, spoke: r.spoke } },
    chatSpoke: ws => one("SELECT mark, spoke FROM chat_session WHERE workstream=? AND private=0 AND mark IS NOT NULL ORDER BY spoke DESC LIMIT 1", ws) as Pick<ChatRow, "mark" | "spoke"> | null,
    readsChat: (id, person) => { const r = one("SELECT person, private FROM chat_session WHERE id=?", id); return r !== null && (r.private === 0 || r.person === person) },
    chatOwner: id => (one("SELECT person, (SELECT author FROM chat_message WHERE session=chat_session.id AND role='user' ORDER BY seq LIMIT 1) name FROM chat_session WHERE id=?", id) ?? { person: null, name: null }) as { person: Id | null; name: string | null },
    upsertChatMessage: (m, by) => {
      upsert("chat_message", ["id"], {
        id: m.id, session: m.session, role: m.role, author: m.author, body: m.body, steps: JSON.stringify(m.steps),
        state: m.state, error: m.error, cost: m.cost, model: m.model, at: m.at,
      })
      if (by) run("UPDATE chat_message SET person=?, may=? WHERE id=?", by.person, by.may ?? null, m.id)
    },
    chatMessage: id => {
      const r = one("SELECT * FROM chat_message WHERE id=?", id)
      return r ? toChatMessage(r) : null
    },
    chatMessages: session => all("SELECT * FROM chat_message WHERE session=? ORDER BY seq", session).map(toChatMessage),
    chatAsked: message => one("SELECT id, person, may, author name, body FROM chat_message WHERE role='user' AND session=(SELECT session FROM chat_message WHERE id=?1) AND seq<=(SELECT seq FROM chat_message WHERE id=?1) ORDER BY seq DESC LIMIT 1", message) as ReturnType<Chats["chatAsked"]>,
    removeChatMessages: ids => { for (const id of ids) run("DELETE FROM chat_message WHERE id=?", id) },
    orderChatMessages: ids => transaction(() => {
      const seqs = all(`SELECT seq FROM chat_message WHERE id IN (${ids.map(() => "?").join(",") || "''"}) ORDER BY seq`, ...ids).map(r => r.seq as number)
      for (const id of ids) run("UPDATE chat_message SET seq=-seq WHERE id=?", id)
      ids.forEach((id, i) => run("UPDATE chat_message SET seq=? WHERE id=?", seqs[i]!, id))
    }),
    openChatAnswers: () => all("SELECT id FROM chat_message WHERE state='streaming' ORDER BY seq").map(r => r.id as Id),
    addProposal: (message, p, action) =>
      void run(
        "INSERT INTO proposal(id, message, kind, title, detail, state, note, action) VALUES(?,?,?,?,?,?,?,?)",
        p.id, message, p.kind, p.title, p.detail, p.state, p.note, JSON.stringify(action),
      ),
    proposal: id => {
      const r = one("SELECT p.*, c.session FROM proposal p JOIN chat_message c ON c.id=p.message WHERE p.id=?", id)
      return r ? { proposal: toProposal(r), session: r.session, message: r.message, action: JSON.parse(r.action) } : null
    },
    setProposal: (id, state, note, change = {}) => {
      run("UPDATE proposal SET state=?, note=?, title=ifnull(?, title), action=ifnull(?, action) WHERE id=?", state, note, change.title ?? null, change.action === undefined ? null : JSON.stringify(change.action), id)
      return store.proposal(id)?.proposal ?? null
    },
    openProposals: ({ chat, workstream }) =>
      all("SELECT p.id, p.action, c.session chat FROM proposal p JOIN chat_message c ON c.id=p.message JOIN chat_session s ON s.id=c.session WHERE p.state='open' AND (?1 IS NULL OR s.id=?1) AND (?2 IS NULL OR s.workstream=?2) ORDER BY p.seq DESC", chat ?? null, workstream ?? null)
        .map(r => ({ id: r.id, chat: r.chat, action: JSON.parse(r.action) })),
    newChatId: () => randomUUID(),
    chatWrite: transaction,

    insertToken: (t, hash, of = {}) =>
      transaction(() => {
        const person = of.person ?? personNamed(t)
        run(
          "INSERT INTO token(id, label, role, user, hash, created, used, revoked, person, surface, way, login, invite, invited_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          t.id, t.label, t.role, t.user, hash, t.created, t.used, t.revoked ? 1 : 0, person, of.surface ?? "browser", of.way ?? "https", of.login ?? null, of.invite ?? null, of.invitedBy ?? null,
        )
      }),
    tokens: () => all(TOKENS).map(toToken),
    tokenHashes: () => all(TOKENS).map(r => ({ info: toToken(r), hash: r.hash })),
    touchToken: (id, used) => void run("UPDATE token SET used=? WHERE id=?", used, id),
    revokeToken: (id, at = Date.now()) => run("UPDATE token SET revoked=1, signed_out=? WHERE id=? AND revoked=0", at, id) > 0,

    insertPairing: p => void run("INSERT INTO pairing(hash, created, expires, by_user, person, device) VALUES(?,?,?,?,?,?)", p.hash, p.created, p.expires, p.by, p.person, p.device),
    claimPairing: (hash, now) => {
      const r = one("UPDATE pairing SET claimed=?1 WHERE hash=?2 AND claimed IS NULL AND expires>?1 RETURNING *", now, hash)
      return r ? { hash: r.hash, created: r.created, expires: r.expires, by: r.by_user, person: r.person, device: r.device } : null
    },
    prunePairings: now => {
      run("DELETE FROM pairing WHERE claimed IS NOT NULL OR expires<=?", now)
      run("UPDATE invite SET state='ended' WHERE state IN ('open','waits-for-owner','approved') AND ends<=?", now)
    },

    audit: e =>
      toAudit(
        one(
          "INSERT INTO audit(at, actor, via, action, target, detail, token, token_label, token_role, source, person, program, acts_for, ask, request, ok) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *",
          e.at, e.actor, e.via, e.action, e.target, e.detail, e.token?.id ?? "", e.token?.label ?? "", e.token?.role ?? "", e.from,
          e.person ?? "", e.program ?? "", e.for ?? "", e.ask ?? "", e.request ?? "", e.ok === false ? 0 : 1,
        )!,
      ),
    auditLog: q =>
      all(
        "SELECT * FROM audit WHERE id < ? ORDER BY id DESC LIMIT ?",
        q.before ?? Number.MAX_SAFE_INTEGER,
        Math.max(1, Math.min(500, Math.trunc(q.limit) || 1)),
      ).map(toAudit),
  }
  return store
}

function migrate(db: Database) {
  db.exec("CREATE TABLE IF NOT EXISTS migration(version INTEGER PRIMARY KEY, applied INTEGER NOT NULL) STRICT")
  const version = () => (db.query("SELECT coalesce(max(version), 0) v FROM migration").get() as { v: number }).v, at = version()
  if (at > MIGRATIONS.length)
    throw new Error(`The store was written by a newer version (schema ${at}, this version knows ${MIGRATIONS.length}). Update the service.`)
  for (let v = at; v < MIGRATIONS.length; v++)
    db.transaction(() => {
      // The service and a command can open the same record in the same moment. Whoever comes second finds it done.
      if (version() > v) return
      const step = MIGRATIONS[v]!
      if (typeof step === "string") db.exec(step)
      else step(db)
      db.query("INSERT INTO migration VALUES(?, ?)").run(v + 1, Date.now())
    }).immediate()
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, c => "\\" + c)

const toWorkstream = (r: Row): Workstream => ({
  id: r.id,
  name: r.name,
  engine: r.engine,
  repo: r.repo,
  branch: r.branch,
  state: r.state,
  reason: r.reason,
  counts: JSON.parse(r.counts),
  waiting: r.waiting,
  working: r.working,
  spend: { today: r.spend_today, cap: r.spend_cap, total: r.spend_total },
  synced: r.synced,
})

const toTask = (r: Row): Task => ({
  workstream: r.workstream,
  id: r.id,
  title: r.title,
  status: r.status,
  stage: r.stage,
  waiting: !!r.waiting,
  reason: r.reason,
  blockedBy: JSON.parse(r.blocked_by),
  agents: JSON.parse(r.agents),
  cost: r.cost,
  tokens: r.tokens,
  tries: r.tries,
  updated: r.updated,
})

const toAttempt = (r: Row): Attempt => ({
  id: r.id,
  task: r.task,
  kind: r.kind,
  role: r.role,
  agent: r.agent,
  model: r.model,
  harness: r.harness,
  started: r.started,
  ended: r.ended,
  outcome: r.outcome,
  reason: r.reason,
  detail: r.detail,
  cost: r.cost,
  tokens: r.tokens,
})

const toAgent = (r: Row): Agent => ({
  workstream: r.workstream,
  id: r.id,
  name: r.name,
  role: r.role,
  model: r.model,
  harness: r.harness,
  state: r.state,
  activity: r.activity,
  task: r.task,
  since: r.since,
  done: r.done,
  refused: r.refused,
})

const toMessage = (r: Row): Message => ({
  id: r.id,
  workstream: r.workstream,
  thread: r.thread,
  kind: r.kind,
  author: r.author,
  to: JSON.parse(r.recipients),
  body: r.body,
  evidence: JSON.parse(r.evidence),
  at: r.at,
})

const toDecision = (r: Row): Decision => ({
  id: r.id,
  workstream: r.workstream,
  task: r.task,
  class: r.class,
  by: r.by_agent,
  summary: r.summary,
  why: r.why,
  at: r.at,
})

const toAttention = (r: Row): Attention => ({
  id: r.id,
  workstream: r.workstream,
  kind: r.kind,
  class: r.class,
  task: r.task,
  title: r.title,
  body: r.body,
  options: JSON.parse(r.options),
  opened: r.opened,
  resolved: r.resolved,
  resolvedBy: r.resolved_by,
  answer: r.answer,
  ...(r.needs && { needs: r.needs }),
  ...(r.card && { card: JSON.parse(r.card) }),
})

export const toAudit = (r: Row): AuditEntry => ({
  id: r.id, at: r.at, actor: r.actor, token: r.token ? { id: r.token, label: r.token_label, role: r.token_role } : null,
  via: r.via, from: r.source, action: r.action, target: r.target, detail: r.detail,
  ...(r.person && { person: r.person }), ...(r.program && { program: r.program }), ...(r.acts_for && { for: r.acts_for }), ...(r.ask && { ask: r.ask }), ...(r.request && { request: r.request }),
  ...(!r.ok && { ok: false as const }),
})

// The text shown is read from the stored action itself, so a card cannot show anything but what confirming sends.
const toProposal = (r: Row): Proposal => {
  const action = JSON.parse(r.action) as EngineAction
  return { id: r.id, kind: r.kind, title: r.title, detail: r.detail, text: "text" in action ? action.text : "", state: r.state, note: r.note }
}

const toToken = (r: Row): TokenInfo => ({
  id: r.id,
  label: r.label,
  role: r.person_role && ROLES.indexOf(r.person_role) < ROLES.indexOf(r.role) ? r.person_role : r.role,
  user: r.person_name ?? r.user,
  created: r.created,
  used: r.used,
  revoked: !!r.revoked,
})
