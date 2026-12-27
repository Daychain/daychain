// What was asked and answered: your words, and how far they got.

import { useMemo, useState } from "react"
import { useCanSoon } from "../change/soon"
import { FactoryContext } from "../here"
import { Button } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { openGoal } from "../wish/open"
import { Correct } from "./Correct"
import { lacks, readBackTo, useLists } from "./lists"
import { askAll, PART, sourcesOf, useWork, type Spot } from "./read"
import { Timeline, type Line, type PartProps } from "./Timeline"
import { answersIn, answersOf, farOf, isOver, joined, lineOf, type Answer, type Question } from "./words"

export function Answered({ spots, sources, find }: PartProps) {
  const work = useWork(spots)
  const answered = useLists("questions.list", askAll(spots, { state: "answered" as const, limit: PART }))
  // Where nobody tells the answered questions, the decisions tell what people answered.
  const missing = useMemo(() => spots.filter((_, i) => answered.lists[i] && lacks(answered.lists[i])), [spots, answered.lists])
  const decided = useLists("decisions.list", askAll(missing, { limit: PART }))
  const [changing, setChanging] = useState<{ spot: Spot; question: Question; words: string } | null>(null)

  const lines = spots.flatMap((spot, i): Line[] => {
    const at = missing.indexOf(spot)
    const { goalOf, say } = work[i]!
    const all = at === -1 ? answersOf(answered.lists[i]?.data?.items ?? [], spot.me) : answersIn(decided.lists[at]?.data?.items ?? [], spot.me)
    return all.map((answer): Line => {
      const goal = goalOf(answer.about)
      const title = at === -1 ? answer.title : say(answer.title)
      const who = answer.mine ? "You" : answer.by
      const rest = joined(who, farOf(answer, goal), goal && !title.includes(goal.title) && `“${goal.title}”`, spot.place)
      const words = lineOf(answer.words)
      return {
        key: `${spot.factory.id}/${spot.project.id}/${answer.id}`,
        at: answer.at,
        lead: <StateMark of={goal && !isOver(goal) && answer.state !== "continued" ? "in_progress" : "done"} />,
        title,
        says: words ? (
          <>
            <b className="foryou-mine">{words}</b> · {rest}
          </>
        ) : (
          rest
        ),
        text: `${answer.words}\n${rest}`,
        onOpen: goal ? () => openGoal(spot.factory, spot.project.id, goal.id) : undefined,
        act:
          answer.question && !(goal && isOver(goal)) ? (
            <FactoryContext value={spot.factory}>
              <Change of={answer} project={spot.project.id} onChange={() => setChanging({ spot, question: answer.question!, words: answer.words })} />
            </FactoryContext>
          ) : undefined,
      }
    })
  })
  const back = Math.max(
    readBackTo(answered.lists, (question) => question.answered?.at ?? question.opened),
    readBackTo(decided.lists, ({ at }) => at),
  )
  return (
    <>
      <Timeline
        label="What was answered"
        lines={lines}
        sources={[...sources, ...sourcesOf(spots, answered.lists).filter((_, i) => !missing.includes(spots[i]!)), ...sourcesOf(missing, decided.lists)]}
        back={back}
        more={[...answered.lists, ...decided.lists].some(({ data }) => data?.more)}
        onMore={() => (answered.more(), decided.more())}
        find={find}
        empty={{ title: "Nothing was answered yet", says: "When you answer a question it goes from “Waits for you” to here, with your words and how far they got." }}
        cannot="This factory does not tell what was answered."
      />
      {lines.length ? <p className="foryou-note">Once something is in the project, you say in the talk of its goal what should be different, and it becomes new work.</p> : null}
      {changing ? (
        <FactoryContext value={changing.spot.factory}>
          <Correct project={changing.spot.project.id} of={changing.question} before={changing.words} onClose={() => setChanging(null)} />
        </FactoryContext>
      ) : null}
    </>
  )
}

function Change({ of, project, onChange }: { of: Answer; project: string; onChange: () => void }) {
  const can = useCanSoon("questions.correct", project)
  if (can !== "yes") return null
  return (
    <Button kind="bare" onPress={onChange} tip={`“${lineOf(of.title, 60)}” can still get another answer`}>
      Change it
    </Button>
  )
}
