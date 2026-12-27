// Every small line under a message, an answer or an exchange. The app, the command and an outside agent show these words as they come, so that nobody words
// them a second time. They say only what the record says, and always a name in place of "he" or "she". docs/messages.md, section 2.

import type { Hold, Known, Says, WishState } from "./types"

export const QUIN_NAME = "Quin"
const FAILED: Record<string, string> = {
  "no-reply": "the model did not reply", "no-model": "there is no model that can be used now", "too-late": "the time for it is over", "interrupted": "the engine was stopped in between",
  "engine-away": "the factory's engine did not answer", "no-money": "today's limit for talking is used",
}
const PASSED: Record<string, (name: string) => string> = {
  "gone": name => `${name} is no longer in the team`, "no-money": () => "today's limit for talking is used", "no-voice": () => "this factory's engine cannot carry messages yet", "asked-quin": () => "you asked for it",
}
export const FOR_PEOPLE = "For people here. Quin answers when you name him."

export const turnSays: Says = ({ name, state, reason, since, instead, time }: Known): string => {
  switch (state) {
    case "waits":
      return reason === "next-step" ? `${name} reads this at the next step.` : reason === "one-model" ? "There is one model and it is working. The answer comes after this step." : reason === "engine-away" ? "The factory's engine does not answer." : ""
    case "read": case "left": return `Read by ${name}, ${time(since)}`
    case "looking": return reason === "judging" ? `${name} is judging right now. This is from the record.` : `${name} looks it up.`
    case "answered": return ""
    case "passed": return `${instead ?? QUIN_NAME} answers, because ${(PASSED[reason ?? ""] ?? PASSED["no-voice"]!)(name)}.`
    case "failed": return `Not answered: ${FAILED[reason ?? ""] ?? FAILED["no-reply"]}.`
  }
}

/** One line that somebody else worded, as a part of one of ours. It cannot end the quotation marks around it, and it stays one line. */
export const oneLine = (text: string, most = 80): string => { const line = text.replaceAll('"', "'").replace(/\s+/g, " ").trim(); return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line }

/** A sentence that ends in somebody's own words. They can bring their own mark. */
const ends = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`)
export function wishSays(state: WishState, line: string, o: { became?: string | null; because?: string | null } = {}): string {
  const about = oneLine(line)
  switch (state) {
    case "with-quin": return `With Quin: ${ends(about)} Not started.`
    case "goal": return ends(`It is a goal now: ${oneLine(o.became ?? line)}`)
    case "work": return ends(`In the work now: ${about}`)
    case "back": return ends(`Taken back: ${about}`)
    case "declined": return `Not done, because ${(o.because ?? "it cannot be done").replace(/\.$/, "")}: ${ends(about)}`
  }
}
/** `about` is the title of the goal or the task, or the words of the point. */
export const promiseSays = (until: string, about: string): string => `You hear it when "${oneLine(about, 100)}" is ${until === "task-in-project" ? "in the project" : until === "point-proven" ? "shown to work" : "finished, or cannot be"}.`
export const promiseTaken = (about: string): string => `Taken back. You will not hear about "${oneLine(about, 100)}".`
export const heldSays = (name: string, { state }: Pick<Hold, "state">): string => (state === "held" ? `${name} waits.` : `${name} put the work down after ten minutes. It begins again when you let it go on.`)
export const recordSays = (name: string, asOf: string): string => `This is from ${name}'s record, as of ${asOf}.`

const STANDS: Record<string, (by: string | null) => string> = { "talking": () => "Talking.", "settled": () => "Settled.", "look-again": by => `${by ?? "Somebody else"} looks again.`, "by-quin": () => "Quin settled it.", "stopped": by => `Stopped${by ? ` by ${by}` : ""}.` }
export const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "Somebody") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)
/** The subject is somebody's own wording. In quotation marks and before the state it cannot pass for a result. */
export const exchangeSays = (names: readonly string[], about: string, state: string, by: string | null): string => `${list(names)}: "${oneLine(about)}". ${(STANDS[state] ?? STANDS["talking"]!)(by)}`
