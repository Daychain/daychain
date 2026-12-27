// What happens in an engine, told so that somebody who does not program can read along: who does what, and what came of it. The engine writes its
// record for itself. Its own words stand in quotation marks, and what only repeats another line is marked as small.

import { count, line, quote, upper } from "../words"

/** `small`: another line says it already, or it matters only to those who do the work. */
export type Told = { says: string; small?: true }

type About = {
  /** The task or the goal, as a sentence names it: `T1, "Show the opening hours"`. */
  on: string
  /** It is about a goal and not about one of its tasks. */
  whole: boolean
  /** The tasks of the goal are done, so it is about the finished product. */
  built?: boolean
  /** What has to be true afterwards is agreed, so now it is divided into tasks. */
  agreed?: boolean
  /** A person has sent it back, so it is written once more. */
  again?: boolean
}
/** How far the plan of a goal is. The engine keeps "contract" also for one that was sent back, and says so in its reason. */
export const planOf = ({ state, reason }: { state: string; reason: string }): Pick<About, "agreed" | "again" | "built"> => { const again = /^(?:The engine says: ")?The plan was sent back\b/.test(reason); return { agreed: state === "contract" && !again, again, built: ["validating", "done", "done_with_exceptions"].includes(state) } }
/** What somebody in this role does, and what comes after it when nothing is wrong. */
const WORK: Record<string, (o: About) => [does: string, then: string]> = {
  planner: ({ on, agreed, again }) => (again ? [`writes down again what will be true when ${on} is done, with the note it was sent back with`, "Then it can be read once more."] : agreed ? [`divides ${on} into tasks`, "Then the first task begins."] : [`writes down what will be true when ${on} is done`, "Then it can be read, and the tasks are made."]),
  tester: ({ on }) => [`writes the tests for ${on}`, "Then it is built, until these tests pass."],
  coder: ({ on }) => [`builds ${on}`, "Then it is tested, and another agent looks it over."],
  senior: ({ on }) => [`has taken over ${on}`, "Then it is tested, and another agent looks it over."],
  reviewer: ({ on, whole, built }) => (built ? [`looks over the finished product for ${on} as a whole`, "Then you hear what is proven and what is not."] : whole ? [`looks whether every point of ${on} can be tried out`, "Then the points can be read."] : [`looks over what was built for ${on}`, "If nothing is wrong, it goes into the project."]),
  signer: ({ on }) => [`looks at the sensitive part of ${on}`, "If nothing is wrong, it goes into the project."],
  user_tester: ({ on, whole }) => (whole ? [`tries out the product for ${on}, as somebody who uses it`, "Then you hear what is proven and what is not."] : [`tries out ${on}, as somebody who uses it`, ""]),
  rescuer: ({ on }) => [`looks for the reason why ${on} does not succeed`, "Then it is tried again."],
  explorer: ({ on }) => [`looks around in the project for ${on}`, ""],
  orchestrator: ({ on }) => [`decides how ${on} goes on`, ""],
}
export const workOf = (role: string, about: About): [does: string, then: string] => WORK[role]?.(about) ?? [`works on ${about.on}`, ""]
export const named = (id: string, title: string | null | undefined, most = 100): string => (title ? `${id}, ${quote(title, most)}` : id)

/** "Sent back (blocked): the reason" without its beginning. Null: there is no reason in it. */
const reasonIn = (text: string): string | null => { const found = /^[^:"]{1,60}: (.+)$/s.exec(line(text)); return found ? quote(found[1]!, 300) : null }

/** The last line that the engine writes about a goal or a task. The state alone is not enough: it is there already while the lines before it are still told. */
export const isLast = (text: string): boolean => /^(Done\b|Finished with exceptions\b|The goal was canceled\b|Merged into\b|It does this already\b)/.test(text)
/** How one point fared in the finished product, as the engine words it. */
const TRIED: Record<string, string> = { holds: "is proven", "shown by the project's own tests": "is shown by the project's own tests", "does not hold": "is not right yet", "not seen yet": "is not proven yet", "nobody can try it here": "cannot be tried here" }
export function goalStory(on: string, text: string, stands = false): Told {
  const why = reasonIn(text), plan = /^The plan is approved with (\d+) tasks?/.exec(text), tries = /^No usable plan after (\d+) tries?: /.exec(text), point = /^VAL-[\w-]+ ([^:]+): (.*)$/s.exec(text), begins = (words: string): boolean => text.startsWith(words)
  if (plan) return { says: `The plan for ${on} is ready: ${count(Number(plan[1]), "task")}.` }
  if (point && TRIED[point[1]!]) return { says: `Tried out: ${quote(point[2]!, 200)} ${TRIED[point[1]!]}.` }
  if (tries) return { says: `After ${count(Number(tries[1]), "try", "tries")} there is no plan for ${on}, and it goes no further by itself: ${why}` }
  if (begins("The plan was sent back")) return { says: `The points of ${on} are written again${why ? `, with this note: ${why}` : ""}.`, small: true }
  if (begins("Planning again: ")) return { says: `The plan for ${on} could not be used, so it is made once more: ${why}` }
  if (begins("Trying again: ")) return { says: `The finished product for ${on} is tried out once more: ${why}` }
  if (begins("Repairing what is wrong between the parts: ")) return { says: `The finished parts of ${on} do not fit together yet. That is repaired: ${why}` }
  if (begins("Repairing ")) return { says: `Not every point of ${on} is right yet. What is wrong is repaired.` }
  if (/^(On hold|Waiting): /.test(text)) return { says: `${upper(on)}, does not go on at the moment: ${why}` }
  if (begins("Work continues")) return { says: `${upper(on)}, goes on.` }
  return stands ? { says: `${upper(on)}, stands still: ${quote(text, 300)}` } : { says: `${upper(on)}: ${quote(text, 300)}`, small: true }
}
export function taskStory(on: string, text: string): Told {
  const why = reasonIn(text)
  if (text.startsWith("Sent back")) return { says: `${on}, is done once more: ${why ?? quote(text, 300)}` }
  if (/^(The task changed|Sent to a rescuer)\b/.test(text)) return { says: `${on}: ${quote(text, 300)}`, small: true }
  if (/^A rescuer found a way forward\b/.test(text)) return { says: `${on}, goes on. This held it up: ${quote(text.replace(/^A rescuer found a way forward\W*/, ""), 300)}` }
  return why ? { says: `${on}, does not go on at the moment: ${why}` } : { says: `${on}: ${quote(text, 300)}`, small: true }
}
export function attemptEnd(who: string, on: string, text: string): Told {
  const why = reasonIn(text)
  // What was refused is told with its task, and what was accepted with whoever goes on from there.
  if (text.startsWith("Finished")) return { says: `${who} is done with ${on}.`, small: true }
  if (text.startsWith("Refused")) return { says: `What ${who} did on ${on} was not accepted${why ? `: ${why}` : "."}`, small: true }
  if (text.startsWith("Lost")) return { says: `${who} was cut off at ${on}, and not because of the work${why ? `: ${why}` : "."}` }
  return text.startsWith("Stopped") ? { says: `${who} was stopped at ${on}.` } : { says: `${who} ended at ${on}: ${quote(text, 300)}` }
}
/** What agents settle on the way. What a person decided is told with the thing itself. The routine of agreeing and planning is told with the goal, and what was assumed stands in the question about it. */
export const decisionStory = (by: string, agent: boolean, text: string): Told => ({ says: `${agent ? "Decided without a person" : `Decided by ${by}`}: ${quote(text, 300)}`, ...(!agent || /^(Agreed (what|to what)|Assumed: |Approved the plan|Sent back the plan|Changed [A-Z]\d+: |Canceled [A-Z]\d+: )/.test(text) ? { small: true } : {}) })
export const findingStory = (text: string): string => {
  const [, state, rest] = /^(Fixed|Rejected|Open again): (.*)$/s.exec(text) ?? []
  return state ? `${{ Fixed: "A fault is repaired", Rejected: "What looked like a fault is none", "Open again": "A fault is back" }[state]}: ${quote(rest!, 300)}` : `A fault was found: ${quote(text, 300)}`
}
export const validationStory = (text: string): string => { const [, good, all] = /^(\d+) of (\d+) behaviours confirmed$/.exec(text) ?? []; return good ? `The finished product was tried out: ${good} of ${all} points are proven.` : `The finished product was tried out: ${quote(text, 300)}` }
