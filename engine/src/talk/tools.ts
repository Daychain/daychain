// The tools for talking, as a model sees them: name, hint and arguments. What they do is in the files beside this one; who has them, in core/grants.ts.
// A tool that is not built is not offered. TALK_TOOLS is the whole list, for whoever wires one up.

import { fault, s } from "../tools/schema.ts"
import { TALK_LIMITS, type Until } from "./types.ts"

const UNTIL = ["task-in-project", "point-proven", "goal-over"] as const satisfies readonly Until[]
export const LOOK_AT = ["task", "goal", "change", "file", "messages", "decision", "memory", "checks"] as const
export type LookAt = (typeof LOOK_AT)[number]

export type TalkToolForm = { name: string; hint: string; schema: Record<string, unknown>; effect: "read" | "write"; /** "work": a session at work that writes. "short": the short session. "maker": one whose work was refused. */ for: ("work" | "short" | "maker")[] }

/** Two people can write to the same colleague in one step. */
const turn = s.text("The turn it is about. Left out: the one you read last.", 40)

/** Step 1: a colleague answers. */
export const ANSWER: TalkToolForm = {
  name: "answer", for: ["work"], effect: "write",
  hint: "Answer a person who wrote to you while you work. Only for a message that came in a block with your mark. Then go on with your task.",
  schema: s.object({ turn: s.text("The turn that the block names, for example t_01J8.", 40), text: s.text("What you say to them: the answer first, one to three short sentences. A dash when nothing needs to be said.", TALK_LIMITS.answerChars),
    // With a tool of its own only, a model answers "that is outside my task", and nobody hears of it.
    pass_on: s.text("What they want, or mention about the business or the product, that your task does not say, in a few everyday words, for example \"open until 8 on Fridays\". It goes to Quin, and nobody else hears of it. Empty for a question or thanks.", TALK_LIMITS.lineChars, 0) }, ["turn", "text"]),
}
export const PASS_ON: TalkToolForm = {
  name: "pass_on", for: ["work", "short"], effect: "write",
  hint: "Hand a wish of the person to Quin, who leads the team, because you cannot carry it out here. The person's own words go with it. The program tells them that it was passed on.",
  schema: s.object({ line: s.text("The wish in a few everyday words, for example: a green button in the mail.", TALK_LIMITS.lineChars), turn }, ["line"]),
}
export const TAKE_BACK: TalkToolForm = {
  name: "take_back", for: ["work", "short"], effect: "write",
  hint: "Take back a wish that stands under \"Open wishes\", because the person does not want it any more. Not for something they just said and took back at once: then there is nothing to do.",
  schema: s.object({ wish: s.text("The id under \"Open wishes\".", 40), turn }, ["wish"]),
}
/** Step 2: stop and tell me when. */
export const HOLD: TalkToolForm = {
  name: "hold", for: ["work", "short"], effect: "write",
  hint: "The person wants the work to stop or to wait, and still wants it after their last message. The work is held at the next step until they say how to go on.",
  schema: s.object({ turn }, []),
}
export const TELL_WHEN: TalkToolForm = {
  name: "tell_when", for: ["work", "short"], effect: "write",
  hint: "The person wants to hear when something is so. Only for what the record knows: a task is in the project, a point is proven, or a goal is over. Nothing else can be promised.",
  schema: s.object({ about: s.text("The id of the task, the point or the goal, for example T41.", 60), until: s.one(UNTIL, "What it waits for."), turn }, ["about", "until"]),
}
/** Step 5: colleagues among themselves. `say` keeps its name and gets these arguments in the place of `kind` and `body`. The names that can be reached go into its hint for each session. */
export const SAY: TalkToolForm = {
  name: "say", for: ["work"], effect: "write",
  hint: "Write to colleagues who work on the same goal, or to Quin, when they have to do or know something they do not know yet.",
  schema: s.object({
    to: s.list(s.text(undefined, 100), TALK_LIMITS.colleagues, "Who has to act, by name. Whoever should answer stands first.", 1),
    about: s.text("One line for the owner: what a customer would notice, in everyday words, without task numbers or names from the code.", TALK_LIMITS.lineChars),
    text: s.text("One message they can work with: what you saw, where, what it leads to, what you need from them.", TALK_LIMITS.betweenChars),
    answer: s.flag("Whether you need an answer. With false nobody writes back."),
  }),
}
export const OBJECT: TalkToolForm = {
  name: "object", for: ["maker"], effect: "write",
  hint: "You looked at the place and see a finding differently. The one who judged answers you, and your work waits until then. Open the file first. Once for each finding, unless you are asked something back.",
  schema: s.object({ finding: s.text("The id of the finding, for example F-T41-118-1.", 80), text: s.text("What you saw, where, and why it is not as the finding says.", TALK_LIMITS.betweenChars) }),
}
export const LOOK_UP: TalkToolForm = {
  name: "look_up", for: ["short"], effect: "read",
  hint: "Look something up in the record before you answer. Three things at most are usually enough.",
  schema: s.object({ what: s.one(LOOK_AT, "Where to look."), words: s.text("An id, a path or a few words.", 200) }),
}
export const TALK_TOOLS = [ANSWER, PASS_ON, TAKE_BACK, HOLD, TELL_WHEN, SAY, OBJECT, LOOK_UP]

/** The last line of a session that speaks for a colleague in an exchange. See `Closing`. */
export const closingSchema = (judge: boolean): Record<string, unknown> => s.object({
  about: s.text(undefined, TALK_LIMITS.lineChars), text: s.text(undefined, TALK_LIMITS.betweenChars), answer: s.flag(), ...(judge ? { look_again: s.flag() } : {}),
}, ["about", "text", "answer"])
export const closingFault = (value: unknown, judge: boolean): string | null => fault(closingSchema(judge), value)
