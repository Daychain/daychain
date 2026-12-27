// The goals that move, one sentence each, then those that only wait their turn.

import { useState } from "react"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { allTypes } from "../tabs"
import { Button } from "../ui/Button"
import { Faces } from "../ui/Faces"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { provenOf } from "../words"
import { openGoal } from "../wish/open"
import { facesOf, keyOf, markOf, onItsWay, provenIn, saysOf, type Work } from "./order"
import { sayPlace, type placesOf } from "./places"

/** Enough to see what goes on. All of them stand on the page Work. */
const MOST = 8

export function GoalRow({ work, place }: { work: Work; place: string }) {
  const proven = provenIn(work)
  return (
    <Row
      lead={<StateMark of={markOf(work)} />}
      title={work.goal.title}
      says={[place, saysOf(work)].filter(Boolean).join(" · ")}
      end={
        <>
          {proven ? <span className="home-proven">{provenOf(proven.proven, proven.all)}</span> : null}
          <Faces of={facesOf(work)} />
        </>
      }
      onOpen={() => openGoal(work.factory, work.project.id, work.goal.id)}
    />
  )
}

export function OnItsWay({ works, places }: { works: readonly Work[]; places: ReturnType<typeof placesOf> }) {
  const factory = useFactory()
  const [whole, setWhole] = useState(false)
  const { moves, turn } = onItsWay(works)
  const all = [...moves, ...turn]
  if (!all.length) return null
  const shown = whole ? all : all.slice(0, MOST)
  const page = allTypes().some(({ kind, page: its }) => kind === "work" && its)
  return (
    <Section
      title="On its way"
      act={page ? <Button kind="link" onPress={() => goPage(factory, "work")}>All work</Button> : undefined}
    >
      <RowList label="On its way">
        {shown.map((work) => (
          <GoalRow key={keyOf(work, work.goal.id)} work={work} place={places.length > 1 ? sayPlace(work, places) : ""} />
        ))}
      </RowList>
      {all.length > shown.length ? (
        <Button kind="bare" onPress={() => setWhole(true)}>
          Show {all.length - shown.length} more
        </Button>
      ) : null}
    </Section>
  )
}
