// Which answers may be another one after something happened. It is better to ask once too often than to show what is not true
// any more: an answer that is still the same costs one short "same".

import type { Name } from "./line"

/** An event as `events.stream` gives it. `says` can hold the words of an agent. */
export type Happening = { mark: string; at: number; type: string; project: string | null; id: string | null; says: string; data?: unknown }

/** For the first word of an event: the nouns and names whose answers it touches. */
const TOUCHES: Record<string, string> = {
  goal: "goals contracts plans tasks.list projects notices factory.status",
  // What one task does decides whether another one still waits for it, so every task is asked again and not only this one.
  task: "tasks goals plans changes agents projects notices factory.status",
  attempt: "attempts agents tasks goals changes spending limits projects factory.status",
  agent: "agents attempts projects.status factory.status",
  message: "messages channels tasks.get",
  // Who has a message, what colleagues say to each other and what became of a wish stand under the messages themselves.
  turn: "messages channels",
  exchange: "messages channels",
  wish: "messages channels",
  channel: "channels",
  question: "questions goals contracts plans tasks projects notices factory.status",
  decision: "decisions tasks.get projects.status",
  finding: "findings tasks.get goals.get",
  validation: "validations goals findings proof projects.status",
  change: "changes comments tasks goals projects notices",
  release: "releases goals projects factory.status",
  ask: "asks questions proposals projects.status factory.status",
  // Long work is mostly about a project: it is made, checked or taken away.
  job: "jobs projects validations factory.status",
  chat: "chats proposals",
  work: "projects goals tasks agents factory.status",
  limit: "limits spending projects notices factory.status",
  trouble: "trouble factory providers accounts models projects notices",
  program: "programs asks",
}
/** These have an id of their own in what is asked for. Something that happened to another one is not about it. */
const OWN = ["goal", "chat", "job", "ask"]
/** After these anything can be another one: a yes carries out what was asked for, whatever it was. */
const ANYTHING = /^(asks\.settle|proposals\.confirm|calls\.run)$/

const HEARD = new Set(Object.values(TOUCHES).flatMap((names) => names.split(" ")))
const nounOf = (name: string): string => name.slice(0, name.indexOf("."))
const names = (list: string | undefined, name: string): boolean => !!list && list.split(" ").some((each) => each === name || each === nounOf(name))

/** Whether anything ever tells that this answer changed. The others are asked again now and then while somebody looks at them. */
export const isHeard = (name: Name): boolean => HEARD.has(name) || HEARD.has(nounOf(name))

export function touches({ type, project, id }: Happening, name: Name, input: Record<string, unknown>): boolean {
  const kind = type.split(".")[0]!
  if (!names(TOUCHES[kind], name)) return false
  if (project !== null && input.project !== undefined && input.project !== project) return false
  return !(OWN.includes(kind) && id !== null && input[kind] !== undefined && input[kind] !== id)
}

/** The same for a change that this window made itself, so that it shows also when no event tells of it. */
export function changedBy(change: Name, given: Record<string, unknown>, name: Name, input: Record<string, unknown>): boolean {
  if (ANYTHING.test(change)) return true
  if (given.project !== undefined && input.project !== undefined && input.project !== given.project) return false
  const noun = nounOf(change)
  return noun === nounOf(name) || names(TOUCHES[noun === "merges" ? "change" : noun.replace(/s$/, "")], name)
}
