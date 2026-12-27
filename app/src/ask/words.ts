// The sentences of a question and of what became of an answer. From section 6 of docs/product.md.

import type { Ask } from "../calls"
import type { Question } from "./classes"

export const ASK = {
  own: "In your own words",
  ownAnswer: "Answer in my own words",
  chooseFirst: "Choose an answer first.",
  writeFirst: "Write your answer first.",
  update: "Update the app to decide this.",
  updateSays: "This app does not know this kind of question yet, so it cannot show what your answer would do. It goes on waiting until somebody answers.",
  changed: "This changed while you read it.",
  changedSays: "Nothing was sent. This is how it stands now.",
  agree: "Agree and start",
  different: "Something should be different",
  whatDifferent: "What should be different?",
  sendBack: "Send it back with this",
  before: "Nothing is made before you agree.",
  openPoints: "You left this open, and it was read like this",
  foreman: "Ask Quin",
  change: "Look at the change",
  openGoal: "Open the goal",
  noYes: "No answer is never a yes.",
  waitsNoMore: "It does not wait any more",
  /** After the window for a yes was closed, or its time was over. */
  noProof: { what: "You did not say yes to it.", now: "Nothing was sent. What you chose is still here." },
  notTaken: { what: "The factory cannot take an answer to this at the moment.", now: "Nothing was sent. What you chose is still here. Try it again in a moment." },
} as const

export const STEPS = ["Saved here", "The factory has it", "Work goes on"] as const

/** "Until 24 hours before" as a part of a sentence. A word that is written in capitals, a name and "I" stay as they are. */
export function inside(label: string): string {
  const words = label.trim().replace(/\s+/g, " ").replace(/\.$/, "")
  const short = words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words
  return /^\p{Lu}\p{Ll}/u.test(short) ? short.charAt(0).toLowerCase() + short.slice(1) : short
}

/** The words of the button. It repeats what was chosen, so nobody sends something else than what they read. */
export const answerWith = (label: string | null): string => (label === null ? "Answer" : `Answer: ${inside(label)}`)

export const left = (count: number): string => `Next question, ${count} left`
export const whileAway = (factory: string): string => `You can answer as soon as ${factory} answers again. What you chose stays here.`
export const waitsFor = (who: string): string => `This waits for ${who}. You can read it, and they answer.`

/** "Claude Code, for Anna". Many programs have the person in their name already: "Claude Code for Anna". */
export const whoAsked = ({ by }: Pick<Ask, "by">): string => (by.for && !by.name.includes(by.for) ? `${by.name}, for ${by.for}` : by.name)

// ── What goes on meanwhile ───────────────────────────────────────────────────

type Task = { id: string; status: string; blockedBy: readonly string[] }

/**
 * What goes on while a question waits. It is counted from the tasks of the goal, and nothing is said when it is not known:
 * `going` is false while the goal or its project stands still, and then nothing goes on, whatever the tasks say.
 */
export function meanwhile(of: Question, tasks: readonly Task[] | null, going: boolean): string {
  if (of.about?.kind !== "task" || !tasks || !going) return ""
  const { id } = of.about
  const open = tasks.filter((task) => task.id !== id && task.status !== "done" && task.status !== "canceled")
  const waits = new Set([id])
  // A task that waits for one that waits, waits as well.
  for (let before = 0; before !== waits.size; ) {
    before = waits.size
    for (const task of open) if (task.blockedBy.some((other) => waits.has(other))) waits.add(task.id)
  }
  const held = waits.size - 1
  if (open.length > held) return held ? `${held === 1 ? "One other piece" : `${held} other pieces`} of this goal waits with it. Everything else goes on.`.replace("pieces of this goal waits", "pieces of this goal wait") : "Everything else in this goal goes on."
  return held ? "The rest of this goal waits for your answer." : "It is the last piece of this goal."
}
