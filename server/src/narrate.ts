// Engine records → agent-authored messages. See "Narrator" in docs/control-plane.md.
//
// Every line an engine logs belongs to one family in FAMILIES below. A family says who
// really spoke (the seat of the attempt behind the line), to whom, and which of the engine's
// own words are the content. The only text added is a short lead-in that says which step it
// is, chosen by a hash of the event id so the same event always reads the same.
// When the seat behind a line cannot be found, the line becomes a plain notice. Nobody is
// ever given words that the records do not tie to them.

import type { EngineEvent } from "./adapters/adapter"
import type { Attempt, Evidence, Id, Message, MessageKind, Task } from "./protocol"
import type { Seat } from "./team"

/** What is needed to find who is behind an engine line. Narrator and policy read it the same way. */
export type Scene = {
  /** The engine line. Its text is untrusted data. */
  event: EngineEvent
  /**
   * Every attempt known for the event's task or plan item, newest first. It includes attempts that started
   * after the event, so the next seat of a hand-up can be found when the engine has already started it.
   */
  attempts: Attempt[]
  /** The review of the whole plan that was running when the line was logged, or null. */
  review: Attempt | null
}

export type NarrateContext = Scene & {
  workstream: Id
  /**
   * The id a new message for this event must use: "<workstream>:e<event id>".
   * It makes a second sync of the same event overwrite, never duplicate.
   */
  id: Id
  /** The thread the message belongs to: the event's task or plan item, or "general". */
  thread: Id
  /**
   * The attempt nearest in time among the attempts of the event's task. The families below
   * look their attempt up by kind instead, because the nearest one is often the reviewer's.
   */
  attempt: Attempt | null
  /** The task the event names, as it stands after this sync pass. Null when it names none or a plan item. */
  task: Task | null
  /** Name and role behind an agent id. Null when the id is not a seat, for example "system". */
  seat(agent: Id): Seat | null
  /** The latest message this author wrote in this thread, or null. */
  previous(author: Id, thread: Id): Message | null
  /**
   * The newest message in this thread by anyone, or null. To fold progress into the message before it,
   * return a message with that id and the new body: it is updated in place.
   */
  latest(thread: Id): Message | null
}

/** An engine may log a line this long before the attempt it announces is on record. */
const SLACK = 2000
/** Trouble with models and machines is told once per thread in this time. */
const QUIET = 10 * 60_000
/** Progress moves an earlier progress message along only when it follows within this time. */
const FOLD = 10 * 60_000
/** Bodies are cut near this length. */
const NEAR = 600

// ── Wording ──────────────────────────────────────────────────────────────────

/** A stable 32-bit mix of an event id. */
function mix(n: number): number {
  let h = n | 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** One of the variants, always the same one for the same event. */
export const pick = <T>(variants: readonly T[], event: number): T => variants[mix(event) % variants.length]!

// What happened, as a step of the work. Nobody is made to say "I": what an agent says in their own words comes from the agent (messages/).
const LEADS = {
  tests: ["Starting on the tests.", "On the tests now."],
  code: ["Starting on the code.", "On the code now."],
  approved: ["The tests are good. Coding can start.", "These tests hold up. Coding can start."],
  review: ["Sending this back.", "Not yet."],
  check: ["This did not get through the check."],
  gate: ["This did not get through the full check."],
  scope: ["This did not get as far as review.", "Refused before review."],
  blocked: ["This could not be done."],
  conflict: ["This did not fit on the latest code."],
  refused: ["This one did not go through.", "That was turned down."],
  mustChange: ["The task itself has to change before anyone can finish it.", "This cannot be done inside the task as it stands."],
  testsAtFault: ["The tests themselves fail the full check. Back to the test writer.", "These tests do not pass the full check themselves. They go back to the test writer."],
  handedUp: ["All tries are used. The {role} takes it from here."],
  awaitsSignOff: ["Passed the checks and the review. Now it waits for sign-off.", "Through the checks and the review. Waiting for sign-off."],
  signed: ["Signed off.", "Approved.", "This can go in."],
  sentBack: ["Sending this back.", "Not signing this yet.", "This is not ready to go in."],
  refusedThrice: ["Refused for the third time."],
  repaired: ["Task repaired."],
  split: ["Splitting this one up.", "This is now several smaller tasks."],
  dropped: ["Dropping this one.", "This task is off the plan."],
  decided: ["Decided."],
  revised: ["Decision revised."],
  cause: ["Found the cause of the failures."],
  toDirector: ["This goes to the director.", "Passing this one to the director."],
  planning: ["Planning this now.", "Starting on the plan for this."],
  planned: ["The plan is ready: {n}.", "Planned. It is {n}."],
  asksDirector: ["This needs an answer from the director first."],
  needsDecision: ["One question before the plan.", "This needs an answer first."],
  needsAnswer: ["One question before this goes on.", "This needs an answer first."],
  merged: ["Merged into {branch} as {commit}.", "This is in: merged into {branch} as {commit}.", "Done. Merged into {branch} as {commit}."],
  direction: ["The whole plan was looked at."],
  planReview: ["Going through the whole plan now.", "Reviewing the whole plan."],
  planFailed: ["The plan was not usable."],
  repairFailed: ["The repair did not go through."],
  answerFailed: ["The answer was not usable."],
  reviewFailed: ["The changes to the plan were refused."],
  signFailed: ["The sign-off did not go through.", "Sign-off is not finished."],
} satisfies Record<string, string[]>

/** Lead-ins for a refusal the attempt's own agent reports, by the engine's reason code. */
const REFUSALS = new Map<string, string[]>([
  ["check", LEADS.check],
  ["gate", LEADS.gate],
  ["scope", LEADS.scope],
  ["blocked", LEADS.blocked],
  ["conflict", LEADS.conflict],
])

const fill = (lead: string, values: Record<string, string>) => lead.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "")

/** Lead-in and content as one body. Lists, several lines and (with `apart`) the output of a tool start on their own line. */
const join = (lead: string, text: string, apart = false) => (!text ? lead : apart || /\n|^[-*] /.test(text) ? `${lead}\n${text}` : `${lead} ${text}`)

// ── The engine's own words ───────────────────────────────────────────────────

/** Cuts at the end of a sentence near `max` characters. An ellipsis is added only when something was left out. */
export function trim(text: string, max = NEAR): string {
  const whole = text.replace(/\n{3,}/g, "\n\n").trim()
  // A little over is better than losing the last few words.
  if (whole.length <= max + max / 10) return whole
  const head = whole.slice(0, max)
  let end = -1
  for (const stop of head.matchAll(/[.!?](?=\s)|\n/g)) end = stop.index + (stop[0] === "\n" ? 0 : 1)
  if (end < max / 2) end = head.lastIndexOf(" ")
  if (end < max / 2) end = max
  const kept = closed(head.slice(0, end).trimEnd())
  return /[.!?`]$/.test(kept) ? `${kept} …` : `${kept}…`
}

/** A cut can land inside code. An open fence is closed, and a code span that lost its end is closed where the text stops. */
function closed(cut: string): string {
  if ((cut.match(/^```/gm)?.length ?? 0) % 2 === 1) return `${cut}\n\`\`\``
  const outside = cut.replace(/^```[\s\S]*?^```/gm, "")
  return (outside.match(/`/g)?.length ?? 0) % 2 === 1 ? `${cut}\`` : cut
}

/**
 * The content behind an engine line. The engine cuts its log lines at a fixed length (`cuts`).
 * When the attempt holds the same text in full, that is used: the line it stands on, or with
 * `rest` everything from there on. A line that was cut and has no fuller text ends in an ellipsis.
 */
export function content(shown: string, cuts: readonly number[], detail = "", rest = false): string {
  const said = shown.trim()
  const at = said ? detail.indexOf(said) : -1
  if (at >= 0) {
    const stop = rest ? -1 : detail.indexOf("\n", at)
    const full = detail.slice(at, stop < 0 ? detail.length : stop).trim()
    if (full.length > said.length) return trim(full)
  }
  return trim(cuts.includes(shown.length) ? `${said}…` : said)
}

const HOME_PATH =
  /(?<![\w.~/\\-])(?:~|\/(?:Users|home|Volumes|private|tmp|var|opt|root|mnt|srv|data|workspace)|[A-Za-z]:\\Users)(?:[/\\][^\s"'`:,;()<>|]+)+/g
const SECRET =
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\b(?:gh[opsu]|github_pat)_[A-Za-z0-9_]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g
const NAMED_SECRET = /\b(api[_-]?key|token|secret|password|passwd)(["']?\s*[:=]\s*["']?)(?=[A-Za-z0-9_+/=.-]*\d)[A-Za-z0-9_+/=.-]{16,}/gi

/** Folders whose next part names a person or a disk. */
const NAMED = /^(?:Users|home|Volumes|mnt)$/i

/**
 * The end of a private path: never its first two parts, which name the machine's folders and often a person, and at most three.
 * A file that sits right in a system folder keeps its name. A path that names only a person or a disk is said as that.
 */
function tail(path: string): string {
  const parts = path.replace(/^[A-Za-z]:/, "").split(/[/\\]/).filter(Boolean)
  const rest = parts.slice(2).slice(-3)
  if (rest.length) return `…/${rest.join("/")}`
  return parts.length === 2 && !NAMED.test(parts[0]!) ? `…/${parts[1]}` : "a private folder"
}

/**
 * Takes out what must not travel with a message: paths under a home or system folder
 * (only their end stays) and anything shaped like a key or token.
 */
export function scrub(text: string): string {
  return text
    .replace(HOME_PATH, tail)
    .replace(SECRET, "[hidden]")
    .replace(NAMED_SECRET, "$1$2[hidden]")
}

// ── Who is behind a line ─────────────────────────────────────────────────────

const isWork = (a: Attempt) => a.kind === "tests" || a.kind === "code"

/** The newest attempt that had started when the line was logged and passes `test`. */
const latest = (s: Scene, test: (a: Attempt) => boolean) => s.attempts.find(a => a.started <= s.event.at && test(a)) ?? null

/** The attempt the line announces: it starts within moments of the line. */
function opening(s: Scene, test: (a: Attempt) => boolean): Attempt | null {
  let best: Attempt | null = null
  for (const a of s.attempts) {
    const gap = Math.abs(a.started - s.event.at)
    if (gap <= SLACK && test(a) && (!best || gap < Math.abs(best.started - s.event.at))) best = a
  }
  return best
}

/** The first attempt started after the line that passes `test`: who picks the work up, when the engine has already started it. */
const next = (s: Scene, test: (a: Attempt) => boolean) => s.attempts.findLast(a => a.started >= s.event.at && test(a)) ?? null

/** The reviewer whose verdict a line reports, and the tests or code that were reviewed. */
function reviewed(s: Scene): { reviewer: Attempt | null; work: Attempt | null } {
  const work = latest(s, isWork)
  return { work, reviewer: work && latest(s, a => a.kind === "review" && a.started >= work.started && a.outcome !== "infra") }
}

/**
 * The attempt behind a decision line: the director's sign-off, repair or answer, or the architect's fix.
 * Null when the records do not show it. The policy uses the same lookup, so a decision and the message
 * about it always name the same seat.
 */
export function decider(family: string, s: Scene): Attempt | null {
  switch (family) {
    case "signed":
    case "sent back":
    case "refused thrice":
      return latest(s, a => a.kind === "sign")
    case "rescued":
      return latest(s, a => a.kind === "rescue")
    case "decided": {
      // An answer given for this item alone ends just before the line. Otherwise it came out of a review of the whole plan.
      const own = latest(s, a => a.role === "director" && a.kind !== "sign")
      return own && (own.ended === null || s.event.at - own.ended <= 60_000) ? own : s.review
    }
    case "direction":
      return s.review
    case "cause":
      return latest(s, a => a.kind === "solve")
    default:
      return null
  }
}

// ── Families ─────────────────────────────────────────────────────────────────

/** A message, "drop" when the line must not appear at all, or null when the seat behind it is not known. */
type Made = Message | "drop" | null
type Family = { name: string; match: RegExp; make(ctx: NarrateContext, m: RegExpExecArray): Made }

function message(ctx: NarrateContext, kind: MessageKind, by: Attempt | null, to: (Attempt | null)[], body: string, evidence: Evidence[] = []): Message {
  const author = by?.agent ?? "system"
  const made: Message = {
    id: ctx.id,
    workstream: ctx.workstream,
    thread: ctx.thread,
    kind,
    author,
    to: [...new Set(to.flatMap(a => (a && a.agent !== author ? [a.agent] : [])))],
    body: scrub(body),
    evidence: [...(by ? [{ kind: "attempt" as const, ref: String(by.id) }] : []), ...evidence, { kind: "event", ref: String(ctx.event.id) }],
    at: ctx.event.at,
  }
  if (kind !== "progress") return made
  // Progress moves the message before it along only when nothing was said in between: the same agent, the same
  // kind of work, moments later. That is a try started again after trouble nobody saw. Everything else is a new message.
  const before = ctx.latest(ctx.thread)
  if (before?.kind !== "progress" || before.author !== author || ctx.event.at - before.at >= FOLD) return made
  const known = [...ctx.attempts, ...(ctx.review ? [ctx.review] : [])]
  const earlier = before.evidence.findLast(e => e.kind === "attempt")
  if (!by || known.find(a => String(a.id) === earlier?.ref)?.kind !== by.kind) return made
  const told = new Set(before.evidence.map(e => `${e.kind} ${e.ref}`))
  return { ...made, id: before.id, evidence: [...before.evidence, ...made.evidence.filter(e => !told.has(`${e.kind} ${e.ref}`))] }
}

const notice = (ctx: NarrateContext, body = ctx.event.text) => message(ctx, "notice", null, [], body)

const GATEWAY = /^(.{1,60}?) answered (\d{3}) for (\S+): ([\s\S]*)$/
const OUTAGE = /^no fault of the task: |^\S+ did not answer\. Trying another model\.$|^\S+ does not receive tool results: /

/** One notice per thread per quiet period for trouble that is nobody's work. */
function trouble(ctx: NarrateContext, body = ctx.event.text): Made {
  const before = ctx.previous("system", ctx.thread)
  if (before && (GATEWAY.test(before.body) || OUTAGE.test(before.body)) && ctx.event.at - before.at < QUIET) return "drop"
  return notice(ctx, body)
}

/** The engine reports an agent's own "this cannot be done" in the third person. Said by that agent, the reason alone is left. */
const own = (text: string) => text.replace(/^The previous model said it could not be done:\s*/, "")

function refused(ctx: NarrateContext, m: RegExpExecArray): Made {
  const why = m[1]!
  const { work, reviewer } = reviewed(ctx)
  if (!work) return null
  const detail = work.outcome === "rejected" ? work.detail : ""
  if (why === "review") {
    if (!reviewer) return null
    const text = content(m[2]!, [160], detail || reviewer.detail, true)
    const one = detail !== "" && text.split("\n").filter(line => /^\s*[-*] /.test(line)).length === 1
    const leads = [...LEADS.review, one ? "One thing to fix before this goes on." : "This needs changes before it goes on."]
    return message(ctx, "finding", reviewer, [work], join(pick(leads, ctx.event.id), text), [{ kind: "attempt", ref: String(work.id) }])
  }
  // A check prints pages. Only its failing line is content; the other refusals are a few sentences.
  const output = why === "check" || why === "gate"
  const text = content(m[2]!, [160], detail, !output)
  return message(ctx, "objection", work, [], join(pick(REFUSALS.get(why) ?? LEADS.refused, ctx.event.id), own(text), output))
}

/** A line about an attempt that failed by its own doing. Outages and unknown attempts stay plain notices. */
const failed =
  (leads: string[], cut: number, find: (ctx: NarrateContext) => Attempt | null) =>
  (ctx: NarrateContext, m: RegExpExecArray): Made => {
    const a = find(ctx)
    if (a?.outcome !== "rejected") return null
    return message(ctx, "objection", a, [], join(pick(leads, ctx.event.id), content(m[1]!, [cut], a.detail, true)))
  }

// Lines the engine writes about itself. They are shown as they are.
const ENGINE_LINES = [
  /^Daychain wave \d+ · /,
  /^Daychain (project engine online|held new admissions)\b/,
  /^(Paused|Resumed) Daychain admissions$/,
  /^(Paused|Resumed|Started|Stopped) by \S.*$/,
  /^PAUSED: /,
  /^Queued for the architect$/,
  /^Queue action · /,
  /^Dispatch held for reconciliation\b/,
  /^Invalid task specification held for repair$/,
  /^Existing test patch conflicts with current integration\./,
  /^Migrated to director repair\./,
  /^Draining the project before shutdown\.$/,
  /^Review of the whole plan requested$/,
  /^(Decision recorded|Answer sent to the next attempt|Updated settings)$/,
  /^Price refresh failed\./,
  /^prices for \d+ models$/,
  /^price list not refreshed: /,
  /^Could not record (version|change) history\.$/,
  /^[Oo]vernight\b/,
  /^could not download /,
  /^open-source parts ready: /,
  /^day limit set to /,
  /^ready: /,
  /^stopping, \d+ job\(s\) /,
  /^\S+ (is not updated|could not take in the finished work): /,
]

const FAMILIES: Family[] = [
  {
    // "tests, try 2/3: model (harness)"
    name: "try",
    match: /^(tests|code), try (\d+)\/(\d+): (.+) \(([^()]+)\)$/,
    make(ctx, m) {
      const work = m[1] as "tests" | "code"
      const a = opening(ctx, a => a.kind === work && a.model === m[4] && a.harness === m[5])
      // Model and harness stand alone on the last line, so a client can set that line in mono.
      return a && message(ctx, "progress", a, [], `${pick(LEADS[work], ctx.event.id)} Try ${m[2]} of ${m[3]}.\n${m[4]} (${m[5]})`)
    },
  },
  {
    name: "tests approved",
    match: /^tests approved, coding can start$/,
    make(ctx) {
      const { work, reviewer } = reviewed(ctx)
      if (!work || !reviewer) return null
      return message(ctx, "finding", reviewer, [work], pick(LEADS.approved, ctx.event.id), [{ kind: "attempt", ref: String(work.id) }])
    },
  },
  { name: "refused", match: /^refused \(([^)]*)\): ([\s\S]*)$/, make: refused },
  {
    name: "task must change",
    match: /^the task itself has to change \(([^)]*)\): ([\s\S]*)$/,
    make(ctx, m) {
      const work = latest(ctx, isWork)
      if (!work) return null
      const text = own(content(m[2]!, [200], work.outcome === "rejected" ? work.detail : "", true))
      return message(ctx, "objection", work, [next(ctx, a => a.kind === "rescue")], join(pick(LEADS.mustChange, ctx.event.id), text))
    },
  },
  {
    name: "tests at fault",
    match: /^the tests themselves fail the full check\b/,
    make(ctx) {
      const coder = latest(ctx, a => a.kind === "code")
      if (!coder) return null
      const tester = latest(ctx, a => a.kind === "tests" && a.outcome === "accepted" && a.started <= coder.started)
      const lines = coder.outcome === "rejected" ? coder.detail.split("\n").map(line => line.trim()) : []
      const failing = lines.find(line => /^error|panicked|FAILED/.test(line)) ?? ""
      return message(ctx, "objection", coder, [tester], join(pick(LEADS.testsAtFault, ctx.event.id), trim(failing, 300), true))
    },
  },
  {
    name: "handed up",
    match: /^Handed up to ([a-z][a-z -]*)$/,
    make(ctx, m) {
      const role = m[1]!
      const from = latest(ctx, a => isWork(a) && a.outcome === "rejected")
      if (!from) return null
      // After an outage the engine hands the same work up again. Once is enough.
      const before = ctx.previous(from.agent, ctx.thread)
      if (before?.kind === "handoff" && before.evidence.some(e => e.kind === "attempt" && e.ref === String(from.id))) return "drop"
      const taker = next(ctx, isWork)
      return message(ctx, "handoff", from, [taker?.role === role ? taker : null], fill(pick(LEADS.handedUp, ctx.event.id), { role }))
    },
  },
  {
    name: "awaits sign-off",
    match: /^passed everything, waits for (?:the director's sign-off|\S.*'s approval)$/,
    make(ctx) {
      const coder = latest(ctx, a => a.kind === "code")
      return coder && message(ctx, "done", coder, [next(ctx, a => a.kind === "sign")], pick(LEADS.awaitsSignOff, ctx.event.id))
    },
  },
  {
    name: "signed",
    match: /^signed off by the director: ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("signed", ctx)
      return director && message(ctx, "decision", director, [], join(pick(LEADS.signed, ctx.event.id), content(m[1]!, [], director.detail, true)))
    },
  },
  {
    name: "sent back",
    match: /^sent back by the director: ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("sent back", ctx)
      if (!director) return null
      const coder = latest(ctx, a => a.kind === "code" && a.started <= director.started)
      return message(ctx, "decision", director, [coder], join(pick(LEADS.sentBack, ctx.event.id), content(m[1]!, [], director.detail, true)))
    },
  },
  {
    name: "refused thrice",
    match: /^refused three times by the director: ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("refused thrice", ctx)
      return director && message(ctx, "decision", director, [], join(pick(LEADS.refusedThrice, ctx.event.id), content(m[1]!, [], director.detail, true)))
    },
  },
  {
    name: "rescued",
    match: /^(repaired|split into smaller tasks|dropped) by the director: ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("rescued", ctx)
      const leads = m[1] === "repaired" ? LEADS.repaired : m[1] === "dropped" ? LEADS.dropped : LEADS.split
      return director && message(ctx, "decision", director, [], join(pick(leads, ctx.event.id), content(m[2]!, [220], director.detail, true)))
    },
  },
  {
    name: "decided",
    match: /^(decided|decision revised) by the director: ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("decided", ctx)
      const leads = m[1] === "decided" ? LEADS.decided : LEADS.revised
      return director && message(ctx, "decision", director, [], join(pick(leads, ctx.event.id), content(m[2]!, [160, 200])))
    },
  },
  {
    name: "cause",
    match: /^every model failed; the architect found a cause and starts again: ([\s\S]*)$/,
    make(ctx, m) {
      const architect = decider("cause", ctx)
      return architect && message(ctx, "decision", architect, [], join(pick(LEADS.cause, ctx.event.id), content(m[1]!, [160], architect.detail, true)))
    },
  },
  {
    // Nobody found a way, so the engine itself passes the task on.
    name: "ladder failed",
    match: /^every model on the ladder failed: ([\s\S]*)$/,
    make(ctx, m) {
      const body = m[1] === "goes to the director" ? "Every model on the ladder failed. This goes to the director." : ctx.event.text
      return message(ctx, "handoff", null, [next(ctx, a => a.kind === "rescue")], body)
    },
  },
  {
    name: "to director",
    match: /^goes to the director$/,
    make(ctx) {
      const architect = latest(ctx, a => a.kind === "solve")
      return architect && message(ctx, "handoff", architect, [next(ctx, a => a.kind === "rescue")], pick(LEADS.toDirector, ctx.event.id))
    },
  },
  {
    name: "planning",
    match: /^Architect started planning$/,
    make(ctx) {
      const architect = opening(ctx, a => a.kind === "spec")
      return architect && message(ctx, "kickoff", architect, [], pick(LEADS.planning, ctx.event.id))
    },
  },
  {
    name: "planned",
    match: /^specified as (\d+) task\(s\)$/,
    make(ctx, m) {
      const architect = latest(ctx, a => a.kind === "spec")
      const n = m[1] === "1" ? "1 task" : `${m[1]} tasks`
      return architect && message(ctx, "kickoff", architect, [], fill(pick(LEADS.planned, ctx.event.id), { n }))
    },
  },
  {
    name: "architect asks",
    match: /^the architect asks the director$/,
    make(ctx) {
      const architect = latest(ctx, a => a.kind === "spec")
      const director = next(ctx, a => a.role === "director" && a.kind !== "sign")
      return architect && message(ctx, "question", architect, [director], pick(LEADS.asksDirector, ctx.event.id))
    },
  },
  {
    name: "architect needs",
    match: /^the architect needs a decision: ([\s\S]*)$/,
    make(ctx, m) {
      const architect = latest(ctx, a => a.kind === "spec")
      return architect && message(ctx, "question", architect, [], join(pick(LEADS.needsDecision, ctx.event.id), trim(m[1]!)))
    },
  },
  {
    // A question in the engine's owner form. Whether a person ever sees it is the policy's business.
    name: "needs you",
    match: /^needs you: ([\s\S]*)$/,
    make(ctx, m) {
      const architect = latest(ctx, a => a.kind === "solve" || a.kind === "spec")
      // A question the engine raises from its plan has no attempt behind it. It is still a question.
      return message(ctx, "question", architect, [], architect ? join(pick(LEADS.needsAnswer, ctx.event.id), trim(m[1]!)) : trim(m[1]!))
    },
  },
  {
    name: "merged",
    match: /^merged into (\S+) as ([0-9a-f]{7,40})$/,
    make(ctx, m) {
      const coder = latest(ctx, a => a.kind === "code")
      const body = fill(pick(LEADS.merged, ctx.event.id), { branch: m[1]!, commit: m[2]! })
      return coder && message(ctx, "done", coder, [], body, [{ kind: "commit", ref: m[2]! }])
    },
  },
  {
    name: "direction",
    match: /^new direction: (\d+) changes?\. ([\s\S]*)$/,
    make(ctx, m) {
      const director = decider("direction", ctx)
      const changes = m[1] === "1" ? "1 change" : `${m[1]} changes`
      return director && message(ctx, "decision", director, [], `${pick(LEADS.direction, ctx.event.id)} ${changes}. ${content(m[2]!, [200])}`)
    },
  },
  {
    name: "plan review",
    match: /^the director looks at the whole plan$/,
    make: ctx => ctx.review && message(ctx, "progress", ctx.review, [], pick(LEADS.planReview, ctx.event.id)),
  },
  { name: "plan failed", match: /^specification failed: ([\s\S]*)$/, make: failed(LEADS.planFailed, 200, ctx => latest(ctx, a => a.kind === "spec")) },
  {
    name: "repair failed",
    match: /^the director's repair did not succeed: ([\s\S]*)$/,
    make: failed(LEADS.repairFailed, 200, ctx => latest(ctx, a => a.kind === "rescue")),
  },
  {
    name: "answer failed",
    match: /^the director gave no usable answer: ([\s\S]*)$/,
    make: failed(LEADS.answerFailed, 200, ctx => latest(ctx, a => a.role === "director" && a.kind !== "sign")),
  },
  { name: "review failed", match: /^the review of the plan did not succeed: ([\s\S]*)$/, make: failed(LEADS.reviewFailed, 300, ctx => ctx.review) },
  { name: "sign failed", match: /^sign-off not finished: ([\s\S]*)$/, make: failed(LEADS.signFailed, 200, ctx => latest(ctx, a => a.kind === "sign")) },
  {
    // "<any gateway> answered 503 for <model>: <raw answer>". The answer's own message is shown when it can be read.
    name: "gateway",
    match: GATEWAY,
    make(ctx, m) {
      const said = /"message"\s*:\s*"([^"\\]+)"/.exec(m[4]!)?.[1]
      return trouble(ctx, said ? `${m[1]} answered ${m[2]} for ${m[3]}: ${said}` : ctx.event.text)
    },
  },
  { name: "outage", match: OUTAGE, make: ctx => trouble(ctx) },
  { name: "engine", match: new RegExp(ENGINE_LINES.map(line => line.source).join("|")), make: ctx => notice(ctx) },
]

const known = (text: string) => {
  for (const family of FAMILIES) {
    const parts = family.match.exec(text)
    if (parts) return { family, parts }
  }
  return null
}

/** The family an engine line belongs to and its parts, or null for a line no family knows. */
export function phrase(text: string): { family: string; parts: RegExpExecArray } | null {
  const found = known(text)
  return found && { family: found.family.name, parts: found.parts }
}

/**
 * Turns one engine event into zero or one message.
 *
 * - The author is the agent whose attempt produced the content, or "system" for notices.
 * - The body carries the engine's own content behind a short lead-in. Nothing else is added.
 * - The same event always gives the same message.
 * - A line no family knows, or whose author the records do not show, becomes a notice with the text unchanged.
 * - Null only for a repeat: trouble already told in the last ten minutes, or a hand-up said twice.
 */
export function narrate(ctx: NarrateContext): Message | null {
  const found = known(ctx.event.text)
  const made = found ? found.family.make(ctx, found.parts) : null
  return made === "drop" ? null : (made ?? notice(ctx))
}
