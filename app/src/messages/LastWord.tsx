import type { Id } from "@protocol"
import { useReadSoon } from "../change/soon"
import { useOpen } from "../place"
import { Button } from "../ui/Button"
import { Below } from "./Below"
import { Clock } from "./Clock"
import type { Facts } from "./facts"
import type { Message } from "./outbox"
import { Under } from "./Under"
import { useKnown, Words } from "./Words"
import "../styles/messages.css"

/** What you asked a colleague last about a piece of work and what the answer was, above the field that stands beside the work. */
export function LastWord({ facts, agent, room, thread }: { facts: Facts; agent: Id; room: Id; thread: Id }) {
  const { project, me } = facts
  const open = useOpen()
  const go = useKnown(project)
  const got = useReadSoon("messages.list", { project, thread, limit: 30 }, project)
  const said = [...((got?.data?.items ?? []) as readonly Message[])].filter(({ exchange, kind }) => !exchange && kind === "word").sort((a, b) => a.at - b.at)
  const asked = said.findLast(({ from, to, removed }) => from.id === me?.id && to.includes(agent) && !removed)
  if (!asked) return null
  const answer = said.findLast(({ from, at }) => from.id === agent && at > asked.at)
  const talk = (
    <Button kind="link" onPress={() => open(`thread:${room}/${thread}`, { ws: project, beside: true })}>
      Open the talk
    </Button>
  )
  return (
    <div className="last-word">
      {answer ? (
        <>
          <Below act={talk}>
            <b>{answer.from.name}</b> <Clock at={answer.at} />
          </Below>
          <div className="last-word-says">
            <Words text={answer.body} links={answer.links} names={facts.names} stateOf={facts.stateOf} onKnown={go} />
          </div>
          <Under message={answer} project={project} mine={false} />
        </>
      ) : (
        <>
          <Under message={asked} project={project} mine />
          {talk}
        </>
      )}
    </div>
  )
}
