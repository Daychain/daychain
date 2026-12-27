import type { Id } from "@protocol"
import type { Agent } from "../goal/words"
import { AgentFace } from "../ui/Faces"
import { Computer } from "./Computer"
import type { Story } from "./live"
import { quoted } from "./plain"
import { lastSaid } from "./steps"
import type { Ways } from "./ways"
import type { Work } from "./work"

type Props = {
  project: Id
  agent: Agent
  attempt: number
  task: Id | null
  work: Work
  story: Story
  ways: Ways
  running: boolean
  /** Shows the whole page of the colleague in this place. */
  onWhole: () => void
}

/** A colleague beside others: one sentence, the last words, and the computer. A press on the sentence shows the rest. */
export function Follow({ project, agent, attempt, task, work, story, ways, running, onWhole }: Props) {
  const said = lastSaid(story.lines)
  return (
    <>
      <button type="button" className="mate-brief" onClick={onWhole} title={`Show all of what ${agent.name} does`}>
        <AgentFace id={agent.id} name={agent.name} size="m" state={agent.state} quiet />
        <span>
          <b>{work.now || agent.name}</b>
          {said ? <span>{quoted(said)}</span> : null}
        </span>
      </button>
      <Computer project={project} agent={agent} attempt={attempt} task={task} ways={ways} running={running} story={story.is} />
    </>
  )
}
