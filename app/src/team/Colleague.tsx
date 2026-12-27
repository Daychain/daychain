import { useEffect, useRef, useState } from "react"
import type { Id } from "@protocol"
import { useRead, useStatus } from "../calls"
import { Pane } from "../goal/Pane"
import { Reading } from "../goal/Reading"
import { tried, type Agent } from "../goal/words"
import { usePlace, useTabName } from "../place"
import { stateOfAttempt } from "../states"
import { useStick } from "../stick"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { StateMark } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { OnlyAbout } from "./About"
import { Computer } from "./Computer"
import { Follow } from "./Follow"
import { Foot } from "./Foot"
import { Head } from "./Head"
import { useStory } from "./live"
import { useNotes } from "./notes"
import { useShape } from "./shape"
import { Story } from "./Story"
import { useWays } from "./ways"
import { useWork, type Try } from "./work"
import "../styles/colleague.css"

/** One colleague. While it works that is the work, live. When it is free, it is who that is and what was done before. */
export function Colleague({ project, arg: id }: ScreenProps) {
  const read = useRead("agents.get", { project, agent: id })
  const agent = read.data?.agent
  useTabName(agent?.name)
  const now = agent && agent.state !== "idle" ? agent.attempt : null
  // Work that ends while somebody looks at it stays there, with its end, until that person has seen it.
  const [watched, setWatched] = useState<number | null>(null)
  useEffect(() => {
    if (now !== null) setWatched(now)
  }, [now])
  const attempt = now ?? watched
  if (!agent || attempt === null)
    return (
      <Pane keep={`${project}/colleague/${id}`}>
        <Reading got={read} shape="page" what="This colleague" works="The goals, and everybody else who works on them.">
          {(data) => <OnlyAbout project={project} read={data} />}
        </Reading>
      </Pane>
    )
  return <AtWork key={id} project={project} agent={agent} attempt={attempt} record={read.data?.attempts.items.find((each) => each.id === attempt)} running={now !== null} old={read.is === "old" ? read.at : null} onDone={() => setWatched(null)} />
}

/** So many steps show at once: enough to read back a while, and few where the computer stands below them. */
const STEPS = { wide: 40, tall: 4 } as const

type Props = { project: Id; agent: Agent; attempt: number; record: Try | undefined; running: boolean; /** The factory is silent since then. */ old: number | null; onDone: () => void }

function AtWork({ project, agent, attempt, record, running: said, old, onDone }: Props) {
  const box = useRef<HTMLDivElement | null>(null)
  const measured = useShape(box)
  /** Somebody wants to see all of it, though the pane is small. */
  const [whole, setWhole] = useState(false)
  const shape = measured === "small" && whole ? "tall" : measured
  const ways = useWays(project)
  const story = useStory(project, { id: attempt, running: said }, ways)
  // The live line knows of the end a moment before the record does.
  const running = said && story.is !== "over"
  // After its end the record of the colleague names no task any more, but the try still does.
  const task = agent.task ?? record?.task ?? null
  const work = useWork(project, agent, task)
  const me = useRead("me.get", {}).data?.person.id ?? null
  const mine = useRef<Parameters<typeof useNotes>[2]>(null)
  if (mine.current?.id !== attempt || mine.current.task !== task || mine.current.ended !== (record?.ended ?? null)) mine.current = { id: attempt, task, started: record?.started ?? agent.since, ended: record?.ended ?? null }
  const notes = useNotes(project, agent.id, mine.current, me, story.lines)
  const away = useStatus().is === "away"
  const last = story.lines.at(-1)
  const { ref, away: back, jump } = useStick<HTMLDivElement>(`${project}/colleague/${agent.id}/story`, { first: String(story.lines[0]?.place ?? ""), last: `${last?.place ?? ""}/${notes.length}` }, story.lines)
  const { active } = usePlace()

  return (
    <div className="mate" ref={box} data-shape={shape ?? undefined} data-active={active || undefined}>
      {old !== null ? <LastHeard at={old} /> : null}
      {shape === null ? null : shape === "small" ? (
        <Follow project={project} agent={agent} attempt={attempt} task={task} work={work} story={story} ways={ways} running={running} onWhole={() => setWhole(true)} />
      ) : (
        <div className="mate-main">
          <div className="mate-story">
            <Head project={project} agent={agent} work={work} on="work" act={measured === "small" ? <Button kind="bare" onPress={() => setWhole(false)}>Show less</Button> : null} />
            {/* Who it is and what happens now stays, however far somebody reads back. */}
            <div className="mate-past" ref={shape === "wide" ? ref : undefined}>
              <Story who={agent.name} story={story} notes={notes} most={STEPS[shape]} ended={!running} />
              {story.is === "late" && !away ? (
                <div className="mate-late" role="status">
                  <LastHeard at={story.heard} />
                  <p>The work itself goes on. We ask again every 8 seconds.</p>
                  <Button onPress={story.again}>Try again now</Button>
                </div>
              ) : null}
              <More agent={agent} record={record} />
            </div>
          </div>
          {shape === "wide" && back ? (
            <span className="mate-back">
              <Button onPress={() => jump()}>To the latest</Button>
            </span>
          ) : null}
          <Computer project={project} agent={agent} attempt={attempt} task={task} ways={ways} running={running} story={story.is} />
        </div>
      )}
      {shape === null ? null : running ? (
        <Foot project={project} agent={agent} attempt={attempt} after={last?.place ?? null} />
      ) : (
        <div className="mate-foot mate-ended" role="status">
          <StateMark of={!record || record.outcome === "running" ? "done" : record.outcome === "stopped" ? "canceled" : stateOfAttempt[record.outcome]} quiet />
          <p>{record && record.outcome !== "running" ? `${agent.name} ${tried(record)}.` : `${agent.name} is done with this.`}</p>
          <Button onPress={onDone}>See {agent.name}</Button>
        </div>
      )}
    </div>
  )
}

function More({ agent, record }: { agent: Agent; record: Try | undefined }) {
  const facts: Fact[] = [
    ["Model", agent.model],
    ["Program", agent.program],
    ["Name in the record", agent.id],
  ]
  if (agent.attempt !== null) facts.push(["Number of this try", String(agent.attempt)])
  if (record) facts.push(["Tokens of this try", record.tokens.toLocaleString("en")])
  return (
    <Fold>
      <Facts of={facts} />
    </Fold>
  )
}
