// Where each operation can be done in the app. Nothing that a factory can do is left without a place: it has a form in the box,
// or it says here why it has none and where it is done instead. Section 9 of docs/product.md.

import { isBuilt, operation, type Name } from "../../../api/operations"
import { areaOf } from "./book"
import { waitingFor } from "./sentences"

export type Way =
  /** A form of its own, and a button. */
  | { is: "form" }
  /** The form shows what it will ask for, and has no button. */
  | { is: "later"; waits: string[] }
  /** The command does it, and nothing else can. */
  | { is: "command"; why: string }
  /** It has a window or a page of its own, because of what goes in or comes out. */
  | { is: "elsewhere"; why: string }

const ELSEWHERE: Partial<Record<Name, string>> = {
  "events.stream": "This never ends, so it is no answer. The app listens to it all the time, and every screen shows what is new by itself.",
  "agents.watch": "This never ends, so it is no answer. The page of a colleague shows what it does while it works.",
  "factory.identity": "The app does this by itself each time it connects, so that nobody can stand in for your factory.",
  "invites.look": "A code is only typed on the page where a new device signs in.",
  "invites.accept": "A code is only typed on the page where a new device signs in.",
  "programs.request": "A program does this for itself. Its request then waits for you.",
  "programs.fetch": "A program does this for itself, once, after your yes.",
  "asks.settle": "Every request has a window of its own, which shows what will happen and where you say yes or no.",
  "proofs.add": "What shows that it is you is never typed here. It has a window of its own under People.",
  "proofs.remove": "What shows that it is you is never typed here. It has a window of its own under People.",
  "secrets.set": "A key or a password is never typed here. It goes into the window of the vault, which no page can read.",
  "backups.open_keys": "A recovery word is never typed here, because it opens every key. The command asks for it without showing it: daychain backups:open-keys",
}

export function wayOf(name: Name): Way {
  const it = operation(name)
  if (it.at === "computer") return { is: "command", why: it.except.call ?? "Only the computer in front of you can do this." }
  if (it.at === "administrator") return { is: "command", why: it.except.call ?? "Only somebody who runs the server can do this, on the server itself." }
  const elsewhere = ELSEWHERE[name]
  if (elsewhere && isBuilt(it)) return { is: "elsewhere", why: elsewhere }
  return isBuilt(it) ? { is: "form" } : { is: "later", waits: waitingFor(name) }
}

/** The pages on which the operations of an area are done day by day, as section 9 of the design has them. */
const PAGES: readonly (readonly [page: string, areas: readonly string[]])[] = [
  ["The goal", ["goals", "contracts", "plans", "tasks", "validations", "proof", "findings", "checks"]],
  ["Home, and the talk of the goal", ["questions", "proposals", "asks", "approvals", "decisions"]],
  ["The goal, and Live", ["products", "releases", "places", "domains", "copies"]],
  ["The page of a colleague, and Team", ["agents", "attempts", "computers"]],
  ["The changes of a goal", ["changes", "comments", "merges", "publishing"]],
  ["Messages, and the talk of a goal", ["messages", "exchanges", "channels", "chats"]],
  ["Improvements", ["improvements", "signals", "issues", "inlets", "outcomes"]],
  ["How the factory works", ["wishes", "skills", "lessons", "parts", "rules", "memory", "scorers", "benchmarks", "library", "history"]],
  ["The project", ["projects", "files", "work"]],
  ["All factories", ["factory", "factories", "trouble", "logs", "server", "updates", "backups"]],
  ["Limits and use", ["limits", "spending", "breakers"]],
  ["Models", ["models", "providers", "accounts", "routing"]],
  ["Settings", ["settings", "autonomy", "imports"]],
  ["Connections", ["connectors", "plugins", "automations", "webhooks", "secrets"]],
  ["People, and Outside agents", ["people", "invites", "devices", "tokens", "programs", "proofs", "me", "shares"]],
  ["Alerts", ["notices"]],
  ["Record", ["records", "calls"]],
  ["This box, and every screen", ["search", "operations", "events", "jobs"]],
]
/** Null for an area that the design has no page for. A test says so. */
export const pageOf = (name: Name): string | null => PAGES.find(([, areas]) => areas.includes(areaOf(name)))?.[0] ?? null
