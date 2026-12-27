// Going to the talk of a goal to say something. The words that are given stand in the field, and nothing is sent by it.

import type { Id } from "@protocol"
import type { Ways } from "../ask/ways"
import type { Factory } from "../factory"
import { goGoal } from "../rooms"

/** Where the unsent text of a talk is kept. */
export const draftOf = (project: Id, goal: Id): string => `${project}/goal-talk/${goal}`

export function toTalk(factory: Factory, project: Id, goal: Id, words = ""): void {
  const key = draftOf(project, goal)
  // What somebody typed there already is never written over.
  if (words && !factory.memory.drafts.get()[key]?.trim()) factory.memory.setDraft(key, words)
  goGoal(factory, project, goal, "talk")
  // The part can come a moment later. Without it the field is still one press away.
  setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-talk="${CSS.escape(goal)}"] textarea`)?.focus(), 120)
}

/** Where a question leads that stands with its own goal. */
export const WAYS: Ways = {
  goal: ({ factory, project, goal }) => goGoal(factory, project, goal),
  talk: ({ factory, project, goal }, words) => toTalk(factory, project, goal, words),
}
