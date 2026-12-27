// Going to a talk that belongs to no goal: the one with Quin, who leads the work of a project.

import type { Id } from "@protocol"
import type { Factory } from "../factory"
import { own } from "../store"

/** The talk that nobody said anything in yet. */
export const NEW = "new"

/** Where the unsent text of such a talk is kept. */
export const draftOf = (project: Id, chat: Id | null): string => `${project}/foreman/${chat ?? NEW}`

/** Opens a new talk with some words in its field. Nothing is sent by it, and what somebody began there stays above them. */
export function toForeman(factory: Factory, project: Id, words = ""): void {
  const key = draftOf(project, null)
  const begun = own(factory.memory.drafts.get(), key)?.trimEnd() ?? ""
  if (words && !begun.endsWith(words.trimEnd())) factory.memory.setDraft(key, begun ? `${begun}\n\n${words}` : words)
  factory.bench.open(`foreman:${NEW}`, { ws: project })
}
