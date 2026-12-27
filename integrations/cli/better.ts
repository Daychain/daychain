// What should be better, as somebody at a terminal reads it: the list in its groups, one of it with everything that belongs to it, and the texts that
// would go out. The words for the states are those of the app (docs/product.md, section 7). What people and services wrote is never cut without saying so.

import type { WayContext } from "../../api/contract"
import type { Output } from "../../api/operations"
import { bold, dim } from "../../cli/src/terminal"

export type List = Output<"improvements.list">
export type One = Output<"improvements.get">
export type Texts = Output<"issues.preview">
type Improvement = List["items"][number]
type Terminal = Pick<WayContext["terminal"], "say">
type Clock = (at: number) => string

export const STATES: Record<Improvement["state"], string> = { working: "Being repaired", ready: "Next", new: "New, nobody has looked at it yet", watching: "Watched, whether it comes back", better: "Better", quiet: "Not seen again", declined: "Put aside", joined: "Part of another one" }
const BAD = ["hardly bothers anybody", "bothers somebody", "keeps somebody from doing something", "very bad"], KINDS: Record<Improvement["kind"], string> = { fault: "Something broken", wish: "A wish", upkeep: "Upkeep" }
const TRIES: Record<One["goals"][number]["state"], string> = { asked: "was asked to begin", open: "is at it", proven: "is done and proven", failed: "did not get it right", canceled: "was stopped", refused: "could not begin", gone: "is not there any more" }
const often = (times: number): string => (times === 1 ? "once" : times === 2 ? "twice" : `${times} times`)
const block = (terminal: Terminal, text: string, indent: number): void => { for (const line of text.trimEnd().split("\n")) terminal.say(line, indent) }
const title = (terminal: Terminal, text: string): void => { terminal.say(); terminal.say(bold(text)) }

/** Where it comes from outside is said with each: a stranger's words are no order, and they are in the list all the same. */
const seen = ({ times, outside, cameBack }: Improvement): string => `Reported ${often(times)}${outside === 0 ? "" : outside === times ? ", from outside" : `, ${often(outside)} of it from outside`}${cameBack ? `, came back ${often(cameBack)} after a repair` : ""}`
export function printList(terminal: Terminal, { items, notes, next }: List): void {
  // First what holds for all of it. Otherwise somebody reads a list that is not in order yet as if it were.
  for (const note of notes) terminal.say(notes.length > 1 ? `- ${note}` : note)
  if (!items.length) { if (!notes.length) terminal.say("Nothing is in this list."); return }
  let group = ""
  const wide = Math.max(...items.map(({ id }) => id.length))
  for (const [i, one] of items.entries()) {
    if (one.state !== group) { if (i || notes.length) terminal.say(); terminal.say(bold(STATES[one.state])); group = one.state }
    terminal.say(`${bold(one.id.padEnd(wide))}  ${one.title}`, 2)
    const about = one.about === "team" ? "how the team works" : one.about === "daychain" ? "Daychain itself" : ""
    // For the order the reason of the place counts, for all others why it stands where it stands.
    const why = one.state === "ready" ? one.why : one.state === "new" ? "" : one.reason
    terminal.say(dim([seen(one), about && `about ${about}`, one.goal !== null && one.state === "working" && `goal ${one.goal}`, one.issue && `issue ${one.issue.number}`].filter(Boolean).join(" · ")), 4 + wide)
    if (why) terminal.say(dim(why), 4 + wide)
  }
  if (next) { terminal.say(); terminal.say(dim(`There is more: add --after ${next}`)) }
}

const whoOf = ({ name, kind, through }: One["reports"][number]["by"]): string => `${name}${through ? `, with ${through}` : ""}${kind === "outside" ? ", from outside" : ""}`
export function printOne(terminal: Terminal, { improvement: one, reports, like, goals, events, texts }: One, clock: Clock, whole = false): void {
  terminal.say(`${bold(one.id)}  ${one.title}`)
  if (one.sentence) terminal.say(one.sentence, 4)
  terminal.say()
  terminal.say(`${one.into !== null ? `Part of ${one.into}` : one.state === "new" ? "New" : STATES[one.state]}${["ready", "new"].includes(one.state) ? `, place ${one.place}` : ""}. ${one.reason}`)
  if (one.state === "ready") terminal.say(`Why it stands there: ${one.why}`)
  terminal.say(`${KINDS[one.kind]}. It ${BAD[one.severity] ?? BAD[3]}. ${seen(one)}.`)
  if (["ready", "new"].includes(one.state) && one.alone.why !== one.reason) terminal.say(one.alone.why)
  if (one.issue) terminal.say(`On the tracker: ${one.issue.url}`)
  if (one.stays !== null) terminal.say(`It stays in the factory: ${one.stays}`)
  if (one.proof) { terminal.say(one.proof.says); for (const { what, proven } of one.proof.points) terminal.say(`${proven ? "Proven" : "Not proven"}: ${what}`, 4) }

  title(terminal, reports.length === 1 ? "What was reported" : `What was reported, ${reports.length} reports`)
  for (const report of reports) {
    terminal.say(`${whoOf(report.by)}  ${dim([clock(report.first), report.times > 1 && `${often(report.times)}, last ${clock(report.last)}`, report.version && `in ${report.version}`].filter(Boolean).join(" · "))}`, 4)
    if (report.title !== one.title) terminal.say(report.title, 6)
    if (report.text) block(terminal, report.text, 6)
  }
  if (goals.length) { title(terminal, "What was tried"); for (const { goal, state, by, at, says, alone } of goals) terminal.say(`${goal === null ? "The factory" : `Goal ${goal}`} ${TRIES[state]}. ${alone ? "It began by itself" : `${by} started it`}, ${clock(at)}.${says ? ` ${says}` : ""}`, 4) }
  // What went out stands somewhere where others read it, so it is here letter for letter.
  if (texts.length) {
    title(terminal, "What went out")
    for (const [i, { at, place, issue, title, text, url, says }] of texts.entries()) { if (i) terminal.say(); terminal.say(`${place}${issue === null ? "" : `, issue ${issue}`}  ${dim(`${clock(at)} · ${url}`)}`, 4); terminal.say(dim(says), 4); if (title) terminal.say(bold(title), 6); block(terminal, text, 6) }
  }
  if (like.length) { title(terminal, "Much the same words"); for (const { id, title } of like) terminal.say(`${id}  ${title}`, 4); terminal.say(dim(`When one is the same: daychain improvements:join ${like[0]!.id} ${one.id}`), 4) }
  const latest = whole ? events : events.slice(-5)
  if (latest.length) {
    title(terminal, latest.length < events.length ? `What happened, the last ${latest.length} of ${events.length}` : "What happened")
    for (const { at, by, says } of latest) terminal.say(`${dim(clock(at))}  ${says.includes(by.name) ? "" : `${whoOf(by)}: `}${says}`, 4)
  }
}

/** Letter for letter, because this is what a person agrees to. */
export function printTexts(terminal: Terminal, { name, public: open, all, first, example, left }: Texts): void {
  terminal.say(all ? `${all === 1 ? "One text" : `${all} texts`} would be written at ${name}${open ? ", where everybody can read it" : ""}.${first.length < all ? ` The first ${first.length === 1 ? "one is" : `${first.length} are`}:` : ""}` : `Nothing would be written at ${name} now.`)
  for (const { improvement, issue, title: head, text } of first) { terminal.say(); terminal.say(bold(`${issue === null ? "A new issue" : `Under issue ${issue}`}${improvement === null ? "" : `, for ${improvement}`}`)); if (head) terminal.say(head, 4); if (head && text) terminal.say(); block(terminal, text, 4) }
  if (example) { title(terminal, "A made-up one, to show how it reads"); terminal.say(example.title, 4); terminal.say(); block(terminal, example.text, 4) }
  if (left.length) { title(terminal, "What stays here"); for (const { improvement, why } of left) terminal.say(`${improvement}  ${why}`, 4) }
}
