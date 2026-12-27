// Everybody you can talk with, on a page of their own: a phone has no column that holds them.

import { IconHash } from "@tabler/icons-react"
import { Fragment } from "react"
import type { Id } from "@protocol"
import { thingMark } from "../actions"
import { useList } from "../calls"
import type { Agent } from "../goal/words"
import { useApp, useFactory } from "../here"
import { useOpen } from "../place"
import { goPage } from "../rooms"
import { useWork } from "../team/work"
import { Button } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"

export function Whom() {
  const factory = useFactory()
  const projects = useApp((state) => state.workstreams)
  const open = useOpen()
  return (
    <Page>
      <PageHead title="Messages" />
      <RowList label="Messages">
        {projects.map(({ id, name }) => (
          <Row key={id} lead={<Icon of={IconHash} />} title="everyone" says={`What is said in ${name}`} onOpen={() => open("everyone", { ws: id })} />
        ))}
      </RowList>
      <Section
        title="Colleagues"
        act={
          <Button kind="link" onPress={() => goPage(factory, "colleagues")}>
            All of the team
          </Button>
        }
      >
        <RowList label="Colleagues">
          {projects.map(({ id, name }) => (
            <Fragment key={id}>
              <Row lead={<AgentFace id="foreman-1" name="Quin" size="m" quiet />} title="Quin" says={`Leads the work in ${name}, and answers you`} onOpen={() => open("foreman", { ws: id })} />
              <AtWork project={id} name={name} />
            </Fragment>
          ))}
        </RowList>
      </Section>
    </Page>
  )
}

/** Only who is at something. Everybody else stands on the page of the team. */
function AtWork({ project, name }: { project: Id; name: string }) {
  const [team] = useList("agents.list", { project, limit: 200 })
  if (team.is === "failed") return <Row lead={<StateMark of="stuck" />} title={`Who works in ${name} could not be read`} says="Everything else on this page works." />
  return (team.data?.items ?? []).filter(({ state }) => state !== "idle").map((agent) => <Colleague key={agent.id} project={project} agent={agent} />)
}

function Colleague({ project, agent }: { project: Id; agent: Agent }) {
  const open = useOpen()
  const { now } = useWork(project, agent)
  return <Row lead={<AgentFace id={agent.id} name={agent.name} size="m" state={agent.state} quiet />} title={agent.name} says={now} thing={thingMark(project, `colleague:${agent.id}`)} onOpen={() => open(`colleague:${agent.id}`, { ws: project })} />
}
