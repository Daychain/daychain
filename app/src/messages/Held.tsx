import { useState } from "react"
import type { Id } from "@protocol"
import { useList } from "../calls"
import { useDoingSoon } from "../change/soon"
import { useDoing } from "../goal/use"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { Writing } from "../ui/Writing"
import { Below } from "./Below"
import type { Message } from "./outbox"
import { useSay } from "./pressed"

type HeldWork = NonNullable<Message["held"]>

/**
 * Somebody said "stop", and a colleague waits. It goes on as it was, goes on differently, or the piece of work is dropped.
 * Only the last of the three ends something.
 */
export function Held({ held, project }: { held: HeldWork; project: Id }) {
  const [asked, setAsked] = useState<"differently" | "drop" | null>(null)
  const [text, setText] = useState("")
  const goOn = useDoingSoon("agents.go_on", project)
  const cancel = useDoing("tasks.cancel", project)
  const say = useSay()
  const [agents] = useList("agents.list", { project, limit: 200 })
  const [tasks] = useList("tasks.list", { project, limit: 200 })
  const agent = agents.data?.items.find(({ id }) => id === held.agent)
  const name = agent?.name ?? "Your colleague"
  // Once it was put down nobody has the task, and the record of the try says which one it was.
  const task = tasks.data?.items.find(({ id }) => id === agent?.task)
  const over = () => (setAsked(null), setText(""))
  const go = async (words?: string) => {
    const sent = await goOn.send({ project, attempt: held.attempt, ...(words ? { text: words } : {}) }, { says: words ? "your words" : `that ${name} goes on` })
    if (say(sent, "")) over()
  }
  const drop = async () => {
    if (task && say(await cancel.send({ project, task: task.id, ...(text.trim() ? { note: text.trim() } : {}) }, { says: "your answer" }), `“${task.title}” is dropped.`)) over()
  }
  return (
    <div className="held">
      <Below
        act={
          goOn.drawn ? (
            <>
              <Button kind="link" busy={goOn.busy} off={goOn.off} tip={`${name} goes on where the work stopped`} onPress={() => void go()}>
                Go on
              </Button>
              <Button kind="link" off={goOn.off} pressed={asked === "differently"} tip={`You say what should be different, and ${name} goes on with that`} onPress={() => setAsked(asked === "differently" ? null : "differently")}>
                Do it differently
              </Button>
              {cancel.drawn && task ? (
                <Button kind="link" off={cancel.off} tip="Nobody makes this piece any more. You are asked first" onPress={() => setAsked("drop")}>
                  Drop this piece
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {held.says}
      </Below>
      {asked === "differently" ? (
        <Writing asks={`What should ${name} do differently?`} reader={`${name} reads it and goes on.`} value={text} onChange={setText} onSend={() => void go(text.trim())} sending={goOn.busy} off={goOn.off} send={`Let ${name} go on with this`} autoFocus />
      ) : null}
      {task ? (
        <Window
          open={asked === "drop"}
          onClose={over}
          title={`Drop “${task.title}”?`}
          foot={
            <Buttons>
              <Button busy={cancel.busy} off={cancel.off} onPress={() => void drop()}>
                Drop this piece
              </Button>
              <Button kind="bare" onPress={over}>
                Leave it
              </Button>
            </Buttons>
          }
        >
          <p>{name} stops for good, and nobody makes this piece. What was made for it so far is not used. The rest of the goal goes on.</p>
        </Window>
      ) : null}
    </div>
  )
}
