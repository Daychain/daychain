// The words that the app wrote itself. In the picture for a report every other word is covered at first: a word that is not
// known here can be the name of a customer.

import { ACTIONS } from "../actions"
import { initialState } from "../state"
import { STATES } from "../states"
import { allTypes } from "../tabs"
import { SAY, WORDS } from "../words"

/** What stands on the frame and has no other list. */
const FRAME = ["Daychain", "Find or do anything", "Arrange", "at work", "Goals", "Messages", "All messages", "All work", "Team", "This Mac", "This computer", "Advised", "You can look at", "Look at it", "Ask Quin", "What do you want to make better?", "The rest goes on without you."]
/** The app's own words around a number or a time, which say nothing about anybody. */
const COUNTED = [/^\d{1,2}$/, /^\d{1,3} (at work|new|of \d{1,3}( proven)?|points? to agree with)$/, /^\d{1,2}:\d{2}( [ap]m)?$/, /^(yesterday|today|\d{1,2} (minutes?|hours?|days?) ago)$/]

const tidy = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase()

let known: Set<string> | null = null
function ownWords(): Set<string> {
  // Without a factory a tab has only the name of its kind.
  const titles = allTypes().flatMap(({ title, page, addLabel = "" }) => {
    try {
      return [title({ workstream: "", arg: "", state: initialState }), page?.does ?? "", addLabel]
    } catch {
      return []
    }
  })
  const actions = ACTIONS.flatMap(({ name, does, group }) => [name, does, group])
  const states = Object.values(STATES).flatMap(({ word, means }) => [word, means])
  const words = Object.values(WORDS).flatMap(({ one, many, means }) => [one, many, means])
  return new Set([...FRAME, ...titles, ...actions, ...states, ...words, ...Object.values(SAY)].map(tidy).filter(Boolean))
}

/** Whether the app wrote this. A key on a button is one of the app. */
export function isOwn(text: string, element: Element | null): boolean {
  if (element?.closest("kbd")) return true
  known ??= ownWords()
  const words = tidy(text)
  return COUNTED.some((form) => form.test(words)) || known.has(words) || known.has(words.replace(/[.:…]$/, ""))
}
