// Going to a goal and to its talk, from places that stand above all factories.

import type { Id } from "@protocol"
import type { Ways } from "../ask/ways"
import type { Factory } from "../factory"
import { draftOf, toTalk } from "../goal/toTalk"
import { goGoal } from "../rooms"
import { own } from "../store"
import { showFactory } from "../ui"

export function openGoal(factory: Factory, project: Id, goal: Id): void {
  showFactory(factory.id)
  goGoal(factory, project, goal)
}

/** Takes words to the talk of a goal. They stand in its field, below what somebody began there, and nothing is sent yet. */
export function sayThere(factory: Factory, project: Id, goal: Id, words: string): void {
  showFactory(factory.id)
  const key = draftOf(project, goal)
  const begun = own(factory.memory.drafts.get(), key)?.trimEnd()
  factory.memory.setDraft(key, begun ? `${begun}\n\n${words}` : words)
  toTalk(factory, project, goal)
}

/** Where a question on Home leads. */
export const WAYS: Ways = {
  goal: ({ factory, project, goal }) => openGoal(factory, project, goal),
  talk: ({ factory, project, goal }, words) => {
    showFactory(factory.id)
    toTalk(factory, project, goal, words)
  },
}
