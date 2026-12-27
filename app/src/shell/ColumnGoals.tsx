import { IconChevronRight, IconPlus, IconSearch } from "@tabler/icons-react"
import { useMemo, useState, type ReactNode } from "react"
import { actionOf, contextOf, perform, thingMark } from "../actions"
import { lastHeard, wordsOf } from "../calls"
import { useNow } from "../format"
import { inOrderOf, markOf, useGoals, usePins, usePlaces, type Goals, type Work } from "../goals"
import { useFactory } from "../here"
import { goGoal, goPage } from "../rooms"
import { News, useGoalRooms } from "../messages/Lines"
import { useStore } from "../store"
import { goalRoom, typeOf } from "../tabs"
import { IconButton } from "../ui/Button"
import { Field } from "../ui/Field"
import { GoalMark } from "../ui/GoalMark"
import { Icon } from "../ui/Icon"
import { SkeletonRows } from "../ui/Rows"
import { turnFold, useFolded } from "./folds"
import { Line } from "./Line"
import { useSeat } from "./seat"

/** So many goals show at first. A guess of the design. */
const MOST = 7

/** The goals of the factory you see, in the order of the column. */
export function useColumnGoals(): Goals & { shown: Work[]; settled: boolean } {
  const factory = useFactory()
  const places = usePlaces(factory)
  const goals = useGoals(places)
  const kept = usePins()
  const now = useNow()
  return useMemo(() => ({ ...goals, shown: inOrderOf(goals.works, kept, now), settled: places.length > 0 && !goals.loading }), [goals, places, kept, Math.floor(now / 600_000)])
}

export const markFor = (work: Work, quiet = true): ReactNode => {
  const mark = markOf(work)
  return <GoalMark goal={work.goal} working={mark === "working"} stuck={mark === "stuck"} quiet={quiet} />
}

/** You are in this goal. */
export function useInGoal(): (work: Work) => boolean {
  const { bench } = useFactory()
  const { ws, room } = useStore(bench.store, (state) => state)
  return ({ goal, project }) => room === goalRoom(goal.id) && ws === project.id
}

/** A part of the column that folds, with `+` for a new one. */
export function Group({ fold, name, add, children }: { fold: "goals" | "messages"; name: string; add?: ReactNode; children: ReactNode }) {
  const shut = useFolded(fold)
  return (
    <section className="rail-group" aria-label={name}>
      <div className="rail-group-head">
        <button type="button" className="rail-fold" aria-expanded={!shut} onClick={() => turnFold(fold)}>
          <Icon of={IconChevronRight} size={12} />
          <span>{name}</span>
        </button>
        {add}
      </div>
      {shut ? null : children}
    </section>
  )
}

export function newGoal(): void {
  perform(actionOf("goal.new"), contextOf())
}

export function ColumnGoals() {
  const factory = useFactory()
  const { name } = useSeat()
  const { shown, loading, failed, more } = useColumnGoals()
  const known = usePlaces(factory)
  const isIn = useInGoal()
  const rooms = useGoalRooms(known)
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState("")
  const words = find.trim().toLowerCase()
  const found = words ? shown.filter(({ goal }) => goal.title.toLowerCase().includes(words)) : shown
  // The goal you are in is in sight also when it stands far down.
  const few = found.filter((work, i) => i < MOST || isIn(work))
  const many = shown.length > MOST
  const bad = failed[0]

  return (
    <Group fold="goals" name="Goals" add={factory.may("member") ? <IconButton icon={IconPlus} label="New goal" action="goal.new" onPress={newGoal} /> : null}>
      {many ? <Field label="Find a goal" bare icon={IconSearch} example="Find a goal" type="search" value={find} onChange={setFind} /> : null}
      {!shown.length && loading ? <SkeletonRows count={3} height={32} /> : null}
      <div role="list">
        {(open || words ? found : few).map((work) => (
          <div role="listitem" key={`${work.project.id}/${work.goal.id}`}>
            <Line name={work.goal.title} end={<News room={rooms.get(`${work.project.id}/${work.goal.id}`)} />} lead={markFor(work)} current={isIn(work)} thing={thingMark(work.project.id, goalRoom(work.goal.id))} onGo={() => goGoal(factory, work.project.id, work.goal.id)} />
          </div>
        ))}
      </div>
      {bad ? <p className="rail-says">{bad.old ? `${wordsOf(bad.why, name).what} ${lastHeard(bad.at ?? 0)}` : `The goals could not be read. ${wordsOf(bad.why, name).what}`}</p> : null}
      {words && !found.length ? <p className="rail-says">No goal has these words.</p> : null}
      {!shown.length && !loading && !bad && known.length ? <p className="rail-says">Say on Home what you want.</p> : null}
      {many && !words ? <Line quiet name={open ? "Fewer goals" : more ? "All goals" : `All ${shown.length} goals`} onGo={() => setOpen(!open)} /> : null}
      {open && more && typeOf("work") ? <Line quiet name="Older ones are in Work" onGo={() => goPage(factory, "work")} /> : null}
    </Group>
  )
}
