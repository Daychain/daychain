import { useRef, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useRead, useStatus } from "../calls"
import { usePick } from "../remember"
import { Segments } from "../ui/Choices"
import { StateWord } from "../ui/StateMark"
import { Files } from "./Files"
import type { Story } from "./live"
import { useLook } from "./look"
import { Screen } from "./Screen"
import { SoFar } from "./SoFar"
import { YouHaveIt } from "./TakeOver"
import { Terminal } from "./Terminal"
import type { Ways } from "./ways"

type Part = "screen" | "terminal" | "files" | "change"
const NAMES: Record<Part, string> = { screen: "Screen", terminal: "Terminal", files: "Files", change: "Change so far" }
const isPart = (value: unknown): value is Part | "" => value === "" || (typeof value === "string" && Object.hasOwn(NAMES, value))

type Props = {
  project: Id
  agent: { id: Id; name: string }
  attempt: number
  task: Id | null
  ways: Ways
  running: boolean
  story: Story["is"]
}

/** The closed computer of a colleague: its screen, its terminal, its files, and what is different so far. */
export function Computer({ project, agent, attempt, task, ways, running, story }: Props) {
  const keep = `${project}/colleague/${agent.id}/${attempt}`
  // What somebody chose for a colleague stays, also for the next piece of work.
  const [chosen, choose] = usePick<Part | "">(`${project}/colleague/${agent.id}/part`, "", isPart)
  const inside = running && (ways.screen || ways.terminal || ways.files)
  // Whoever has a window open is looked at there, and everybody else in the terminal. It is decided once: nothing moves away
  // under somebody who reads.
  const asks = inside && !chosen && ways.screen && ways.terminal && ways.browser
  const page = useLook("agents.browser", asks ? { project, attempt } : null, 60_000)
  const decided = useRef<{ attempt: number; part: Part } | null>(null)
  const parts: Part[] = [...(inside && ways.screen ? ["screen" as const] : []), ...(inside && ways.terminal ? ["terminal" as const] : []), ...(inside && ways.files ? ["files" as const] : []), "change"]
  const known = ways.known && (!asks || page.is !== "loading")
  if (known && decided.current?.attempt !== attempt) decided.current = { attempt, part: asks && !page.data?.url ? "terminal" : parts[0]! }
  const first = decided.current?.attempt === attempt ? decided.current.part : null
  const part = chosen && parts.includes(chosen) ? chosen : first && parts.includes(first) ? first : known ? parts[0]! : null

  const away = useStatus().is === "away"
  const change = useRead("changes.get", task === null ? null : { project, change: task })
  const changed = change.data?.files.map(({ path }) => path) ?? NONE
  const body: Record<Part, () => ReactNode> = {
    screen: () => <Screen project={project} attempt={attempt} who={agent.name} browser={ways.browser} onTerminal={ways.terminal ? () => choose("terminal") : undefined} />,
    terminal: () => <Terminal project={project} attempt={attempt} who={agent.name} keep={keep} />,
    files: () => <Files project={project} attempt={attempt} who={agent.name} keep={keep} changed={changed} />,
    change: () => <SoFar project={project} task={task} who={agent.name} got={change} />,
  }
  return (
    <section className="mate-computer" aria-label={inside ? `The computer of ${agent.name}` : `What ${agent.name} made`}>
      <header className="mate-parts-head">
        {!ways.known ? null : parts.length > 1 ? <Segments label="What to look at" of={parts.map((id) => ({ id, name: NAMES[id] }))} value={part ?? parts[0]!} onChoose={choose} /> : <h2>{NAMES.change}</h2>}
        {inside ? <span className="mate-live">{away || story === "late" ? <StateWord of="away" says="not live" /> : <StateWord of="working" says="live" />}</span> : null}
      </header>
      <YouHaveIt project={project} attempt={attempt} who={agent.name} running={running} />
      <div className="mate-body" key={`${attempt}/${part}`}>
        {part ? body[part]() : null}
      </div>
    </section>
  )
}
const NONE: readonly string[] = []
