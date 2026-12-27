// What an outside agent did, in words. The factory writes down every change and every refusal; what was only read is not in
// it. An entry names an operation and a thing by its number, and a page has neither of them.

import type { Ask, Item } from "../calls"
import type { State } from "../states"

export type Entry = Item<"records.list">

const DID: Record<string, string> = {
  "goals.create": "Started a goal", "goals.change": "Changed a goal", "goals.cancel": "Stopped a goal for good", "goals.finish": "Accepted a goal", "goals.pause": "Paused a goal", "goals.resume": "Let a goal go on",
  "contracts.propose": "Wrote down what a goal should reach", "contracts.agree": "Agreed with what a goal should reach", "plans.approve": "Said yes to a plan", "plans.reject": "Sent a plan back",
  "tasks.create": "Added a task", "tasks.retry": "Had a task tried again", "tasks.cancel": "Took a task out", "tasks.move": "Moved a task", "tasks.change": "Changed a task", "agents.message": "Told a colleague something", "agents.stop": "Stopped a colleague",
  "changes.approve": "Said yes to a change", "changes.send_back": "Sent a change back", "merges.approve": "Took a change into the project", "comments.add": "Wrote a remark", "comments.settle": "Settled a remark", "findings.settle": "Settled something that was found",
  "validations.run": "Had it all checked again", "checks.run": "Ran the checks", "questions.answer": "Answered a question", "questions.assign": "Gave a question to somebody", "questions.remind": "Reminded somebody of a question",
  "messages.post": "Wrote a message", "channels.join": "Went into a channel", "chats.create": "Began a conversation", "chats.send": "Said something to Quin", "chats.stop": "Stopped an answer", "proposals.dismiss": "Put a proposal aside",
  "work.pause": "Paused the work", "work.resume": "Let the work go on", "work.hand_over": "Handed work over", "wishes.add": "Made a wish", "signals.report": "Reported something", "products.open": "Opened the product", "products.remark": "Said what is not right",
  "files.send": "Sent a file", "library.save": "Kept words in the library", "memory.write": "Wrote something down to remember", "memory.dispute": "Doubted something that is remembered",
  "projects.create": "Added a project", "projects.setup": "Set a project up", "limits.set": "Changed a limit", "releases.go_live": "Put it live", "releases.roll_back": "Went back to the version before", "releases.prepare": "Put a release together",
  "invites.create": "Let somebody in", "programs.create": "Came in", "issues.create": "Wrote an issue", "lessons.propose": "Proposed a lesson", "improvements.start": "Began an improvement", "improvements.edit": "Changed an improvement",
}
/** The first word of each, for what was only tried or asked for: "Changed a limit" would not be true of that. */
const VERB: Record<string, string> = {
  Accepted: "accept", Added: "add", Agreed: "agree", Answered: "answer", Began: "begin", Came: "come", Changed: "change", Doubted: "doubt", Gave: "give", Had: "have", Handed: "hand", Kept: "keep", Let: "let", Made: "make", Moved: "move", Opened: "open",
  Paused: "pause", Proposed: "propose", Put: "put", Ran: "run", Reminded: "remind", Reported: "report", Said: "say", Sent: "send", Set: "set", Settled: "settle", Started: "start", Stopped: "stop", Told: "tell", Took: "take", Went: "go", Wrote: "write",
}
/** What it did, tried or asked for. Null: this app has no words for it. Then the sentence of the factory about the operation stands there. */
export function didOf(operation: string, how: "did" | "tried" | "asked" = "did"): string | null {
  const did = Object.hasOwn(DID, operation) ? DID[operation]! : null
  if (!did || how === "did") return did
  const [first = "", ...rest] = did.split(" ")
  return `${how === "tried" ? "Tried" : "Asked"} to ${[VERB[first] ?? first.toLowerCase(), ...rest].join(" ")}`
}
/** A request counts as done only when somebody said yes and it was carried out. */
export const howOf = (entry: Entry, ask: Ask | null): "did" | "tried" | "asked" => (!entry.ok ? "tried" : entry.ask && !(ask?.state === "yes" && ask.carried === "done") ? "asked" : "did")

/** What was not done, by the reason that the factory gives. Its own sentence is for the program, and names operations. */
const NOT: Record<string, string> = {
  "person-only": "Refused. Only a person can do this.",
  "not-allowed": "Refused. It was not given this.",
  role: "Refused. It has not the role for it.",
  limit: "Refused. That was over its limit.",
  "slow-down": "Refused. It asked too often.",
  "not-now": "Not done. It was not the moment for it.",
  "on-hold": "Not done. Work is on hold.",
  settled: "Not done. It was settled already.",
  changed: "Not done. It had changed in the meantime.",
  wrong: "Not done. Something in it was wrong.",
  "not-found": "Not done. The thing is not there.",
}

/** The words that somebody wrote, as they stand in an entry: `garden-shop, title: "A gift card", text: "…"`. */
export function quoteOf(detail: string | null, field: string): string | null {
  const at = detail?.indexOf(`${field}: "`) ?? -1
  if (!detail || at < 0) return null
  const from = at + field.length + 2
  for (let i = from + 1; i < detail.length; i++) {
    if (detail[i] === "\\") i++
    else if (detail[i] === '"') {
      try {
        return (JSON.parse(detail.slice(from, i + 1)) as string).trim() || null
      } catch {
        return null
      }
    }
  }
  // It was cut because it is long.
  return `${detail.slice(from + 1).replace(/\\.?$/, "").trim()}…`
}

/** The project that an entry is about, when it names one. */
export const projectOf = ({ detail }: Pick<Entry, "detail">, projects: readonly { id: string }[]): string | null => projects.find(({ id }) => detail === id || detail?.startsWith(`${id},`))?.id ?? null

export type Did = { mark: State; says: string }

/** What came of it. `ask` is the request that it became, when a person had to decide. */
export function whatCame(entry: Entry, ask: Ask | null, about: string | null): Did {
  if (!entry.ok) return { mark: "canceled", says: NOT[/^([a-z-]+):/.exec(entry.detail ?? "")?.[1] ?? ""] ?? "It was not done." }
  if (!entry.ask) return { mark: "done", says: about ?? "" }
  const [, code] = /^asked, ([A-Z0-9]{4,8})\b/.exec(entry.detail ?? "") ?? []
  const withCode = ask?.code ?? code
  const tail = withCode ? `, with the code ${withCode}` : ""
  if (!ask) return { mark: "waiting", says: "Not its call. It asked a person." }
  switch (ask.state) {
    case "open":
      return { mark: "waiting", says: `Not its call. It waits for a yes${tail}.` }
    case "yes":
      return ask.carried === "failed" || ask.carried === "unknown" ? { mark: "wrong", says: `${ask.settledBy?.name ?? "Somebody"} said yes${tail}. It did not work.` } : { mark: "done", says: `${ask.settledBy?.name ?? "Somebody"} said yes${tail}.` }
    case "no":
      return { mark: "canceled", says: `${ask.settledBy?.name ?? "Somebody"} said no.` }
    case "withdrawn":
      return { mark: "canceled", says: "It took the request back." }
    case "stale":
      return { mark: "canceled", says: "Things changed before somebody said yes." }
    default:
      return { mark: "canceled", says: "Nobody said yes in time." }
  }
}
