// What does not go well: a factory that does not answer, a project that stands still, trouble of a factory itself, and a goal
// that does not get on. Each says what happens about it. The section is only there when there is something.

import type { ReactNode } from "react"
import { callsOf, useEach, wordsOf } from "../calls"
import type { Factory } from "../factory"
import type { Goals } from "../goals"
import type { State } from "../states"
import { showFactory } from "../ui"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { sayWhen, When } from "../ui/When"
import { openGoal } from "../wish/open"
import { keyOf, markOf, saysOf, whyOnHold, type Work } from "./order"
import { sayPlace, type Away, type placesOf } from "./places"

const NOTHING = {} as const

type Props = { away: readonly Away[]; unread: Goals["failed"]; here: readonly Factory[]; out: readonly Factory[]; places: ReturnType<typeof placesOf>; works: readonly Work[]; finished: readonly Work[]; now: number }

export function NotWell({ away, unread, here, out, places, works, finished, now }: Props) {
  const trouble = useEach(here, "trouble.list", NOTHING).flatMap(({ factory, got }) => (got.data?.items ?? []).map((each) => ({ ...each, factory })))
  const silent = new Set(away.map(({ factory }) => factory))
  const held = places.filter(({ factory, project }) => !silent.has(factory) && (project.state === "unreachable" || project.holds.length > 0))
  const stuck = works.filter((work) => markOf(work) === "stuck")
  // Finished, and a point does not hold. After a week it is no news any more. Only not proven is not wrong.
  const partly = finished.filter(({ goal }) => goal.state === "done_with_exceptions" && !!goal.points?.wrong && goal.updated > now - 7 * 86_400_000)
  if (!away.length && !unread.length && !trouble.length && !held.length && !stuck.length && !partly.length && !out.length) return null

  const row = (key: string, mark: State, title: string, says: string, more: { act?: ReactNode; end?: ReactNode; onOpen?: () => void } = {}) => <Row key={key} lead={<StateMark of={mark} />} title={title} says={says} {...more} />
  return (
    <Section title="Does not go well">
      <RowList label="Does not go well">
        {away.map(({ factory, name, heard }) =>
          row(`away ${factory.id}`, "away", `${name} does not answer`, `${heard ? `It was last heard at ${sayWhen(heard, now)}.` : "It has not answered since you opened this window."} We ask it again by ourselves, and show what waits there as soon as it answers.`, {
            act: <Button onPress={() => callsOf(factory).tryNow()}>Try now</Button>,
          }),
        )}
        {unread.map(({ place, why }) =>
          row(`unread ${keyOf(place, "")}`, "stuck", `The goals of ${sayPlace(place, places)} could not be loaded`, `${wordsOf(why, place.factory.seat.get().name).what} What waits for you is not touched by it.`, {
            act: <Button onPress={() => callsOf(place.factory).tryNow()}>Try now</Button>,
          }),
        )}
        {trouble.map(({ factory, id, what, next, since }) => row(`trouble ${factory.id} ${id}`, "stuck", what, next, { end: <When at={since} /> }))}
        {held.map((place) =>
          place.project.state === "unreachable"
            ? row(`held ${keyOf(place, "")}`, "away", `The work in ${sayPlace(place, places)} stands still`, "The part that does the work does not answer. What it wrote down can still be read.")
            : row(`held ${keyOf(place, "")}`, "paused", `Nothing new starts in ${sayPlace(place, places)}`, whyOnHold(place.project)),
        )}
        {stuck.map((work) => row(`stuck ${keyOf(work, work.goal.id)}`, "stuck", work.goal.title, saysOf(work), { onOpen: () => openGoal(work.factory, work.project.id, work.goal.id) }))}
        {partly.map((work) => row(`partly ${keyOf(work, work.goal.id)}`, "wrong", work.goal.title, "It is finished, but not every point holds.", { onOpen: () => openGoal(work.factory, work.project.id, work.goal.id) }))}
        {out.map((factory) => row(`out ${factory.id}`, "out", `You are not signed in at ${factory.seat.get().name}`, "What happens there is not shown here.", { act: <Button onPress={() => showFactory(factory.id)}>Sign in</Button> }))}
      </RowList>
    </Section>
  )
}
