import type { Id } from "@protocol"
import { useFactory } from "../here"
import type { Going } from "../calls/index"
import { plural } from "../format"
import type { Change } from "../goal/made"
import { Outcome } from "../goal/Reading"
import { toTalk } from "../goal/toTalk"
import { say, setQuestion } from "../ui"
import { Button } from "../ui/Button"
import { WHOLE, type Notes } from "./notes"
import type { Sending } from "./sending"
import { useDoingSoon } from "./soon"

type Props = {
  project: Id
  change: Change
  goal: { id: Id; title: string } | null
  /** The lines are in front of the reader, and there are some. */
  lines: boolean
  maker: string
  notes: Notes
  sending: Sending
  /** Whether this person may write here at all. */
  may: boolean
  /** The change is another one than what is on the screen. */
  newer: boolean
  onNewer: () => void
  /** Two tries are shown beside each other, and not the change itself. */
  tries: boolean
  /** Notes were sent for exactly what is on the screen now, so somebody has them. */
  has: boolean
}

/** What can be done with the whole change. It stays at the bottom, so notes that are not sent are never forgotten. */
export function Foot({ project, change, goal, lines, maker, notes, sending, may, newer, onNewer, tries, has }: Props) {
  const factory = useFactory()
  const undo = useDoingSoon("changes.undo", project)
  const count = sending.waiting.length
  const merged = change.state === "merged"
  const back = () =>
    setQuestion({
      title: `Undo “${change.title}”?`,
      text: "It is taken out again, with a new change that others read too. What came after it stays, if it can. You see the result as a goal.",
      yes: "Undo it",
      no: "Keep it",
      run: () => void undo.send({ project, change: change.id, note: "" }, { says: "the undoing" }).then((end) => end.is === "done" && say("It is being taken out. You see it as a goal.")),
    })
  const differently = () => {
    if (!goal) return
    const words = sending.waiting.map((note) => note.text.trim()).join("\n")
    toTalk(factory, project, goal.id, `About “${change.title}”: ${words}`.trim())
  }
  const says = !may
    ? "You can read all of it. People who may change things here can write notes."
    : count
      ? `${plural(count, "note", "notes")}, not sent yet`
      : merged
        ? "It is in the project already."
        : has
          ? `${maker || "Its maker"} has your notes`
          : tries
            ? "Notes belong to the change itself, not to two of its tries"
            : lines
              ? "Press the number of a line to write a note there"
              : "You can write about all of it, or about single lines"
  return (
    <footer className="review-foot">
      {newer ? (
        <div className="review-foot-line" role="status">
          <span>The lines changed while you read. Your notes stay.</span>
          <Button onPress={onNewer}>Show the new lines</Button>
        </div>
      ) : null}
      <Outcome of={sending.now as Going<unknown>} says="your notes" />
      <Outcome of={undo.now} says="the undoing" />
      <div className="review-foot-line">
        <span className="review-foot-says">
          <span>{says}</span>
          {count && may ? <small>{sending.means}</small> : null}
        </span>
        <span className="review-foot-acts">
          {merged && undo.drawn ? (
            <Button kind="bare" off={undo.off} busy={undo.busy} onPress={back}>
              Undo this change
            </Button>
          ) : null}
          {merged && goal && may ? <Button onPress={differently}>Say what should be different</Button> : null}
          {may && !count && !merged && !tries ? <Button onPress={() => notes.write(WHOLE)} off={sending.off}>{maker ? `Write to ${maker}` : "Write a note"}</Button> : null}
          {count && may && !tries && !notes.all.some((note) => note.file === null) ? (
            <Button kind="bare" onPress={() => notes.write(WHOLE)}>
              Write about all of it
            </Button>
          ) : null}
          {count && may ? (
            <Button kind="main" off={sending.off} busy={sending.busy} onPress={sending.send} action="review.send">
              {sending.name}
            </Button>
          ) : null}
        </span>
      </div>
    </footer>
  )
}
