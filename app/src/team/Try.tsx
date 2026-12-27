import { useState } from "react"
import type { Id } from "@protocol"
import { useRead, type Output } from "../calls"
import { GoalLink } from "../goal/GoalLink"
import { Pane } from "../goal/Pane"
import { Reading } from "../goal/Reading"
import { toldOf } from "../goal/words"
import { useOpen, useTabName } from "../place"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { AgentFace } from "../ui/Faces"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { useStory } from "./live"
import { shown } from "./plain"
import { Story } from "./Story"
import { Told } from "./Told"
import { useMaySee, useWays } from "./ways"
import { triedAt, useWork } from "./work"
import "../styles/colleague.css"

type Read = Output<"attempts.get">

/** One piece of work of a colleague, after it was done: what was handed over, and how it went, step by step. */
export function Try({ project, arg }: ScreenProps) {
  const id = Number(arg)
  const known = Number.isSafeInteger(id) && id > 0
  const read = useRead("attempts.get", known ? { project, attempt: id } : null)
  if (!known) return <Empty title="This is not there">The address does not name any work.</Empty>
  return (
    <Pane keep={`${project}/try/${arg}`}>
      <Reading got={read} shape="page" what="This work" works="The goals, and everybody who works on them.">
        {(data) => <Whole project={project} read={data} />}
      </Reading>
    </Pane>
  )
}

function Whole({ project, read: { attempt, handoff } }: { project: Id; read: Read }) {
  const open = useOpen()
  const agent = useRead("agents.get", { project, agent: attempt.agent }).data?.agent
  const who = agent?.name ?? "This colleague"
  const ways = useWays(project)
  const running = attempt.ended === null
  const story = useStory(project, { id: attempt.id, running }, ways)
  const work = useWork(project, undefined, attempt.task)
  const may = useMaySee("attempts.brief", project)
  const [told, setTold] = useState(false)
  const title = triedAt(attempt, work.names)
  useTabName(agent && work.task ? `${agent.name}: ${work.task.title}` : agent?.name)
  const said = shown(toldOf(attempt))
  return (
    <>
      <header className="colleague-head">
        <AgentFace id={attempt.agent} name={who} size="l" quiet />
        <div>
          <h1>{title}</h1>
          <p>
            {who}, <When at={attempt.ended ?? attempt.started} withTime />
            {work.goal ? <>, </> : null}
            {work.goal ? <GoalLink project={project} goal={work.goal} /> : null}
          </p>
        </div>
      </header>
      {said ? <p className="colleague-now">{said}</p> : null}
      <div className="buttons">
        <Button onPress={() => open(`${running ? "colleague" : "about"}:${attempt.agent}`, { ws: project, beside: true })}>{running ? `Look on at ${who}` : `About ${who}`}</Button>
        {attempt.task ? <Button onPress={() => open(`goal-task:${attempt.task}`, { ws: project, beside: true })}>See the piece of the plan</Button> : null}
        {may ? <Button onPress={() => setTold(true)}>What {who} was told</Button> : null}
      </div>
      {handoff ? <Handed handoff={handoff} said={said} /> : null}
      <Section title="How it went">
        <Story who={who} story={story} most={40} ended={!running} empty="Nothing was written down of the way there." />
      </Section>
      <Fold>
        <Facts of={factsOf({ attempt, handoff })} />
      </Fold>
      <Told project={project} attempt={attempt.id} who={who} open={told} onClose={() => setTold(false)} />
    </>
  )
}

function Handed({ handoff, said }: { handoff: NonNullable<Read["handoff"]>; said: string }) {
  const { summary, done, notDone, next } = handoff
  const sum = shown(summary)
  if (!done.length && !notDone.length && !next && (!sum || sum === said)) return null
  return (
    <Section title="What was handed over">
      {sum && sum !== said ? <p className="mate-about">{sum}</p> : null}
      <ul className="mate-handed">
        {done.map((each, i) => (
          <li key={`d${i}`}>
            <StateMark of="done" />
            <span>{shown(each)}</span>
          </li>
        ))}
        {notDone.map((each, i) => (
          <li key={`n${i}`}>
            <StateMark of="todo" quiet />
            <span>Not done: {shown(each)}</span>
          </li>
        ))}
      </ul>
      {next ? <p className="mate-about">For whoever goes on: {shown(next)}</p> : null}
    </Section>
  )
}

function factsOf({ attempt, handoff }: Pick<Read, "attempt" | "handoff">): Fact[] {
  const facts: Fact[] = [
    ["Model", attempt.model],
    ["Program", attempt.program],
    ["Number in the record", String(attempt.id)],
    ["Tokens", attempt.tokens.toLocaleString("en")],
    ["Began", <When key="b" at={attempt.started} withTime />],
  ]
  if (attempt.ended !== null) facts.push(["Ended", <When key="e" at={attempt.ended} withTime />])
  for (const [i, { command, exit }] of (handoff?.commands ?? []).entries()) facts.push([i ? "" : "Commands", <span key={i}><code>{shown(command)}</code>{exit === null ? "" : exit === 0 ? ", it worked" : `, it ended with ${exit}`}</span>])
  return facts
}
