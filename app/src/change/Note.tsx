import { IconPencil, IconTrash } from "@tabler/icons-react"
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { secretsIn } from "../../../engine/src/secrets"
import { useMe } from "./me"
import { Outcome } from "../goal/Reading"
import { useDoing } from "../goal/use"
import { Face } from "../goal/Who"
import { saver } from "../prefs"
import { useTabDraft } from "../remember"
import { Button, IconButton } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { Writing } from "../ui/Writing"
import { SAY } from "../words"
import { heardBy, useDesk, type Entry, type Remark } from "./desk"
import { aboutOf, type Draft } from "./notes"

/** Everything that stands under one line, at the head of a file, or about all of a change. */
export function NotesAt({ of, about }: { of: readonly Entry[]; /** Says of each which line it is about, where the line itself is not beside it. */ about?: boolean }) {
  return of.map((entry) =>
    entry.is === "remark" ? (
      <RemarkBox key={entry.remark.id} remark={entry.remark} answers={entry.answers} about={about} />
    ) : entry.is === "sent" ? (
      <SentNote key={entry.note.id} note={entry.note} at={entry.at} about={about} />
    ) : entry.note.open ? (
      <NoteField key={entry.note.id} note={entry.note} />
    ) : (
      <DraftNote key={entry.note.id} note={entry.note} about={about} />
    ),
  )
}

/** The field for one note. What is written stays, also when the app closes, and nothing is sent from here. */
function NoteField({ note }: { note: Draft }) {
  const { notes } = useDesk()
  const area = useRef<HTMLTextAreaElement | null>(null)
  /** How it was before this field opened: "Never mind" gives it back. */
  const was = useRef(note.text)
  const [text, setText] = useState(note.text)
  const [held, setHeld] = useState(false)
  // Kept a moment after the last letter. Kept with every letter, all of the lines would be drawn again with each of them.
  const latest = useRef({ text, notes })
  latest.current = { text, notes }
  const [keeper] = useState(() => saver(() => latest.current.notes.type(note.id, latest.current.text), 200))
  useEffect(() => keeper.now, [keeper])

  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({ block: "nearest" })
    element.setSelectionRange(element.value.length, element.value.length)
  }, [])
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${element.scrollHeight}px`
  }, [text])

  /** Back to the lines, so that the keys go on there. */
  const back = () => {
    const lines = area.current?.closest<HTMLElement>("[data-lines]")
    lines?.focus({ preventScroll: true })
  }
  const keep = () => {
    if (!text.trim()) return cancel()
    if (secretsIn(text).length) return setHeld(true)
    back()
    keeper.drop()
    notes.type(note.id, text)
    notes.keep(note.id)
  }
  const cancel = () => {
    back()
    keeper.drop()
    if (!was.current) return notes.drop(note.id)
    notes.type(note.id, was.current)
    notes.keep(note.id)
  }
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter" && !event.shiftKey) (event.preventDefault(), keep())
    if (event.key === "Escape") (event.preventDefault(), event.stopPropagation(), cancel())
  }
  const label = note.file === null ? "What about this change?" : note.to === null ? "What about this file?" : note.from === note.to ? "What about this line?" : "What about these lines?"
  return (
    <div className="review-note review-note-new">
      {note.from !== note.to || note.old ? <p className="review-note-about">{aboutOf(note)}</p> : null}
      {held ? (
        <p className="review-note-held" role="alert">
          <StateMark of="stuck" quiet /> {SAY.looksLikeKey}
        </p>
      ) : null}
      <textarea ref={area} className="field review-note-field" rows={2} aria-label={label} placeholder={label} value={text} onChange={(event) => (setHeld(false), setText(event.target.value), keeper.soon())} onKeyDown={keys} />
      <div className="buttons">
        <Button onPress={keep}>Keep the note</Button>
        <Button kind="bare" onPress={cancel}>
          {SAY.neverMind}
        </Button>
      </div>
    </div>
  )
}

function DraftNote({ note, about }: { note: Draft; about?: boolean | undefined }) {
  const { notes } = useDesk()
  const me = useMe()
  return (
    <div className="review-note" data-draft="">
      {me ? <Face who={me} /> : null}
      <div className="review-note-words">
        {about || note.from !== note.to || note.old ? <p className="review-note-about">{aboutOf(note)}</p> : null}
        <p className="review-note-text">{note.text}</p>
        <p className="review-note-how">Not sent yet</p>
      </div>
      <span className="review-note-acts">
        <IconButton icon={IconPencil} label="Change the note" onPress={() => notes.edit(note.id)} />
        <IconButton icon={IconTrash} label="Take the note away" onPress={() => notes.drop(note.id)} />
      </span>
    </div>
  )
}

/** A note that was sent back with the others. The service does not give it back by itself, so this device shows it. */
function SentNote({ note, at, about }: { note: Draft; at: number; about?: boolean | undefined }) {
  const { maker } = useDesk()
  const me = useMe()
  return (
    <div className="review-note">
      {me ? <Face who={me} /> : null}
      <div className="review-note-words">
        {about || note.from !== note.to || note.old ? <p className="review-note-about">{aboutOf(note)}</p> : null}
        <p className="review-note-text">{note.text}</p>
        <p className="review-note-how">
          {maker ? `Sent to ${maker}` : "Sent"}, <When at={at} withTime />
        </p>
      </div>
    </div>
  )
}

function RemarkBox({ remark, answers, about }: { remark: Remark; answers: readonly Remark[]; about?: boolean | undefined }) {
  const { project, change, team } = useDesk()
  const settle = useDoing("comments.settle", project)
  const answer = useDoing("comments.add", project)
  const [asked, setAsked] = useState(false)
  const [text, setText] = useTabDraft(`${project}/review/${change.id}/answer/${remark.id}`)
  const [shown, setShown] = useState(false)
  const open = asked || text !== ""
  const last = answers.at(-1) ?? remark
  const send = async () => {
    const end = await answer.send({ project, change: change.id, replyTo: last.id, text: text.trim() }, { says: "your answer" })
    if (end.is === "done") (setText(""), setAsked(false))
  }
  // What is dealt with takes one line, so that what is still open is seen first.
  if (remark.settled && !shown && !open)
    return (
      <div className="review-note" data-settled="">
        <Face who={remark.by} />
        <button type="button" className="review-note-folded" aria-expanded={false} onClick={() => setShown(true)}>
          <span>{remark.body}</span> Dealt with
        </button>
      </div>
    )
  const heard = heardBy(remark.told, team)
  const more = remark.settled ? "Dealt with" : heard ? `${heard} heard of it at once` : null
  return (
    <div className="review-note" data-settled={remark.settled || undefined}>
      <Face who={remark.by} />
      <div className="review-note-words">
        {about && remark.line !== null ? <p className="review-note-about">Line {remark.line}</p> : null}
        <p className="review-note-text">{remark.body}</p>
        <p className="review-note-how">
          {remark.by.name}, <When at={remark.at} withTime />
          {more ? `. ${more}` : null}
        </p>
        {answers.map((one) => (
          <div key={one.id} className="review-answer">
            <Face who={one.by} />
            <div className="review-note-words">
              <p className="review-note-text">{one.body}</p>
              <p className="review-note-how">
                {one.by.name}, <When at={one.at} withTime />
              </p>
            </div>
          </div>
        ))}
        {open ? (
          <Writing asks={`Answer ${last.by.name}`} reader="Everybody who opens this change reads it" value={text} onChange={setText} onSend={() => void send()} off={answer.off} sending={answer.busy} autoFocus={asked} act={text ? undefined : <Button kind="bare" onPress={() => setAsked(false)}>{SAY.neverMind}</Button>} />
        ) : (
          <div className="buttons review-note-buttons">
            {answer.drawn ? (
              <Button kind="bare" off={answer.off} onPress={() => setAsked(true)}>
                Answer
              </Button>
            ) : null}
            {settle.drawn && !remark.settled ? (
              <Button kind="bare" off={settle.off} busy={settle.busy} onPress={() => void settle.send({ project, change: change.id, comment: remark.id }, { says: "that it is dealt with" })}>
                It is dealt with
              </Button>
            ) : null}
          </div>
        )}
        <Outcome of={answer.now} says="your answer" />
        <Outcome of={settle.now} says="that it is dealt with" />
      </div>
    </div>
  )
}
