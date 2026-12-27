import type { State } from "../states"
import { StateMark } from "../ui/StateMark"

type Props = {
  mark: State
  /** What is said about it, before the place: "You answered". */
  says?: string
  /** The factory or the project, where there are several. */
  place?: string
  goal: { title: string } | null
  onGoal?: () => void
}

/** The quiet line above everything that waits for a person: where it comes from. */
export function Head({ mark, says, place, goal, onGoal }: Props) {
  const parts = [
    says ? <span key="says">{says}</span> : null,
    place ? <span key="place">{place}</span> : null,
    goal ? (
      onGoal ? (
        <button key="goal" type="button" className="ask-goal" onClick={onGoal}>
          {goal.title}
        </button>
      ) : (
        <span key="goal">{goal.title}</span>
      )
    ) : null,
  ].filter((part) => part !== null)
  return (
    <p className="ask-from">
      <StateMark of={mark} quiet />
      {parts.flatMap((part, i) => (i ? [<i key={`point${i}`}><span className="sr-only">, </span></i>, part] : [part]))}
    </p>
  )
}
