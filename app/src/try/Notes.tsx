import { IconX } from "@tabler/icons-react"
import type { Id } from "@protocol"
import { useRead } from "../calls"
import { useReadSoon } from "../change/soon"
import type { Agent, Task } from "../goal/words"
import { Button, IconButton } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { Crop } from "./Crop"
import { ofImprovement, ofTask, type Note, type Stand } from "./kept"

type Props = {
  project: Id
  notes: readonly Note[]
  tasks: readonly Task[]
  agents: readonly Agent[]
  /** The one whose place shows now. */
  near: number | null
  onShow: (note: Note) => void
  onForget: (n: number) => void
  /** Goes to the talk, where the answer to a note is that went there. */
  onTalk: () => void
}

/** What you pointed at and sent, the newest first, with what became of it. */
export function Notes({ notes, ...rest }: Props) {
  if (!notes.length) return null
  return (
    <section className="try-part">
      <h3>{notes.length === 1 ? "Your note" : "Your notes"}</h3>
      <ul className="try-notes">
        {[...notes].reverse().map((note) => (
          <One key={note.n} note={note} {...rest} />
        ))}
      </ul>
    </section>
  )
}

function One({ project, note, tasks, agents, near, onShow, onForget, onTalk }: Omit<Props, "notes"> & { note: Note }) {
  const task = tasks.find(({ id }) => id === note.id)
  const known = note.to === "task" && !task
  // Who puts it right can be in no goal at all, so a task that the goal does not know is asked for by itself.
  const alone = useRead("tasks.get", known ? { project, task: note.id } : null)
  const improvement = useReadSoon("improvements.get", note.to === "improvement" ? { project, improvement: note.id } : null, project)
  const stand: Stand = note.to === "talk" ? { state: "todo", says: "Sent to the talk" } : note.to === "task" ? ofTask(task ?? alone.data?.task, agents) : improvement?.data ? ofImprovement(improvement.data.improvement.state) : { state: "todo", says: "Noted" }
  return (
    <li data-near={note.n === near || undefined}>
      <span className="try-number" aria-hidden="true">
        {note.n}
      </span>
      <div className="try-note">
        <button type="button" className="try-said" aria-label={`Note ${note.n}: ${note.text}. Show the place`} aria-pressed={note.n === near} onClick={() => onShow(note)}>
          {note.text}
          {note.place.on === "picture" ? <Crop project={project} place={note.place} /> : null}
        </button>
        <p className="try-stand">
          <StateMark of={stand.state} quiet />
          {stand.says}
        </p>
        {note.to === "talk" ? (
          <Button kind="link" onPress={onTalk}>
            Go to the talk
          </Button>
        ) : null}
      </div>
      <IconButton icon={IconX} label={`Take note ${note.n} off this list. What was sent stays`} onPress={() => onForget(note.n)} />
    </li>
  )
}
