import { useCallback, useMemo, useRef, useSyncExternalStore } from "react"
import type { Id } from "@protocol"
import { READY } from "../bench/layouts"
import { useCalls, useCan, useList, useRead, type Got, type Item, type Listed } from "../calls"
import { roleOf } from "../factories/roles"
import { NotRead, Reading } from "../goal/Reading"
import { Pane } from "../goal/Pane"
import { workOf, type Agent } from "../goal/words"
import { useFactory } from "../here"
import { useOpen } from "../place"
import { say, useViewport } from "../ui"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { AgentFace, PersonFace } from "../ui/Faces"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { useHeld } from "../ui/useHeld"
import { When } from "../ui/When"
import { inWords } from "../words"
import { ColleagueMenu } from "./ColleagueMenu"
import { shown } from "./plain"
import { useWork } from "./work"
import "../styles/colleague.css"

type Project = { id: Id; name: string }
type Seat = { project: Project; agent: Agent }

const NOTHING = {} as const
const NO_PROJECTS: readonly Project[] = []

/** The colleagues of several projects at once. One that cannot be read holds up none of the others. */
function useTeams(projects: readonly Project[]): { project: Project; got: Got<Listed<Agent>> }[] {
  const { reads } = useCalls()
  const last = useRef<{ project: Project; got: Got<Listed<Agent>> }[]>([])
  const inputs = useMemo(() => projects.map(({ id }) => ({ project: id, limit: 200 })), [projects])
  const subscribe = useCallback(
    (view: () => void) => {
      const stops = inputs.map((input) => reads.watchList("agents.list", input, view))
      return () => stops.forEach((stop) => stop())
    },
    [reads, inputs],
  )
  return useSyncExternalStore(subscribe, () => {
    const now = projects.map((project, i) => ({ project, got: reads.getList("agents.list", inputs[i]!) as Got<Listed<Agent>> }))
    if (now.length !== last.current.length || now.some((row, i) => row.got !== last.current[i]!.got || row.project !== last.current[i]!.project)) last.current = now
    return last.current
  })
}

/** Everybody of the factory: who is at work, who is free, the people, and the agents of others. */
export function Everybody() {
  const status = useRead("factory.status", NOTHING)
  return (
    <Pane keep="colleagues">
      <Reading got={status} shape="page" what="The team" works="Your goals, and the work itself.">
        {({ projects }) => <Whole projects={projects} />}
      </Reading>
    </Pane>
  )
}

const keyOf = ({ project, agent }: Seat): string => `${project.id}/${agent.id}`

function Whole({ projects = NO_PROJECTS }: { projects?: readonly Project[] }) {
  // Every answer makes a new list, and only another project makes another question.
  const same = projects.map(({ id, name }) => `${id} ${name}`).join("\n")
  const places = useMemo(() => projects.map(({ id, name }) => ({ id, name })), [same])
  const teams = useTeams(places)
  const seats = useMemo(() => teams.flatMap(({ project, got }) => (got.data?.items ?? []).map((agent) => ({ project, agent }))), [teams])
  const groups = useMemo(() => {
    const ids = (is: (agent: Agent) => boolean) => seats.filter(({ agent }) => is(agent)).map(keyOf)
    return [
      { group: "work" as const, ids: ids(({ state }) => state === "working") },
      { group: "waiting" as const, ids: ids(({ state }) => state === "waiting") },
      { group: "free" as const, ids: ids(({ state }) => state === "idle") },
    ]
  }, [seats])
  // Nobody moves to another part of the page while somebody points at it.
  const { layout, bind } = useHeld(groups)
  const loading = teams.some(({ got }) => got.is === "loading")
  const lost = teams.flatMap(({ project, got }) => (got.is === "failed" ? [{ project, why: got.why }] : []))
  const [work, waiting, free] = groups.map(({ ids }) => ids.length) as [number, number, number]
  const several = places.length > 1
  const part = (group: "work" | "waiting" | "free", title: string) => {
    const shownNow = (layout.find((each) => each.group === group)?.ids ?? []).flatMap((id) => seats.find((seat) => keyOf(seat) === id) ?? [])
    return shownNow.length ? (
      <Section title={title}>
        <RowList label={title}>
          {shownNow.map((seat) => (
            <One key={keyOf(seat)} {...seat} several={several} />
          ))}
        </RowList>
      </Section>
    ) : null
  }
  return (
    <>
      <PageHead title="Team" says={loading && !seats.length ? undefined : seats.length ? [`${inWords(work)} at work now`, waiting ? `${inWords(waiting).toLowerCase()} ${waiting === 1 ? "waits" : "wait"} for an answer` : "", free ? `${inWords(free).toLowerCase()} free` : ""].filter(Boolean).join(", ") + "." : undefined} act={<FollowThem seats={seats} />} />
      <div {...bind}>
        {part("work", "At work")}
        {part("waiting", "Wait for an answer")}
        {part("free", "Free")}
      </div>
      {lost.map(({ project, why }) => (
        <NotRead key={project.id} why={why} what={`The team of ${project.name}`} works="Everybody else on this page, and the work itself." inside />
      ))}
      {!seats.length && !loading && !lost.length ? <Empty title="Nobody works here yet">The factory chooses who fits when there is something to do.</Empty> : null}
      <People />
      <Guests />
    </>
  )
}

/** Four beside each other is the most that somebody can follow. */
const MOST = 4
const FOLLOW = READY.find(({ id }) => id === "follow")!
function FollowThem({ seats }: { seats: readonly Seat[] }) {
  const { bench } = useFactory()
  const phone = useViewport() === "phone"
  const busy = seats.filter(({ agent }) => agent.state === "working")
  // The panes of an arrangement belong to one project, so it is the one where most happens.
  const count = new Map<Id, number>()
  for (const { project } of busy) count.set(project.id, (count.get(project.id) ?? 0) + 1)
  const [first] = [...count].sort((a, b) => b[1] - a[1])
  // On a phone nothing stands beside something else.
  if (!first || phone) return null
  const [project, here] = first
  const its = busy.filter((seat) => seat.project.id === project)
  const { name } = its[0]!.project
  const go = () => {
    bench.enter(project)
    // Those who stand on this page, under the ids of this page.
    const working = its.map(({ agent }) => agent.id)
    bench.apply({ ...FOLLOW, make: (around) => FOLLOW.make({ ...around, working }) })
    say(`Arranged as “${FOLLOW.name}”`, false)
  }
  const words = here === 1 ? "Follow the work" : here <= MOST ? (here === 2 ? "Follow both" : `Follow all ${inWords(here).toLowerCase()}`) : "Follow four of them"
  return <Button onPress={go}>{count.size > 1 ? `${words} in ${name}` : words}</Button>
}

function One({ project, agent, several }: Seat & { several: boolean }) {
  const open = useOpen()
  const work = useWork(project.id, agent)
  const job = workOf(agent.role)
  const busy = agent.state !== "idle"
  const where = busy && work.goal ? `For ${work.goal.title}${several ? `, in ${project.name}` : ""}` : several ? `In ${project.name}` : ""
  return (
    <Row
      lead={<AgentFace id={agent.id} name={agent.name} size="m" state={agent.state} quiet />}
      title={
        <>
          {agent.name}
          {job ? <span className="mate-job"> {job}</span> : null}
        </>
      }
      says={
        <>
          {busy ? work.now : lately(agent)}
          {where ? <span className="mate-line">{where}</span> : null}
        </>
      }
      end={
        busy ? (
          // In a narrow list the time goes, and its word with it.
          <span className="when">
            since <When at={agent.since} />
          </span>
        ) : undefined
      }
      act={<ColleagueMenu project={project.id} agent={agent} />}
      onOpen={() => open(`colleague:${agent.id}`, { ws: project.id, beside: true })}
    />
  )
}

const lately = ({ done, refused }: Agent): string => (done || refused ? `${done === 1 ? "One piece of work" : `${done} pieces of work`} accepted so far` : "Has not begun with anything yet")

function People() {
  const can = useCan("people.list")
  const [people] = useList("people.list", can === "yes" || can === "away" ? { limit: 100 } : null)
  if (can === "no" || can === "role" || can === "unknown") return null
  return (
    <Section title="People">
      <Reading got={people} shape="list" what="The people" works="Everybody else on this page." inside>
        {({ items }) => (
          <RowList label="People">
            {items.map((person) => (
              <Row key={person.id} lead={<PersonFace name={person.name} size="m" quiet />} title={person.name} says={`${roleOf(person.role)}${person.here ? ". Has the factory open now" : ""}`} />
            ))}
          </RowList>
        )}
      </Reading>
    </Section>
  )
}

const STANDS: Record<Item<"programs.list">["state"], string> = { waits: "Waits to be let in", on: "", off: "Switched off", ended: "Not let in any more" }

function Guests() {
  const can = useCan("programs.list")
  const [programs] = useList("programs.list", can === "yes" || can === "away" ? { limit: 100 } : null)
  if (can === "no" || can === "role" || can === "unknown") return null
  // Somebody who has none misses nothing. That they could not be read is another thing.
  if (programs.data && !programs.data.items.length) return null
  if (programs.is === "loading") return null
  return (
    <Section title="Outside agents">
      <Reading got={programs} shape="list" what="The outside agents" works="Everybody else on this page." inside>
        {({ items }) => (
          <RowList label="Outside agents">
            {items.map((guest) => {
              const { goals, calls } = guest.usedToday
              const today = goals || calls ? `Today ${[goals ? `${goals} ${goals === 1 ? "goal" : "goals"}` : "", calls ? `${calls} ${calls === 1 ? "question" : "questions"} to the factory` : ""].filter(Boolean).join(" and ")}` : "Nothing today"
              return <Row key={guest.id} lead={<AgentFace id={guest.id} name={guest.name} size="m" guest quiet />} title={shown(guest.name)} says={[`Works for ${guest.for.name}`, STANDS[guest.state], today].filter(Boolean).join(". ")} />
            })}
          </RowList>
        )}
      </Reading>
    </Section>
  )
}
