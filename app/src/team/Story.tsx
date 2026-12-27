import { IconChevronRight } from "@tabler/icons-react"
import { useMemo, useState, type ReactNode } from "react"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { NotRead } from "../goal/Reading"
import type { Story as Told } from "./live"
import type { Note } from "./notes"
import { quoted } from "./plain"
import { clean, stepsOf, type Line, type Step } from "./steps"

type Props = {
  /** Whose it is. */
  who: string
  story: Told
  notes?: readonly Note[]
  /** So many steps show at first, the latest. */
  most: number
  /** Said where the story is empty. */
  empty?: ReactNode
  /** The work is over, whatever became of the story. */
  ended?: boolean
}

type Entry = { key: string; step: Step } | { key: string; note: Note }

/** Steps and notes in the order in which they happened. A note without a known place stands before the steps, as the older one. */
function together(steps: readonly Step[], notes: readonly Note[]): Entry[] {
  const all: Entry[] = notes.filter(({ after }) => after === null).map((note) => ({ key: note.key, note }))
  const placed = notes.filter((note) => note.after !== null)
  const before = (key: number) => placed.filter(({ after }) => after! < key)
  let told = 0
  for (const step of steps) {
    for (const note of before(step.key).slice(told)) all.push({ key: note.key, note })
    told = Math.max(told, before(step.key).length)
    all.push({ key: String(step.key), step })
  }
  for (const note of placed.slice(told)) all.push({ key: note.key, note })
  return all
}

/** A colleague reads what was said before the next step. So with a step that came later it is read. */
const isRead = ({ after, at }: Note, last: Step | undefined): boolean => !!last && (after === null ? (last.at ?? 0) > at : last.key > after)

/** What a colleague does, one line for each step. A press shows what was done in it, and what came out. */
export function Story({ who, story, notes = NONE, most, empty, ended = false }: Props) {
  const running = story.is !== "over"
  const steps = useMemo(() => stepsOf(story.lines, running), [story.lines, running])
  const all = useMemo(() => together(steps, notes), [steps, notes])
  const [more, setMore] = useState(0)
  if (story.is === "loading") return <Loading shape="list" what={`What ${who} did`} />
  if (story.is === "failed") return <NotRead why={story.why!} what={`What ${who} did`} works={ended ? "Everything else about this work." : "The work itself goes on."} inside />
  if (!all.length) return <p className="mate-quiet">{empty ?? `${who} has just begun. The first step will stand here.`}</p>
  const first = Math.max(0, all.length - most - more)
  const lastStep = steps.at(-1)
  return (
    <>
      {first ? (
        <div className="mate-before">
          <Button kind="bare" onPress={() => setMore(more + 40)}>
            {first === 1 ? "Show the step before" : `Show the ${first} before`}
          </Button>
        </div>
      ) : null}
      <ol className="mate-steps" aria-label={`What ${who} did`}>
        {all.slice(first).map((entry) => ("step" in entry ? <One key={entry.key} step={entry.step} last={entry.step === lastStep} /> : <Said key={entry.key} note={entry.note} who={who} read={isRead(entry.note, lastStep)} ended={ended} />))}
      </ol>
    </>
  )
}
const NONE: readonly Note[] = []

/** So much of the last words shows without a press. */
const WORDS = 320

function One({ step, last }: { step: Step; last: boolean }) {
  const [open, setOpen] = useState(false)
  const { title, more, did, is, at, own } = step
  const opens = did.length > 0 || (more !== "" && !last) || more.length > WORDS
  // What is said now is news, so it is read without a press.
  const words = last && more ? (more.length > WORDS && !open ? `${more.slice(0, more.lastIndexOf(" ", WORDS))}…` : more) : open ? more : ""
  const inside = (
    <>
      <StateMark of={is} />
      <span className="mate-step-words">
        <span className="mate-step-title">{title}</span>
        {last && words ? <span className="mate-step-last">{quoted(words)}</span> : null}
      </span>
      {at === undefined ? null : <When at={at} />}
      {/* Its room is always there, so the time stays where it is once there is something to show. */}
      <span className="mate-step-turn">{opens ? <Icon of={IconChevronRight} size={12} /> : null}</span>
    </>
  )
  return (
    <li className="mate-step" data-own={own || undefined}>
      {opens ? (
        <button type="button" className="mate-step-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          {inside}
        </button>
      ) : (
        <div className="mate-step-head">{inside}</div>
      )}
      {open ? (
        <div className="mate-step-inside">
          {!last && words ? <p>{words}</p> : null}
          {did.length ? (
            <ul>
              {did.map((line) => (
                <Tool key={line.place} line={line} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/** What a tool gave back can be a whole log. So much of it is for a person who looks. */
const OUTPUT = 4_000

/** One thing that was done: what it was about, and below it what came out. */
function Tool({ line }: { line: Line }) {
  const text = clean(line)
  const end = text.indexOf("\n")
  const about = end < 0 ? text : text.slice(0, end)
  const out = end < 0 ? "" : text.slice(end + 1).trimEnd()
  return (
    <li>
      <StateMark of={line.denied ? "canceled" : line.ok === false ? "wrong" : "done"} />
      <div>
        <code>{about || line.tool || "Something without a name"}</code>
        {line.denied ? <p>This was not allowed, so it was not done.</p> : null}
        {out ? <pre tabIndex={0}>{out.length > OUTPUT ? `${out.slice(0, OUTPUT)}\n…` : out}</pre> : null}
      </div>
    </li>
  )
}

function Said({ note, who, read, ended }: { note: Note; who: string; read: boolean; ended: boolean }) {
  return (
    <li className="mate-step mate-note">
      <div className="mate-step-head">
        <StateMark of={read ? "read" : note.after === null ? "idle" : "todo"} quiet={!read} />
        <span className="mate-step-words">
          <span className="mate-step-title">
            {note.who}: {quoted(note.text)}
          </span>
          {note.after !== null && !read ? <span className="mate-step-last">{ended ? "It came after the last step." : `${who} reads it before the next step.`}</span> : null}
        </span>
        <When at={note.at} />
        <span className="mate-step-turn" />
      </div>
    </li>
  )
}
