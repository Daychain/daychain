import { useEffect, useRef } from "react"
import { useList } from "../calls"
import { useFactory } from "../here"
import { Button, Buttons } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { useName } from "./name"
import type { About } from "./about"
import type { Question } from "./classes"
import type { Far, Given } from "./given"
import type { Ways } from "./ways"
import { ASK, left, STEPS } from "./words"
import { Head } from "./Head"
import "../styles/ask.css"

type Props = {
  given: Given
  about: About
  /** The question as the factory has it now. Null: it does not tell. */
  now: Question | null
  place?: string
  inGoal?: boolean
  ways?: Ways
  /** The height that the question had, so that nothing below it moves. */
  height: number
  next?: { left: number; go: () => void }
}

const TROUBLE = {} as const

const FAR: Record<Far, 0 | 1 | 2> = { saved: 0, received: 1, continued: 2 }
/** How far an answer is: 0 written down, 1 with the part that works, 2 the work goes on. Only what the factory says counts. */
function stepOf({ given, now, about }: Pick<Props, "given" | "now" | "about">): 0 | 1 | 2 {
  const far = FAR[now?.answered?.state ?? given.far ?? "saved"]
  const asked = given.question.about
  // Whoever asked does not wait any more. That can be seen before the record says it.
  const goesOn = about.going && (asked?.kind === "goal" || about.tasks?.find(({ id }) => id === asked?.id)?.waiting === false)
  return far === 1 && goesOn ? 2 : far
}

/** What became of an answer. It stays where the question was until you go on. */
export function Answered({ given, about, now, place, inGoal, ways, height, next }: Props) {
  const factory = useFactory()
  const name = useName()
  const card = useRef<HTMLElement | null>(null)
  const { question, words, then, by, is, here } = given
  // Whoever pressed the button is still here, and the button is gone.
  useEffect(() => {
    if (here && (document.activeElement === null || document.activeElement === document.body)) card.current?.focus({ preventScroll: true })
  }, [here])

  const [trouble] = useList("trouble.list", is === "saved" ? TROUBLE : null)
  const late = trouble.data?.items.some(({ id }) => id.startsWith(`answer:${question.project}:q:${question.id}:`) || id === `answer:${question.id}`)
  const step = stepOf({ given, now, about })
  const { goal } = about
  const title = is === "unsure" ? "We do not know yet if it arrived" : is === "gone" ? ASK.waitsNoMore : by === null ? "You answered" : by ? `${by} answered` : "Somebody answered"
  const says =
    is === "unsure"
      ? `The line broke just as you answered. We ask ${name} whether it has your answer, and do not send it twice. If it has not, the question stands here again with your choice in it.`
      : is === "gone"
        ? "It was taken back, or somebody answered it. Nothing was sent from here."
        : late && step === 0
          ? "It is written down, but the part of the factory that does the work does not take it yet. It is brought there again every few seconds. You do not have to answer again."
          : then

  return (
    <article ref={card} className="ask ask-answered" tabIndex={-1} aria-label={`${title}: ${question.title}`} style={height ? { minHeight: height } : undefined}>
      <Head mark={is === "unsure" ? "away" : is === "gone" ? "canceled" : "done"} says={title} place={place} goal={inGoal ? null : goal} onGoal={goal && ways?.goal ? () => ways.goal!({ factory, project: question.project, goal: goal.id }) : undefined} />
      <h3>{question.title}</h3>
      {words ? <p className="ask-mine">{words}</p> : null}
      {is === "saved" ? (
        <ol className="ask-steps" aria-label="Where the answer is" aria-live="polite">
          {STEPS.map((each, i) => (
            <li key={each} data-done={i <= step || undefined} aria-current={i === step ? "step" : undefined}>
              <StateMark of={i <= step ? "done" : "todo"} quiet />
              <span>
                {each}
                <span className="sr-only">{i <= step ? ", done" : ", not yet"}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {says ? (
        <p className="ask-goes" role={is === "unsure" ? "status" : undefined}>
          {says}
        </p>
      ) : null}
      {(goal && !inGoal && ways?.goal) || next ? (
        <Buttons aside={next && next.left > 0 ? <Button onPress={next.go}>{left(next.left)}</Button> : null}>
          {goal && !inGoal && ways?.goal ? (
            <Button onPress={() => ways.goal!({ factory, project: question.project, goal: goal.id })}>
              {ASK.openGoal}
            </Button>
          ) : null}
        </Buttons>
      ) : null}
    </article>
  )
}
