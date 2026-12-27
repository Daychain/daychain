// The newest results that have a picture, at most two, finished ones first, also those where not every point could be
// proven: nothing in them was found to be wrong. The picture leads to the goal, and "Try it" to the product.

import { IconArrowRight } from "@tabler/icons-react"
import type { Output } from "../calls"
import { Shot } from "../goal/Pictures"
import { isOver } from "../states"
import { toTry } from "../try/open"
import { Button } from "../ui/Button"
import { FactoryContext } from "../here"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { provenOf } from "../words"
import { openGoal } from "../wish/open"
import { useMany } from "./many"
import { keyOf, provenIn, type Work } from "./order"

const MOST = 2

type Seen = Output<"proof.list">["items"][number]

function Result({ work, seen }: { work: Work; seen: Seen }) {
  const proven = provenIn(work)
  return (
    <li className="home-result">
      <Shot project={work.project.id} seen={seen} alt={seen.note} />
      <div>
        <button type="button" onClick={() => openGoal(work.factory, work.project.id, work.goal.id)}>
          {work.goal.title}
        </button>
        <p>
          {isOver(work.goal) ? "Finished" : "Being made"}
          {proven ? `, ${provenOf(proven.proven, proven.all)}` : ""}
        </p>
        {isOver(work.goal) ? (
          <Button onPress={() => (openGoal(work.factory, work.project.id, work.goal.id), toTry(work.factory, work.project.id, work.goal.id))}>Try it</Button>
        ) : (
          <span className="home-go" aria-hidden="true">
            Look at it <Icon of={IconArrowRight} size={14} />
          </span>
        )}
      </div>
    </li>
  )
}

/** Pictures that were made in a check that went well. One of something broken is no invitation. */
function shotOf(work: Work, items: readonly Seen[]): Seen | null {
  const good = new Set(work.picture?.validation?.verdicts.filter(({ result }) => result === "pass").map(({ assertion }) => assertion))
  return items.find(({ kind, assertion }) => kind === "screenshot" && assertion !== null && good.has(assertion)) ?? null
}

export function CanTry({ finished, works }: { finished: readonly Work[]; works: readonly Work[] }) {
  // What was finished first, then what already has something to see.
  const usable = finished.filter(({ goal }) => goal.state === "done" || (goal.state === "done_with_exceptions" && !goal.points?.wrong))
  const near = [...usable, ...works.filter((work) => (provenIn(work)?.proven ?? 0) > 0)].filter(({ picture }) => picture).slice(0, 4)
  const proof = useMany("proof.list", near.map(({ factory, project, goal }) => ({ factory, input: { project: project.id, goal: goal.id, limit: 50 } })))
  const shown = near.flatMap((work, i) => {
    const seen = shotOf(work, proof[i]?.data?.items ?? [])
    return seen ? [{ work, seen }] : []
  }).slice(0, MOST)
  if (!shown.length) return null
  return (
    <Section title="You can look at">
      <ul className="home-results">
        {shown.map(({ work, seen }) => (
          <FactoryContext.Provider key={keyOf(work, work.goal.id)} value={work.factory}>
            <Result work={work} seen={seen} />
          </FactoryContext.Provider>
        ))}
      </ul>
    </Section>
  )
}
