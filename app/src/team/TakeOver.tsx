import { useState } from "react"
import type { Id } from "@protocol"
import { openPage } from "../ask/confirm"
import { useDoingSoon } from "../change/soon"
import { Say } from "../goal/acts"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { doorOf, useTaken } from "./taken"

type Props = { project: Id; attempt: number; who: string }

/** The button that asks for the computer of a colleague. Only an owner has it, and only where the factory can do it. */
export function TakeOver({ project, attempt, who }: Props) {
  const take = useDoingSoon("agents.take_over", project)
  const { taken, over, set } = useTaken(project, attempt)
  const [asked, setAsked] = useState(false)
  if (!take.drawn || (taken && !over)) return null
  return (
    <>
      <Button onPress={() => setAsked(true)} off={take.off}>
        Take over
      </Button>
      <Say
        open={asked}
        title={`Take over the computer of ${who}?`}
        asks="What do you want to do there? You can leave it empty."
        reader={`${who} reads it, and waits.`}
        yes="Take over"
        doing={take as never}
        send={async (note) => {
          const sent = await take.send({ project, attempt, ...note }, { says: "your wish to take over" })
          if (sent.is === "done") set(sent.data)
          return sent
        }}
        done={() => say(`You have the computer of ${who}.`)}
        onClose={() => setAsked(false)}
      >
        <p>{who} stops after this step and waits. You work in the closed computer meanwhile. It has no keys, and it reaches nothing that is not on the list.</p>
        <p>What you change there is marked as yours, and it is checked like any other work.</p>
      </Say>
    </>
  )
}

/** Above the computer, while the person has it: until when, the way in, and the way back. */
export function YouHaveIt({ project, attempt, who, running }: Props & { running: boolean }) {
  const give = useDoingSoon("agents.give_back", project)
  const { taken, over, set } = useTaken(project, attempt)
  const [asked, setAsked] = useState(false)
  if (!taken) return null
  if (over || !running)
    return (
      <div className="mate-taken" role="status">
        <StateMark of="done" quiet />
        <p>{running ? <>The time was up at <When at={taken.ends} />. {who} has the computer again.</> : `This work has ended, and the computer is gone with it.`}</p>
        <Button onPress={() => set(null)}>Close this</Button>
      </div>
    )
  const door = doorOf(taken)
  return (
    <div className="mate-taken" role="status">
      <StateMark of="waiting" quiet />
      <p>
        <b>You have the computer.</b> {who} waits until you give it back, or until <When at={taken.ends} />. {door ? null : "The factory gave no address that can be opened here."}
      </p>
      <span className="mate-taken-act">
        {door ? <Button onPress={() => openPage(door)}>Work in it</Button> : null}
        <Button kind="main" onPress={() => setAsked(true)} off={give.off}>
          Give it back
        </Button>
      </span>
      <Say
        open={asked}
        title={`Give the computer back to ${who}?`}
        asks="What did you do there? You can leave it empty."
        reader={`${who} reads it before going on.`}
        yes="Give it back"
        doing={give as never}
        send={async (note) => {
          const sent = await give.send({ project, attempt, ...note }, { says: "that you give it back" })
          if (sent.is === "done") set(null)
          return sent
        }}
        done={() => say(`${who} has the computer again.`)}
        onClose={() => setAsked(false)}
      >
        <p>{who} goes on from where you stopped.</p>
      </Say>
    </div>
  )
}
