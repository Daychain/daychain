// A stand-in for daychaind while working on the app: every route the app calls, and a
// scripted live stream. Run it with `bun dev/mock.ts` (port 4195, or MOCK_PORT).
// It knows only the older /api. For /api/v1 there are two more ways, with the real service and a real engine whose models
// are scripted: `bun dev/mock.ts goals` and `bun dev/mock.ts engine`. dev/factory/start.ts says what each of them has.
//
// For this one:
// Tokens: "dev" signs in as an owner, "member" and "viewer" as those roles.
// MOCK_TICK_MS sets how often the script moves work along (default 4000, 0 turns it off).
// MOCK_TICK_WS names the workstream it moves (default "ledger"; "warehouse" has 300 tasks).
// MOCK_HISTORY puts that many old messages into "warehouse", to scroll back through.
// It keeps everything in memory and never touches a real engine.

import type {
  Agent,
  Attention,
  AuditEntry,
  ChatMessage,
  ChatSession,
  Id,
  Live,
  Me,
  Message,
  Overview,
  Page,
  Proposal,
  Resolve,
  Role,
  Spend,
  Task,
  TaskDetail,
  TokenInfo,
  ToolStep,
} from "@protocol"
import { PROTOCOL } from "@protocol"
import { buildWorld, summarise } from "./mock-data"
import { LONG_TASK, auditTrail, bigDiff, smallDiff } from "./mock-more"

const PORT = Number(process.env.MOCK_PORT ?? 4195)

const way = process.argv[2]
// The service of a made-up factory starts itself once more to copy the factory, as the real one does. It names its own folder then:
// without one this would look in the folder of a real factory.
if (way === "keep:copy" && process.env.DAYCHAIN_HOME) process.exit(await (await import("../../server/src/backup/copy")).copyNow(process.argv.slice(3)))
if (way) {
  const { isWay, start } = await import("./factory/start")
  if (!isWay(way)) {
    console.error(`There is no way called "${way}". There are "goals", "engine", and none at all.`)
    process.exit(2)
  }
  // Goes on until it is stopped. Nothing below is used then.
  await start(way, PORT)
}

const TICK = Number(process.env.MOCK_TICK_MS ?? 4000)
const TICK_WS = process.env.MOCK_TICK_WS ?? "ledger"
const VERSION = "0.1.0-mock"

const world = buildWorld(Date.now())

// Pairing codes are valid for five minutes, or MOCK_PAIR_SECONDS to watch one run out.
const PAIR_MS = Number(process.env.MOCK_PAIR_SECONDS ?? 300) * 1000

const PEOPLE: Record<string, { id: Id; name: string; role: Role }> = {
  dev: { id: "u-robin", name: "Robin", role: "owner" },
  member: { id: "u-sam", name: "Sam", role: "member" },
  viewer: { id: "u-kit", name: "Kit", role: "viewer" },
}
/** Which token record a secret made in this run belongs to. */
const issued = new Map<string, Id>()
const tokens: TokenInfo[] = Object.entries(PEOPLE).map(([label, person], i) => ({
  id: `tok-${i + 1}`,
  label: label === "dev" ? "Desktop" : `${person.name}'s browser`,
  role: person.role,
  user: person.name,
  created: Date.now() - (i + 1) * 86_400_000,
  used: Date.now(),
  revoked: false,
}))

// ── Audit: what the mock was asked to change ─────────────────────────────────

const audit: AuditEntry[] = auditTrail(Date.now())

/** The token record behind a secret. */
const tokenOf = (bearer: string) => tokens.find((t) => t.id === issued.get(bearer)) ?? tokens.find((t) => t.user === PEOPLE[bearer]?.name)!

function note(by: TokenInfo, action: string, target: string, detail: string) {
  audit.push({ id: audit.length + 1, at: Date.now(), actor: by.user, token: { id: by.id, label: by.label, role: by.role }, via: "web", from: "127.0.0.1", action, target, detail })
}

const secret = () => `dc_${Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`
const PAIR_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
let pairing: { code: string; expires: number } | null = null

// ── Live stream ──────────────────────────────────────────────────────────────

type Client = { send: (chunk: string) => void }
const clients = new Set<Client>()
const replay: { id: number; chunk: string }[] = []
let lastId = 0

function publish(event: Live) {
  const id = ++lastId
  const chunk = `id: ${id}\ndata: ${JSON.stringify(event)}\n\n`
  replay.push({ id, chunk })
  if (replay.length > 500) replay.shift()
  for (const client of clients) client.send(chunk)
}

function events(request: Request): Response {
  const after = Number(request.headers.get("Last-Event-ID") ?? NaN)
  const canResume = Number.isFinite(after) && after <= lastId && (replay[0]?.id ?? lastId + 1) <= after + 1
  const encoder = new TextEncoder()
  let client: Client | null = null
  let beat: ReturnType<typeof setInterval> | null = null
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = { send: (chunk) => controller.enqueue(encoder.encode(chunk)) }
      if (canResume) for (const item of replay) if (item.id > after) client.send(item.chunk)
      // Without a usable id the client gets a fresh hello with no id, and loads everything again.
      if (!canResume) client.send(`data: ${JSON.stringify({ type: "hello", protocol: PROTOCOL, at: Date.now() } satisfies Live)}\n\n`)
      clients.add(client)
      beat = setInterval(() => client?.send(": keep-alive\n\n"), 15_000)
    },
    cancel() {
      if (client) clients.delete(client)
      if (beat) clearInterval(beat)
    },
  })
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } })
}

// ── Helpers over the world ───────────────────────────────────────────────────

/** What a team of ten said in the last weeks. */
function history(count: number): Message[] {
  const seats = world.agents.warehouse ?? []
  const said = ["The test runs and fails for the right reason.", "The slot is freed when an order is cancelled. The count is right again after a restart.\n\nOne case is left: two pickers at one slot.", "Accepted. `pick.ts` reads easily and the tests cover what was asked.", "It is merged."]
  return Array.from({ length: count }, (_, i) => ({
    id: `old${i}`, workstream: "warehouse", thread: "general", kind: "progress" as const, author: seats[i % Math.max(1, seats.length)]?.id ?? "system", to: [], body: said[i % said.length]!, evidence: [], at: Date.now() - (count - i) * 240_000,
  }))
}
if (process.env.MOCK_HISTORY) world.messages.warehouse = [...history(Number(process.env.MOCK_HISTORY)), ...(world.messages.warehouse ?? [])]

const findWs = (id: Id) => world.workstreams.find((ws) => ws.id === id)

function refresh(ws: Id) {
  const at = world.workstreams.findIndex((w) => w.id === ws)
  if (at === -1) return
  world.workstreams[at] = summarise(world.workstreams[at]!, world.tasks[ws] ?? [], world.agents[ws] ?? [], world.attention, Date.now())
  publish({ type: "workstream", workstream: world.workstreams[at]! })
}

let messageSerial = 10_000
function say(ws: Id, thread: Id, kind: Message["kind"], author: Id, to: Id[], body: string) {
  const message: Message = { id: `m${++messageSerial}`, workstream: ws, thread, kind, author, to, body, evidence: [], at: Date.now() }
  ;(world.messages[ws] ??= []).push(message)
  publish({ type: "messages", workstream: ws, messages: [message] })
}

// ── The script: work moves along, one small step per tick ────────────────────

const NEXT_STAGE: Record<string, string> = { tests: "code", code: "review", review: "done" }
let tick = 0

function step() {
  const ws = TICK_WS
  const tasks = world.tasks[ws]
  const agents = world.agents[ws]
  if (!tasks || !agents) return
  const agent = (id: Id | undefined) => agents.find((a) => a.id === id)
  const moving = tasks.filter((t) => (t.status === "in_progress" || t.status === "in_review") && !t.waiting && NEXT_STAGE[t.stage])
  const task = moving[tick++ % Math.max(1, moving.length)]
  const changedTasks: Task[] = []
  const changedAgents: Agent[] = []
  const now = Date.now()

  if (task) {
    const worker = agent(task.agents[task.agents.length - 1])
    const next = NEXT_STAGE[task.stage]!
    if (next === "code") {
      Object.assign(task, { stage: "code", updated: now })
      if (worker) Object.assign(worker, { activity: `Writing the code for ${task.id}`, since: now })
      say(ws, task.id, "progress", worker?.id ?? "system", [], "The tests fail for the right reason. Moving on to the code.")
    } else if (next === "review") {
      const reviewer = agents.find((a) => a.role === "reviewer" && a.state === "idle") ?? agents.find((a) => a.role === "reviewer")!
      Object.assign(task, { status: "in_review", stage: "review", updated: now, agents: [reviewer.id, ...task.agents.filter((id) => id !== reviewer.id)] })
      Object.assign(reviewer, { state: "working", task: task.id, activity: `Reviewing the change for ${task.id}`, since: now })
      if (worker) Object.assign(worker, { state: "idle", activity: `Handed ${task.id} to review`, since: now, done: worker.done + 1 })
      changedAgents.push(reviewer)
      say(ws, task.id, "handoff", worker?.id ?? "system", [reviewer.id], "Code is up and the full check passes. Over to review.")
    } else {
      const reviewer = agent(task.agents[0])
      Object.assign(task, { status: "done", stage: "", reason: "", updated: now })
      if (reviewer) {
        Object.assign(reviewer, { state: "idle", activity: `Approved ${task.id}`, since: now, done: reviewer.done + 1 })
        changedAgents.push(reviewer)
      }
      say(ws, task.id, "finding", reviewer?.id ?? "system", worker ? [worker.id] : [], "Approved. The change does what the task asks and nothing more.")
    }
    changedTasks.push(task)
    if (worker) changedAgents.push(worker)
  }

  // An idle worker picks up the next task that is free to start.
  const idle = agents.find((a) => (a.role === "worker" || a.role === "senior") && a.state === "idle")
  const todo = tasks.find((t) => t.status === "todo" && t.stage !== "blocked")
  if (idle && todo && tick % 2 === 0) {
    Object.assign(todo, { status: "in_progress", stage: "tests", updated: now, agents: [idle.id], tries: 1 })
    Object.assign(idle, { state: "working", task: todo.id, activity: `Writing the tests for ${todo.id}`, since: now })
    changedTasks.push(todo)
    changedAgents.push(idle)
    say(ws, todo.id, "kickoff", idle.id, [], "Starting with the tests. I will keep the change inside the paths of the task.")
  }

  if (changedTasks.length) publish({ type: "tasks", workstream: ws, tasks: changedTasks })
  if (changedAgents.length) publish({ type: "agents", workstream: ws, agents: [...new Set(changedAgents)] })
  if (changedTasks.length || changedAgents.length) refresh(ws)
}

if (TICK > 0) setInterval(step, TICK)

// ── The Orchestrator, scripted ───────────────────────────────────────────────

let chatSerial = 0
let proposalSerial = 1
const running = new Map<Id, { stop: () => void }>()
const proposals = new Map<Id, { session: Id; message: Id }>()

type Script = { steps: [tool: string, input: unknown][]; text: string; proposal?: Omit<Proposal, "id" | "state" | "note">; fail?: string }

function scriptFor(ws: Id, text: string): Script {
  const tasks = world.tasks[ws] ?? []
  const agents = world.agents[ws] ?? []
  const lower = text.toLowerCase()
  if (lower.includes("fail")) return { steps: [["list_tasks", {}]], text: "", fail: "The Orchestrator stopped before it could answer: the model did not respond in time." }
  if (lower.includes("pause")) {
    const working = agents.filter((a) => a.state === "working").length
    return {
      steps: [["list_attention", {}], ["get_spend", {}], ["propose_action", { kind: "pause" }]],
      text: "I can pause it. Agents finish the step they are on and start nothing new; work in review stays where it is.",
      proposal: { kind: "pause", title: "Pause the engine", detail: `${working} agents finish their current step. Nothing new starts until you resume.`, text: "" },
    }
  }
  if (lower.includes("idea")) {
    const idea = "Send a reminder the day before an appointment.\nOne message, with a link to move or cancel it."
    return {
      steps: [["list_tasks", {}], ["propose_action", { kind: "idea" }]],
      text: "Nothing in the plan covers this yet. I can add it as an idea; the director decides where it goes.",
      proposal: { kind: "idea", title: "Add an idea to the plan", detail: "No task covers reminders yet.", text: idea },
    }
  }
  if (lower.includes("block")) {
    const blocked = tasks.filter((t) => t.stage === "blocked").slice(0, 4)
    return {
      steps: [...blocked.map((t): [string, unknown] => ["get_task", { task: t.id }]), ["search_messages", { query: "full check fails" }]],
      text: `${blocked.length} tasks are blocked.\n\n${blocked.map((t) => `- **${t.id}** ${t.title}: ${t.reason || "waiting for an earlier task"}.`).join("\n")}\n\nOnly one of them needs attention from the team, and none needs you.`,
    }
  }
  if (lower.includes("who") || lower.includes("agent") || lower.includes("working")) {
    const working = agents.filter((a) => a.state === "working")
    return {
      steps: [["list_agents", { agents: working.map((a) => a.id) }]],
      text: `${working.length} agents are working.\n\n| Agent | Task | Doing |\n|---|---|---|\n${working.map((a) => `| ${a.name} | ${a.task ?? ""} | ${a.activity} |`).join("\n")}`,
    }
  }
  if (lower.includes("today") || lower.includes("summar")) {
    const done = tasks.filter((t) => t.status === "done").sort((a, b) => b.updated - a.updated).slice(0, 3)
    return {
      steps: [["list_tasks", { status: "done" }], ["list_decisions", {}], ["get_spend", {}]],
      text: `Today so far:\n\n1. ${done.map((t) => `${t.id} merged`).join(", ")}.\n2. Grace kept the torn-write task (T2-03.2) and asked for a rename-based write.\n3. Spend is at $${findWs(ws)?.spend.today.toFixed(2)} of the $40.00 cap.\n\nThe code for the fix is short:\n\n\`\`\`ts\nawait write(tmp, snapshot)\nawait rename(tmp, path)\n\`\`\``,
    }
  }
  const open = world.attention.filter((a) => a.workstream === ws && a.resolved === null)
  return {
    steps: [["list_attention", {}], ["list_tasks", { status: "in_review" }]],
    text: open.length
      ? `${open.length === 1 ? "One thing waits" : `${open.length} things wait`} on you.\n\n${open.map((a) => `- ${a.title}${a.task ? ` (${a.task})` : ""}`).join("\n")}\n\nEverything else is moving without you. Open the Inbox to answer.`
      : "Nothing waits on you. Five tasks are in review and the agents are handling them.",
  }
}

function reply(ws: Id, session: ChatSession, text: string, author: string): { user: ChatMessage; reply: ChatMessage } {
  const now = Date.now()
  const blank = { session: session.id, steps: [], proposals: [], error: "", cost: 0, model: "" }
  const user: ChatMessage = { ...blank, id: `u${++chatSerial}`, role: "user", author, body: text, state: "done", at: now }
  const answer: ChatMessage = { ...blank, id: `r${chatSerial}`, role: "orchestrator", author: "Orchestrator", body: "", state: "streaming", model: "sonnet", at: now + 1 }
  const list = (world.chat[session.id] ??= [])
  list.push(user, answer)
  if (list.length === 2) session.title = text.slice(0, 60)
  session.updated = now
  publish({ type: "chat", session: session.id, message: user })
  publish({ type: "chat", session: session.id, message: answer })

  const script = scriptFor(ws, text)
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let stopped = false
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (!stopped) run()
    }, ms)
    timers.add(timer)
  }
  const emit = () => publish({ type: "chat", session: session.id, message: { ...answer, steps: answer.steps.map((s) => ({ ...s })) } })
  const finish = (state: ChatMessage["state"], error = "") => {
    stopped = true
    for (const timer of timers) clearTimeout(timer)
    running.delete(session.id)
    for (const s of answer.steps) s.done = true
    Object.assign(answer, { state, error, cost: 0.03 })
    emit()
  }
  running.set(session.id, { stop: () => finish("stopped") })

  let at = 700
  script.steps.forEach(([tool, input], i) => {
    const toolStep: ToolStep = { id: `${answer.id}-${i + 1}`, tool, input: JSON.stringify(input), done: false, error: false }
    later(at, () => {
      answer.steps.push(toolStep)
      emit()
    })
    at += 550
    later(at, () => {
      toolStep.done = true
      emit()
    })
    at += 150
  })
  if (script.fail) {
    later(at + 400, () => finish("failed", script.fail))
    return { user, reply: answer }
  }
  at += 500
  for (const piece of script.text.match(/\S+\s*/g) ?? []) {
    later(at, () => {
      answer.body += piece
      publish({ type: "chat.delta", session: session.id, message: answer.id, text: piece })
    })
    at += 35
  }
  later(at + 100, () => {
    if (script.proposal) {
      const id = `prop-${++proposalSerial}`
      answer.proposals.push({ ...script.proposal, id, state: "open", note: "" })
      proposals.set(id, { session: session.id, message: answer.id })
    }
    finish("done")
  })
  return { user, reply: answer }
}

function settleProposal(id: Id, state: "confirmed" | "dismissed", who: string): Proposal | null {
  for (const [session, list] of Object.entries(world.chat)) {
    for (const message of list) {
      const proposal = message.proposals.find((p) => p.id === id)
      if (!proposal) continue
      if (proposal.state !== "open") return proposal
      proposal.state = state
      proposal.note = `${state === "confirmed" ? "Confirmed" : "Dismissed"} by ${who}`
      publish({ type: "chat", session, message: { ...message, proposals: message.proposals.map((p) => ({ ...p })) } })
      if (state === "confirmed" && (proposal.kind === "pause" || proposal.kind === "resume")) {
        const ws = findWs(world.sessions.find((s) => s.id === session)?.workstream ?? "")
        if (ws) {
          ws.state = proposal.kind === "pause" ? "paused" : "running"
          ws.reason = proposal.kind === "pause" ? `Paused by ${who}.` : "Working through the plan."
          refresh(ws.id)
        }
      }
      return proposal
    }
  }
  return null
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
const fail = (status: number, error: string) => json({ error }, status)

async function body<T>(request: Request): Promise<Partial<T>> {
  try {
    const value: unknown = await request.json()
    return value && typeof value === "object" ? (value as Partial<T>) : {}
  } catch {
    return {}
  }
}

async function route(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent)
  if (parts[0] !== "api") return new Response("The mock serves /api only. Run the app with `npm run dev`.", { status: 404 })
  const method = request.method
  const path = parts.slice(1)
  const is = (verb: string, ...shape: (string | null)[]) =>
    method === verb && path.length === shape.length && shape.every((part, i) => part === null || part === path[i])

  if (is("GET", "health")) return json({ ok: true, version: VERSION, protocol: PROTOCOL })
  // Like the service: a write is taken as JSON only, also one with nothing to say.
  if (method !== "GET" && !/^application\/json\s*(;|$)/i.test(request.headers.get("Content-Type") ?? "")) return fail(415, "Send the request with Content-Type: application/json.")
  if (is("POST", "pair", "claim")) {
    const { code } = await body<{ code: string; label: string }>(request)
    const given = code?.toUpperCase()
    // "ABCD2345" always works, so the token screen can be tried without an owner session.
    const fresh = !!pairing && pairing.code === given && pairing.expires > Date.now()
    if (!fresh && given !== "ABCD2345") return fail(400, "This code is not valid or has run out.")
    if (fresh) pairing = null
    return json({ token: "member", info: tokens[1]! })
  }

  const bearer = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? ""
  const person = PEOPLE[bearer]
  if (!person) return fail(401, "This token is not valid.")
  const owner = person.role === "owner"
  const canWrite = person.role !== "viewer"

  if (is("GET", "me")) {
    const own = tokenOf(bearer)
    const me: Me = { user: person, token: { id: own.id, label: own.label }, protocol: PROTOCOL, version: VERSION }
    return json(me)
  }
  if (is("GET", "events")) return events(request)
  if (is("GET", "workstreams")) return json(world.workstreams)

  if (path[0] === "workstreams" && path[1]) {
    const ws = findWs(path[1])
    if (!ws) return fail(404, "There is no such workstream.")
    const tasks = world.tasks[ws.id] ?? []
    const agents = world.agents[ws.id] ?? []
    if (is("GET", "workstreams", null)) {
      const overview: Overview = {
        workstream: ws,
        agents,
        attention: world.attention.filter((a) => a.workstream === ws.id && a.resolved === null),
        decided: world.decisions.filter((d) => d.workstream === ws.id),
        direction: "Ship the ledger with refunds, payouts and reconciliation before multi-currency.",
      }
      return json(overview)
    }
    if (is("POST", "workstreams", null, "pause") || is("POST", "workstreams", null, "continue")) {
      const paused = path[2] === "pause"
      if (paused ? !canWrite : !owner) return fail(403, paused ? "A viewer can read and change nothing." : "Only an owner lets work go on.")
      Object.assign(ws, paused ? { state: "paused", reason: `${person.name} paused it. No new work starts.`, holds: ["person"] } : { state: "running", reason: "Work goes on.", holds: [] })
      publish({ type: "workstream", workstream: ws })
      return json(ws)
    }
    if (is("GET", "workstreams", null, "tasks")) return json(tasks)
    if (is("GET", "workstreams", null, "tasks", null)) {
      const task = tasks.find((t) => t.id === path[3])
      const rest = world.details[`${ws.id}/${path[3]}`]
      if (!task || !rest) return fail(404, "There is no such task.")
      return json({ task, ...rest } satisfies TaskDetail)
    }
    if (is("GET", "workstreams", null, "tasks", null, "patch")) {
      if (!tasks.some((t) => t.id === path[3])) return fail(404, "There is no such task.")
      const task = tasks.find((t) => t.id === path[3])!
      const rest = world.details[`${ws.id}/${task.id}`]
      if (!rest?.hasPatch) return json({ patch: "", tests: "" })
      return json(ws.id === "ledger" && task.id === LONG_TASK ? bigDiff() : smallDiff(task, rest.paths))
    }
    if (is("GET", "workstreams", null, "agents")) return json(agents)
    if (is("GET", "workstreams", null, "messages")) {
      const q = url.searchParams
      const channel = q.get("channel")
      const list = world.messages[ws.id] ?? []
      // "before" is a time, or the id of the oldest message the client holds, which is exact.
      const before = q.get("before")
      const edge = before === null ? list.length : /^\d{1,15}$/.test(before) ? list.findIndex((m) => m.at >= Number(before)) : list.findIndex((m) => m.id === before)
      const limit = Math.min(200, Number(q.get("limit") ?? 50) || 50)
      const kinds: Record<string, (m: Message) => boolean> = {
        reviews: (m) => m.kind === "finding",
        decisions: (m) => m.kind === "decision",
        merges: (m) => m.kind === "done" && m.evidence.some((e) => e.kind === "commit"),
        blockers: (m) => m.kind === "objection" || m.kind === "question",
      }
      const agent = q.get("agent")
      const all = list
        .slice(0, edge === -1 ? list.length : edge)
        .filter((m) => (!q.get("thread") || m.thread === q.get("thread")) && (!agent || m.author === agent || m.to.includes(agent)) && (!channel || channel === "all" || kinds[channel]?.(m)))
      return json({ items: all.slice(-limit), more: all.length > limit } satisfies Page<Message>)
    }
    if (is("GET", "workstreams", null, "attention")) {
      const open = url.searchParams.get("open") === "1"
      return json(world.attention.filter((a) => a.workstream === ws.id && (!open || a.resolved === null)))
    }
    if (is("GET", "workstreams", null, "decisions")) {
      const since = Number(url.searchParams.get("since") ?? 0)
      return json(world.decisions.filter((d) => d.workstream === ws.id && d.at >= since).sort((a, b) => b.at - a.at))
    }
    if (is("GET", "workstreams", null, "spend")) {
      const spend: Spend = {
        ...ws.spend,
        days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10), cost: 18.4 + d * 3.1, merged: 4 + (d % 3) })),
        roles: [
          { role: "worker", model: "haiku", cost: 142.1, tokens: 61_200_000, attempts: 212, accepted: 151 },
          { role: "senior", model: "sonnet", cost: 118.6, tokens: 19_800_000, attempts: 64, accepted: 49 },
          { role: "reviewer", model: "sonnet", cost: 201.3, tokens: 33_400_000, attempts: 190, accepted: 190 },
          { role: "architect", model: "opus", cost: 84.4, tokens: 4_100_000, attempts: 22, accepted: 22 },
          { role: "director", model: "opus", cost: 66.4, tokens: 3_300_000, attempts: 41, accepted: 41 },
        ],
        wasted: 58.9,
      }
      return json(spend)
    }
  }

  if (is("POST", "attention", null, "resolve")) {
    if (!canWrite) return fail(403, "Viewers can read but not answer.")
    const item = world.attention.find((a) => a.id === path[1])
    if (!item) return fail(404, "There is no such item.")
    const { option, answer } = await body<Resolve>(request)
    if (answer?.toLowerCase().includes("fail")) return fail(500, "The answer could not be saved. Try again.")
    const chosen = item.options.find((o) => o.id === option)
    if (!chosen && !answer?.trim()) return fail(400, "Pick an option or write an answer.")
    Object.assign(item, { resolved: Date.now(), resolvedBy: person.name, answer: answer?.trim() || chosen!.label } satisfies Partial<Attention>)
    if (item.task) {
      const task = world.tasks[item.workstream]?.find((t) => t.id === item.task)
      const holder = world.agents[item.workstream]?.find((a) => a.task === item.task && a.state === "waiting")
      if (task) {
        Object.assign(task, { waiting: false, reason: "", updated: Date.now() })
        publish({ type: "tasks", workstream: item.workstream, tasks: [task] })
      }
      if (holder) {
        Object.assign(holder, { state: "working", activity: `Writing the code for ${item.task}`, since: Date.now() })
        publish({ type: "agents", workstream: item.workstream, agents: [holder] })
      }
    }
    publish({ type: "attention", workstream: item.workstream, items: [item] })
    refresh(item.workstream)
    note(tokenOf(bearer), "attention.resolve", item.id, item.answer ?? "")
    return json(item)
  }

  if (is("GET", "chat", "sessions")) {
    const ws = url.searchParams.get("workstream")
    return json(world.sessions.filter((s) => !ws || s.workstream === ws).sort((a, b) => b.updated - a.updated))
  }
  if (is("POST", "chat", "sessions")) {
    if (!canWrite) return fail(403, "Viewers can read but not send.")
    const { workstream } = await body<{ workstream: Id }>(request)
    if (!workstream || !findWs(workstream)) return fail(404, "There is no such workstream.")
    const session: ChatSession = { id: `chat-${world.sessions.length + 1}-${Date.now().toString(36)}`, workstream, title: "New conversation", created: Date.now(), updated: Date.now() }
    world.sessions.push(session)
    world.chat[session.id] = []
    return json(session)
  }
  if (path[0] === "chat" && path[1] === "sessions" && path[2]) {
    const session = world.sessions.find((s) => s.id === path[2])
    if (!session) return fail(404, "There is no such conversation.")
    if (is("GET", "chat", "sessions", null, "messages")) return json(world.chat[session.id] ?? [])
    if (is("POST", "chat", "sessions", null, "messages")) {
      if (!canWrite) return fail(403, "Viewers can read but not send.")
      const { text } = await body<{ text: string }>(request)
      if (!text?.trim()) return fail(400, "Write a message first.")
      if (running.has(session.id)) return fail(409, "The Orchestrator is still answering. Stop it or wait.")
      return json(reply(session.workstream, session, text.trim(), person.name))
    }
    if (is("POST", "chat", "sessions", null, "stop")) {
      running.get(session.id)?.stop()
      return json({ ok: true })
    }
  }

  if (is("POST", "proposals", null, "confirm") || is("POST", "proposals", null, "dismiss")) {
    if (path[2] === "confirm" && !owner) return fail(403, "Only an owner can confirm.")
    if (!canWrite) return fail(403, "Viewers can read but not decide.")
    const proposal = settleProposal(path[1]!, path[2] === "confirm" ? "confirmed" : "dismissed", person.name)
    if (!proposal) return fail(404, "There is no such proposal.")
    note(tokenOf(bearer), `proposal.${path[2]}`, proposal.id, `${proposal.kind}, now ${proposal.state}`)
    return json(proposal)
  }

  if (path[0] === "tokens" || path[0] === "pair" || path[0] === "audit") {
    if (!owner) return fail(403, "Only an owner can do this.")
    if (is("GET", "tokens")) return json(tokens)
    if (is("POST", "tokens")) {
      const input = await body<{ label: string; role: Role; user: string }>(request)
      const label = input.label?.trim()
      if (!label) return fail(400, "Give the device a name.")
      const info: TokenInfo = { id: `tok-${tokens.length + 1}`, label, role: input.role ?? "member", user: input.user?.trim() || person.name, created: Date.now(), used: null, revoked: false }
      tokens.push(info)
      // The secret works for the rest of this run and is never listed again.
      const token = secret()
      PEOPLE[token] = { id: `u-${info.id}`, name: info.user, role: info.role }
      issued.set(token, info.id)
      note(tokenOf(bearer), "token.create", info.id, `${info.role} token "${info.label}" for ${info.user}`)
      return json({ token, info })
    }
    if (is("DELETE", "tokens", null)) {
      const info = tokens.find((t) => t.id === path[1])
      if (!info) return fail(404, "There is no such token.")
      note(tokenOf(bearer), "token.revoke", info.id, `${info.role} token "${info.label}" of ${info.user}`)
      info.revoked = true
      for (const [token, id] of issued) if (id === info.id) delete PEOPLE[token]
      return json({ ok: true })
    }
    if (is("POST", "pair", "start")) {
      pairing = { code: Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => PAIR_LETTERS[byte % PAIR_LETTERS.length]).join(""), expires: Date.now() + PAIR_MS }
      note(tokenOf(bearer), "pair.start", "", "")
      return json(pairing)
    }
    if (is("GET", "audit")) {
      const before = Number(url.searchParams.get("before") ?? Infinity)
      const limit = Math.min(500, Number(url.searchParams.get("limit") ?? 100) || 100)
      return json(audit.filter((entry) => entry.id < before).sort((a, b) => b.id - a.id).slice(0, limit))
    }
  }

  return fail(404, "There is no such route.")
}

Bun.serve({ port: PORT, hostname: "127.0.0.1", idleTimeout: 0, fetch: route })
console.log(`Daychain mock on http://127.0.0.1:${PORT}  (token: dev)`)
