// Who works at this moment, and at what. The faces are the same as everywhere, so you know them again.

import { thingMark } from "../actions"
import { FactoryContext } from "../here"
import { useOpen } from "../place"
import { AgentFace } from "../ui/Faces"
import { Section } from "../ui/Page"
import { keyOf, type Agent, type Place, type Work } from "./order"

const MOST = 6

function Worker({ place, agent, at }: { place: Place; agent: Agent; at: Work }) {
  const open = useOpen()
  const task = at.tasks.find(({ id }) => id === agent.task)
  return (
    <li>
      <button type="button" className="home-worker" {...thingMark(place.project.id, `colleague:${agent.id}`, place.factory)} onClick={() => open(`colleague:${agent.id}`, { ws: place.project.id })}>
        <AgentFace id={agent.id} name={agent.name} state="working" quiet />
        <span>
          <b>{agent.name}</b>
          <span>{task?.title ?? at.goal.title}</span>
        </span>
      </button>
    </li>
  )
}

export function WhoWorks({ works }: { works: readonly Work[] }) {
  const all = works.flatMap((work) => work.agents.filter(({ state, task }) => state === "working" && work.tasks.some(({ id }) => id === task)).map((agent) => ({ work, agent })))
  if (!all.length) return null
  return (
    <Section title="Who works now" says={all.length > MOST ? `${all.length} at once` : undefined}>
      <ul className="home-workers">
        {all.slice(0, MOST).map(({ work, agent }) => (
          <FactoryContext.Provider key={keyOf(work, agent.id)} value={work.factory}>
            <Worker place={work} agent={agent} at={work} />
          </FactoryContext.Provider>
        ))}
      </ul>
    </Section>
  )
}
