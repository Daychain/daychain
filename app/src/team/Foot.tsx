import type { Id } from "@protocol"
import { useCanSoon } from "../change/soon"
import { Outcome } from "../goal/Reading"
import { useDoing } from "../goal/use"
import { useFactory } from "../here"
import { FactsContext, useFacts } from "../messages/facts"
import { LastWord } from "../messages/LastWord"
import { Say } from "../messages/Say"
import { useTabDraft } from "../remember"
import { Writing } from "../ui/Writing"
import { noted } from "./notes"
import { TakeOver } from "./TakeOver"
import { useHasRooms } from "../messages/list"

type Props = {
  project: Id
  agent: { id: Id; name: string }
  attempt: number
  /** The last line of the story, so that a note gets its place in it. */
  after: number | null
}

/** At the bottom: something to say to a colleague while it works, and the way to take over. */
export function Foot(props: Props) {
  const rooms = useHasRooms(props.project)
  const post = useCanSoon("messages.post", props.project)
  const there = (can: typeof post) => can === "yes" || can === "away"
  return there(rooms) && there(post) ? <Talk {...props} /> : <Before {...props} />
}

/** What is said here is said in the thread of the piece of work that the colleague is at. */
function Talk({ project, agent, attempt, after }: Props) {
  const { id: factory } = useFactory()
  const facts = useFacts(project)
  const id = facts.agents.find((one) => one.id === agent.id)?.task ?? null
  const goal = facts.tasks.find((task) => task.id === id)?.goal ?? null
  const spot = { place: `${project}/goal-tell/${agent.id}`, channel: id && goal ? goal : agent.id, thread: id && goal ? id : null }
  return (
    <FactsContext value={facts}>
      <div className="mate-foot">
        {spot.thread ? <LastWord facts={facts} agent={agent.id} room={spot.channel} thread={spot.thread} /> : null}
        <Say
          facts={facts}
          spot={spot}
          crowd={facts.people.length > 0}
          host={agent.id}
          onSent={(sent) => void sent.then((message) => message?.to.includes(agent.id) && noted(factory, project, attempt, message.body, after))}
          act={<TakeOver project={project} attempt={attempt} who={agent.name} />}
        />
      </div>
    </FactsContext>
  )
}

/** The field of a factory that has no rooms yet. This goes when every factory has them. */
function Before({ project, agent, attempt, after }: Props) {
  const { id: factory } = useFactory()
  const [text, setText] = useTabDraft(`${project}/goal-tell/${agent.id}`)
  const tell = useDoing("agents.message", project)
  const over = <TakeOver project={project} attempt={attempt} who={agent.name} />
  if (!tell.drawn) return <div className="mate-foot mate-foot-act">{over}</div>
  const send = async () => {
    const said = text.trim()
    const sent = await tell.send({ project, attempt, text: said }, { says: "your message" })
    if (sent.is !== "done") return
    setText("")
    noted(factory, project, attempt, said, after)
  }
  return (
    <div className="mate-foot">
      <Outcome of={tell.now} says="your message" />
      <Writing asks={`Say something to ${agent.name}`} reader="Read before the next step" value={text} onChange={setText} onSend={() => void send()} off={tell.off} sending={tell.busy} act={over} />
    </div>
  )
}
