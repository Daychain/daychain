import { useMemo } from "react"
import { useList, useRead } from "../calls"
import { Message } from "../goal/Message"
import { Reading } from "../goal/Reading"
import { wordsOn } from "../goal/said"
import { useTeam } from "../goal/use"
import { useOpen } from "../place"
import type { ScreenProps } from "../tabs"
import { Empty } from "../ui/Empty"
import { Room } from "./Room"
import { Loading } from "../ui/Loading"
import { TalkPane } from "./TalkPane"
import { useHasRooms } from "./list"

const PART = 200

/** The room of the whole project, and in a factory without rooms what was said there before. */
export function Everyone(props: ScreenProps) {
  const can = useHasRooms(props.project)
  if (can === "unknown") return <Loading shape="talk" what="The messages" />
  return can === "yes" || can === "away" ? <Room {...props} arg="everyone" /> : <Before {...props} />
}

/** What colleagues and people say to each other about the work of a project. It is read here; each message leads to its piece of work. */
function Before({ project }: ScreenProps) {
  const open = useOpen()
  const it = useRead("projects.get", { project })
  const [messages, more] = useList("messages.list", { project, limit: PART })
  const [tasks] = useList("tasks.list", { project, limit: PART })
  const [changes] = useList("changes.list", { project, limit: PART })
  const agents = useTeam(project)
  const said = useMemo(
    () => wordsOn(messages.data?.items ?? [], tasks.data?.items ?? [], changes.data?.items ?? [], (id) => agents.find((agent) => agent.id === id)?.name ?? id).sort((a, b) => a.at - b.at),
    [messages.data, tasks.data, changes.data, agents],
  )
  const name = it.data?.name
  return (
    <TalkPane
      place={`${project}/everyone`}
      said={said}
      row={(each) => (each.is === "said" ? <Message said={each} project={project} agents={agents} onTask={(id) => open(`goal-task:${id}`, { ws: project, beside: true })} /> : null)}
      older={messages.data?.more ? more : undefined}
      above={
        <>
          <p className="talk-about">What colleagues say to each other{name ? ` about the work on ${name}` : ""}</p>
          <Reading got={messages} shape="talk" what="The messages" works="The goals and everything in them." inside>
            {() => (tasks.data && !said.length ? <Empty title="Nobody has said anything yet">When colleagues work, they say here what they made, and what they found in the work of others.</Empty> : null)}
          </Reading>
        </>
      }
    />
  )
}
