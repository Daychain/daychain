// Decision rights: what agents settle themselves and what waits on a person.
// See "Decision rights" in docs/control-plane.md.
//
// A person is asked about money, law and licences, promises to customers, data policy,
// lowering a protection, a release, and direction. Everything else is decided by agents
// and only reported. Three things never reach a person, whatever else is true:
// a task that waits for sign-off because of its paths, a task that keeps failing,
// and a question between agents about how to build something.

import type { EngineQuestion, EngineSnapshot } from "./adapters/adapter"
import { content, decider, phrase, scrub, trim, type Scene } from "./narrate"
import type { Attempt, Attention, AttentionKind, Decision, DecisionClass, Id, Millis, Task } from "./protocol"

/** One new engine event with what sync matched it to. The same matching narrate() gets. */
export type MatchedEvent = Scene & {
  /** The attempt nearest in time among the attempts of the event's task, or null. */
  attempt: Attempt | null
  /** The task the event names. Null when it names none or a plan item. */
  task: Task | null
}

export type PolicyContext = {
  /** Where the engine counts its days, such as "Asia/Tokyo". */
  zone?: string | undefined
  workstream: Id
  /** The time of this sync pass. */
  now: Millis
  /** The engine as it is now. When the engine cannot be read at all, this is the last good snapshot with state "unreachable". */
  snapshot: EngineSnapshot
  /** Since when the engine has been in `snapshot.state`. */
  stateSince: Millis
  /** Every task after mapping, with `waiting` as it was before this pass. */
  tasks: Task[]
  /** The engine's open questions. The same list as `snapshot.questions`. Only those for the owner can become items. */
  questions: EngineQuestion[]
  /** Engine events that arrived in this pass, oldest first. Empty while a first sync is still reading attempts. */
  events: MatchedEvent[]
}

export type PolicyResult = {
  /**
   * The full set of items that should be open after this pass. Sync opens the new ones, updates
   * changed ones in place and closes open items that are no longer listed, so an item closes
   * itself when its cause is gone. An item a person already resolved stays resolved even when it
   * is listed again; one that closed itself opens again. `opened` of an item that is already open is kept.
   */
  attention: Attention[]
  /** Decisions agents settled without a person, found in `events`. A decision that is already stored is ignored. */
  decisions: Decision[]
}

// ── Sorting a question ───────────────────────────────────────────────────────

export type Sorted = {
  class: DecisionClass
  /** True when a person has to answer. This alone decides whether the question is shown. */
  ask: boolean
  /**
   * False when no rule fitted. Such a question is shown to be safe, because a missed human decision
   * is worse than an extra one. It is filed under "direction", the widest of the classes a person
   * decides, and never under "engineering", which is never shown.
   */
  matched: boolean
}

// The classes a person decides, each with the words that give it away. The first that fits wins.
const HUMAN: [DecisionClass, RegExp][] = [
  ["legal", /\b(licen[cs]e[sd]?|licensing|legal(ly)?|laws?|lawful|lawyers?|contract(s|ual)?|liab(le|ility)|copyright|trademarks?|patents?|terms of (use|service)|gdpr|regulat(ors?|ions?|ory))\b/i],
  ["data_policy", /\b(delet(e[sd]?|ing|ion)|retention|retain(s|ed)?|eras(e[sd]?|ure)|who (can|may|is allowed to) (read|see|open|access)|privacy|personal data)\b/i],
  ["spend_limit", /\b(money|pric(e[sd]?|ing)|cost(s|ly)?|budgets?|spend(s|ing)?|pay(s|ing|ments?)?|paid|fees?|invoices?|billing|euros?|dollars?)\b|[$€£]\s?\d/i],
  ["promise", /\b(customers?|promis(e[sd]?|ing)|notice[sd]?|guarantee[sd]?|refunds?)\b/i],
  ["security_lowered", /\b(turn(ing)? off|switch(ing)? off|disabl\w+|skip\w*|weaken\w*|lower\w*|bypass\w*|without)\b[^.?!]{0,60}\b(encryption|protection|safeguards?|sign-off|verification|security|locks?|checks?)\b/i],
  ["release", /\b(releas(e[sd]?|ing)|deploy(s|ed|ing|ment)?|publish(e[sd]|ing)?|go(es|ing)? live|launch(e[sd]|ing)?)\b/i],
  ["direction", /\b(direction|roadmap|priorit(y|ies|i[sz]e)|whole plan)\b/i],
]

/** The engine's stock question for a task that every model failed. A failing task is engineering, whatever its title says. */
const KEEPS_FAILING = /\bkeeps failing\b[\s\S]*\bhow should we go on\b/i

/**
 * Code, file names and task numbers. An engine never puts these in a question for its owner,
 * so a question that has them is one agent asking another.
 */
const CODE_MARKS = /`|::|\b[\w-]+\.(?:rs|ts|tsx|js|jsx|py|go|java|kt|swift|rb|c|h|cpp|toml|yaml|yml|json|lock|sql)\b|\b[A-Z]{1,3}\d+-\d+/

/**
 * Sorts a question by its words. In this order:
 * 1. the stock "keeps failing" question is engineering;
 * 2. a human word in the question itself gives its class;
 * 3. code in the question itself makes it engineering;
 * 4. a human word in the background or the options gives its class;
 * 5. nothing fitted: shown, see `Sorted.matched`.
 */
export function classify(q: Pick<EngineQuestion, "question" | "background" | "options">): Sorted {
  if (KEEPS_FAILING.test(q.question)) return { class: "engineering", ask: false, matched: true }
  const human = (text: string) => HUMAN.find(([, words]) => words.test(text))?.[0]
  const rest = [q.background, ...q.options.flatMap(o => [o.answer, o.result])].join("\n")
  const found = human(q.question) ?? (CODE_MARKS.test(q.question) ? "engineering" : human(rest))
  if (!found) return { class: "direction", ask: true, matched: false }
  return { class: found, ask: found !== "engineering", matched: true }
}

// ── Attention ────────────────────────────────────────────────────────────────

const MINUTE = 60_000
/** A stopped or silent engine is raised after this long. Short halts, such as waiting for a model, pass by themselves. */
const LONG = 2 * MINUTE

/** Whose decision each kind is stands in docs/framework.md. Those with a title below are for a person. */
const ALL_CLASSES: DecisionClass[] = ["engineering", "sensitive_path", "scope", "dependency", "task_budget", "spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction", "operations"]
const TITLES: Partial<Record<DecisionClass, string>> = {
  legal: "A question about law or licences",
  data_policy: "A question about data",
  spend_limit: "A question about money",
  promise: "A promise to customers",
  security_lowered: "A question about lowering a protection",
  release: "A question about a release",
  direction: "A question about direction",
}

const sentence = (text: string) => {
  const t = text.trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}

/** A short stable mark of a text (FNV-1a), for ids that must change when the text does. */
function mark(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** The calendar day of `at` where the engine counts its days. Without a zone that is the one of this computer. */
const day = (at: Millis, zone: string | undefined): string => new Date(at).toLocaleDateString("sv-SE", zone ? { timeZone: zone } : {})

function item(
  ctx: PolicyContext,
  key: string,
  kind: AttentionKind,
  cls: DecisionClass,
  task: Id | null,
  title: string,
  body: string,
  options: Attention["options"] = [],
): Attention {
  return { id: `${ctx.workstream}:${key}`, workstream: ctx.workstream, kind, class: cls, task, title, body: scrub(body), options, opened: ctx.now, resolved: null, resolvedBy: null, answer: null }
}

/**
 * Open questions a person has to answer. The id holds a mark of the wording, so a new question about the same
 * task is a new item, and the engine's mark of the asking when it has one, so the same question asked again is too.
 */
function questions(ctx: PolicyContext): Attention[] {
  return ctx.questions.flatMap(q => {
    if (q.for !== "owner") return []
    // An engine that says what kind of decision it is knows better than its words, and it writes its question for a person. A word that is not known here is no kind.
    const said = q.class && ALL_CLASSES.includes(q.class) ? q.class : null, sorted: Sorted = said ? { class: said, ask: said in TITLES, matched: true } : classify(q)
    if (!sorted.ask) return []
    const advice = q.options[0]
    const body = [
      // Its options say themselves what they lead to.
      advice && !said ? `Advice: ${sentence(advice.answer)}${advice.result ? ` ${sentence(advice.result)}` : ""}` : "",
      said ? "" : q.question,
      q.background,
      sorted.matched ? "" : "This question did not fit a known kind, so it is shown to you to be safe.",
    ]
    const options = q.options.map((o, i) => ({ id: String(i + 1), label: o.answer, detail: o.result }))
    const title = said ? q.question : sorted.matched ? TITLES[sorted.class]! : "A question for you"
    const key = `q:${q.id}:${mark(q.question)}${q.asked ? `:${q.asked}` : ""}`
    return [{ ...item(ctx, key, "question", sorted.class, q.task, title, body.filter(Boolean).join("\n\n"), options), ...(q.card ? { card: q.card, needs: q.card.needs } : {}) }]
  })
}

const overCap = (s: EngineSnapshot) => s.spend.cap !== null && s.spend.cap > 0 && s.spend.today >= s.spend.cap

/** The daily limit. One item per day and limit, so a limit that is raised and reached again is told again. */
function limit(ctx: PolicyContext): Attention[] {
  if (!overCap(ctx.snapshot)) return []
  const cap = ctx.snapshot.spend.cap!
  const body = `The engine has spent today's limit of $${cap.toFixed(2)}. No new work starts until tomorrow.\n\nTo go on today, raise the daily limit in the engine's settings. This closes by itself when spending is under the limit again.`
  return [item(ctx, `limit:${day(ctx.now, ctx.zone)}:${cap}`, "limit", "spend_limit", null, "Today's spending limit is reached", body)]
}

/** The engine itself: silent or stopped for a while, or paused by its own doing. */
function engine(ctx: PolicyContext): Attention[] {
  const { state, reason } = ctx.snapshot
  const lasting = ctx.now - ctx.stateSince >= LONG
  const out: Attention[] = []
  if (state === "unreachable" && lasting)
    out.push(
      item(
        ctx,
        `engine:unreachable:${ctx.stateSince}`,
        "engine",
        "operations",
        null,
        "The engine does not answer",
        "The engine has not answered for more than two minutes. What you see is its last known state.\n\nCheck that it is still running where it was started. This closes by itself when it answers again.",
      ),
    )
  // A stop at the daily limit is the limit item's story.
  if (state === "stopped" && lasting && !overCap(ctx.snapshot))
    out.push(
      item(
        ctx,
        `engine:stopped:${ctx.stateSince}`,
        "engine",
        "operations",
        null,
        "The engine has stopped",
        `The engine has started no new work for more than two minutes. It says: ${sentence(reason || "no reason given")}\n\nLook at the engine where it runs. This closes by itself when work starts again.`,
      ),
    )

  // A pause the engine made itself needs someone to look. The adapter names the line for as long as that pause lasts,
  // so the item is there however long ago the line was written, and after a restart of this service too.
  const held = ctx.snapshot.held
  if (state === "paused" && held)
    out.push(
      item(
        ctx,
        `engine:paused:${held.id}`,
        "engine",
        "operations",
        null,
        "The engine paused itself",
        `${trim(held.text)}\n\nNothing new starts until someone looks at the engine where it runs. This closes by itself when the engine runs again.`,
      ),
    )
  return out
}

// ── Decisions ────────────────────────────────────────────────────────────────

const short = (title: string) => (title.length > 80 ? `${title.slice(0, 79).trimEnd()}…` : title)

/** What an engine line settled, or null when it settled nothing. `by` is the attempt that decided, when it is known. */
function settled(ctx: PolicyContext, m: MatchedEvent, family: string, parts: RegExpExecArray, by: Attempt | null): Pick<Decision, "class" | "summary" | "why"> | null {
  const name = m.task ? `"${short(m.task.title)}"` : (m.event.task ?? "the task")
  switch (family) {
    case "signed":
      return { class: "sensitive_path", summary: `Signed off ${name}.`, why: content(parts[1]!, [], by?.detail, true) }
    case "sent back":
      return { class: "sensitive_path", summary: `Sent ${name} back to the coder.`, why: content(parts[1]!, [], by?.detail, true) }
    case "refused thrice":
      return { class: "sensitive_path", summary: `Refused ${name} for the third time.`, why: content(parts[1]!, [], by?.detail, true) }
    case "rescued": {
      const summary = parts[1] === "repaired" ? `Repaired the task ${name}.` : parts[1] === "dropped" ? `Dropped ${name}.` : `Split ${name} into smaller tasks.`
      return { class: "scope", summary, why: content(parts[2]!, [220], by?.detail, true) }
    }
    case "decided": {
      // The director answered what was an open question. Its class says whose decision that would have been.
      const sorted = classify({ question: parts[2]!, background: "", options: [] })
      const summary = parts[1] === "decided" ? `Answered the open question on ${name}.` : `Revised the decision on ${name}.`
      return { class: sorted.matched && sorted.ask ? sorted.class : "scope", summary, why: content(parts[2]!, [160, 200]) }
    }
    case "direction": {
      const changes = parts[1] === "1" ? "1 change" : `${parts[1]} changes`
      return { class: "direction", summary: `Changed the plan: ${changes}.`, why: content(parts[2]!, [200], ctx.snapshot.direction.text, true) }
    }
    case "cause":
      return { class: "engineering", summary: `Found why ${name} kept failing and started it again.`, why: content(parts[1]!, [160], by?.detail, true) }
    default:
      return null
  }
}

function decision(ctx: PolicyContext, m: MatchedEvent): Decision[] {
  const known = phrase(m.event.text)
  if (!known) return []
  const by = decider(known.family, m)
  const made = settled(ctx, m, known.family, known.parts, by)
  if (!made) return []
  return [{ id: `${ctx.workstream}:d${m.event.id}`, workstream: ctx.workstream, task: m.task?.id ?? null, ...made, why: scrub(made.why), by: by?.agent ?? "system", at: m.event.at }]
}

/**
 * Sorts what happened into decisions that are only reported and attention items that wait on a person.
 * The result depends only on the context, so the same pass gives the same answer.
 *
 * A change of direction is a decision. The engine has no mark that says a direction waits for its
 * owner (`direction.asked` means a review was requested, which waits on the director), so a person
 * hears about direction through a question, like everything else.
 */
export function policy(ctx: PolicyContext): PolicyResult {
  return {
    attention: [...questions(ctx), ...limit(ctx), ...engine(ctx)],
    decisions: ctx.events.flatMap(m => decision(ctx, m)),
  }
}
