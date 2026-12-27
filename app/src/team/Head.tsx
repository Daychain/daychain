import type { ReactNode } from "react"
import type { Id } from "@protocol"
import { GoalLink } from "../goal/GoalLink"
import { workOf, type Agent } from "../goal/words"
import { AgentFace } from "../ui/Faces"
import { When } from "../ui/When"
import { ColleagueMenu } from "./ColleagueMenu"
import { asSaid, type Work } from "./work"

type Props = { project: Id; agent: Agent; work: Work; act?: ReactNode; /** Which page this is: the menu leads to the other one. */ on: "work" | "about" }

/** Who it is, what kind of work that is, what happens now, and for which goal. */
export function Head({ project, agent, work, act, on }: Props) {
  const job = workOf(agent.role)
  return (
    <>
      <header className="colleague-head">
        <AgentFace id={agent.id} name={agent.name} size="x" state={agent.state} quiet />
        <div>
          <h1>{agent.name}</h1>
          {job ? <p>{asSaid(job)}</p> : null}
        </div>
        <span className="page-act">
          {act}
          <ColleagueMenu project={project} agent={agent} here={on} />
        </span>
      </header>
      {work.now ? <p className="colleague-now">{work.now}.</p> : null}
      {agent.state === "working" ? (
        <p className="colleague-since">
          Since <When at={agent.since} withTime />
          {work.goal ? <>, </> : null}
          {work.goal ? <GoalLink project={project} goal={work.goal} /> : null}
        </p>
      ) : null}
    </>
  )
}
