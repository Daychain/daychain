import { useMemo, useState } from "react"
import type { Id } from "@protocol"
import type { Output as Out } from "../../../api/operations"
import { useCan, useList, useRead, type Output } from "../calls"
import { useReadSoon } from "../change/soon"
import { Pane } from "../goal/Pane"
import { isGone, NotRead, Reading } from "../goal/Reading"
import { toldOf, type Names } from "../goal/words"
import { useOpen, useTabName } from "../place"
import { stateOfAttempt } from "../states"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { inWords } from "../words"
import { Head } from "./Head"
import { shown } from "./plain"
import { triedAt, useWork, type Try } from "./work"
import "../styles/colleague.css"

type Read = Output<"agents.get">

/** The page of a colleague: who it is, what it is good at, what it learned, and its work. */
export function About({ project, arg: id }: ScreenProps) {
  const read = useRead("agents.get", { project, agent: id })
  useTabName(read.data && `About ${read.data.agent.name}`)
  return (
    <Pane keep={`${project}/about/${id}`}>
      <Reading got={read} shape="page" what="This colleague" works="The goals, and everybody else who works on them.">
        {(data) => <OnlyAbout project={project} read={data} />}
      </Reading>
    </Pane>
  )
}

export function OnlyAbout({ project, read: { agent, attempts } }: { project: Id; read: Read }) {
  const work = useWork(project, agent)
  const open = useOpen()
  return (
    <>
      <Head
        project={project}
        agent={agent}
        work={work}
        on="about"
        act={agent.state !== "idle" && agent.attempt !== null ? <Button onPress={() => open(`colleague:${agent.id}`, { ws: project })}>Look on live</Button> : null}
      />
      <There project={project} agent={agent} />
      <GoodAt project={project} agent={agent} tries={attempts.items} />
      <Learned project={project} agent={agent} />
      <Did project={project} agent={agent} first={attempts.items} names={work.names} />
      <Fold>
        <Facts
          of={[
            ["Model", agent.model],
            ["Program", agent.program],
            ["Name in the record", agent.id],
          ]}
        />
      </Fold>
    </>
  )
}
type AgentIs = Read["agent"]

/** What this kind of colleague is there for, in the words of the factory's own file about it. */
function There({ project, agent }: { project: Id; agent: AgentIs }) {
  const can = useCan("parts.list")
  const [parts] = useList("parts.list", can === "yes" || can === "away" ? { kind: "worker", project, limit: 100 } : null)
  // The factory's own ones have the name of their package in front: "@daychain/coder". One of the project comes first.
  const part = parts.data?.items.find(({ name }) => name === agent.role) ?? parts.data?.items.find(({ name }) => name.endsWith(`/${agent.role}`))
  const about = shown(part?.about ?? "").trim()
  if (!about) return null
  return (
    <Section title={`What ${agent.name} is there for`}>
      <p className="mate-about">{about}</p>
    </Section>
  )
}

/** What the record says about the work: how much of it was accepted, and which skills were looked up for it. */
function GoodAt({ project, agent, tries }: { project: Id; agent: AgentIs; tries: readonly Try[] }) {
  const used = useReadSoon("skills.used", { project, limit: 200 }, project)
  const skills = useMemo(() => {
    const mine = new Set(tries.map(({ id }) => id))
    const count = new Map<string, number>()
    for (const { skill, attempt } of used?.data?.items ?? []) if (attempt !== null && mine.has(attempt)) count.set(skill, (count.get(skill) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1])
  }, [used?.data, tries])
  const { done, refused } = agent
  if (!done && !refused && !skills.length) return null
  const all = done + refused
  return (
    <Section title={`What ${agent.name} is good at`}>
      {all ? (
        <p className="mate-about">
          {refused === 0 ? (done === 1 ? "The one piece of work so far was accepted." : `All ${done} pieces of work so far were accepted.`) : `${done ? inWords(done) : "None"} of ${all} pieces of work ${done === 1 ? "was" : "were"} accepted, and ${inWords(refused).toLowerCase()} ${refused === 1 ? "was" : "were"} sent back.`}
        </p>
      ) : null}
      {skills.length ? (
        <>
          <p className="mate-about">Skills that were used for it lately:</p>
          <ul className="mate-chips" aria-label="Skills">
            {skills.map(([skill, times]) => (
              <li key={skill} className="chip">
                {shown(skill).replace(/[-_]/g, " ")}
                {times > 1 ? <span>{times} times</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Section>
  )
}

const STANDS: Record<Out<"memory.find">["items"][number]["status"], string> = { current: "", draft: "Not in use yet", superseded: "Another note took its place", retired: "Not in use any more", disputed: "Somebody disagrees" }

/** What this colleague wrote down for later, and what everybody is told because it went wrong before. */
function Learned({ project, agent }: { project: Id; agent: AgentIs }) {
  const memory = useReadSoon("memory.find", { project, limit: 200 }, project)
  const lessons = useReadSoon("lessons.list", { project, state: "current", limit: 50 }, project)
  if (!memory && !lessons) return null
  const own = memory?.data?.items.filter(({ by }) => by.kind === "agent" && by.id === agent.id) ?? []
  const all = lessons?.data?.items ?? []
  const loading = memory?.is === "loading" || lessons?.is === "loading"
  const why = memory?.is === "failed" ? memory.why : lessons?.is === "failed" ? lessons.why : null
  return (
    <Section title={`What ${agent.name} learned`}>
      {/* The list itself is always there. Where it is "gone", only the asking went wrong. */}
      {why ? isGone(why) ? <p className="mate-about">This could not be read just now. Everything else about {agent.name} is here.</p> : <NotRead why={why} what="What was learned" works="The work, and everything else about this colleague." inside /> : null}
      {own.length ? (
        <RowList label={`What ${agent.name} wrote down`}>
          {own.map((each) => (
            <Row key={each.id} title={shown(each.title)} says={[STANDS[each.status], shown(each.body)].filter(Boolean).join(". ")} end={<When at={each.at} />} />
          ))}
        </RowList>
      ) : null}
      {all.length ? (
        <>
          <p className="mate-about">Everybody is told this, because it went wrong before:</p>
          <RowList label="What everybody is told">
            {all.map((each) => (
              <Row key={each.id} title={shown(each.title)} says={[shown(each.body), each.measured].filter(Boolean).join(" ")} />
            ))}
          </RowList>
        </>
      ) : null}
      {!own.length && !all.length && !loading && !why && !memory?.data?.next ? <p className="mate-about">Nothing yet. What {agent.name} writes down for later will stand here.</p> : null}
    </Section>
  )
}

/** What it did, the latest first, each with its own words about it. */
function Did({ project, agent, first, names }: { project: Id; agent: AgentIs; first: readonly Try[]; names: Names }) {
  const open = useOpen()
  const [all, setAll] = useState(false)
  const [list, readMore] = useList("attempts.list", all ? { project, agent: agent.id, limit: 50 } : null)
  const of = (all ? list.data?.items : null) ?? first
  const more = all ? list.data?.more : first.length >= 20
  if (!of.length) return null
  return (
    <Section title={`What ${agent.name} did`}>
      <RowList label={`What ${agent.name} did`}>
        {of.map((each) => (
          <Row
            key={each.id}
            lead={<StateMark of={each.outcome === "stopped" ? "canceled" : (stateOfAttempt[each.outcome] ?? "todo")} />}
            title={triedAt(each, names)}
            says={shown(toldOf(each)) || undefined}
            end={<When at={each.ended ?? each.started} />}
            onOpen={() => open(each.outcome === "running" ? `colleague:${agent.id}` : `try:${each.id}`, { ws: project, beside: true })}
          />
        ))}
      </RowList>
      {all && list.is === "failed" ? <NotRead why={list.why} what="What was done before" works="What stands above." inside /> : null}
      {more ? (
        <div className="buttons">
          <Button onPress={() => (all ? readMore() : setAll(true))}>Show more</Button>
        </div>
      ) : null}
    </Section>
  )
}
