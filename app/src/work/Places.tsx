import { callsOf, detailsOf, lastHeard, wordsOf } from "../calls"
import type { Factory } from "../factory"
import type { Goals } from "../goals"
import type { Seen } from "../home/places"
import { newGoal } from "../shell/ColumnGoals"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { ErrorLine } from "../ui/Rows"
import { TroubleCard } from "../ui/Trouble"

/** No goal anywhere, and that is known. */
export function NoGoals() {
  return (
    <Empty title="No goals yet" act={<Button kind="main" onPress={newGoal}>Say what you want</Button>}>
      A goal is something you want to be true for your customers. Say it on Home, in your own words.
    </Empty>
  )
}

/** Factories that did not even say what they work on. Without this line their goals would only seem to be missing. */
export function Silent({ seen }: { seen: readonly Seen[] }) {
  return seen.flatMap(({ factory, name, status }) => (status.is === "failed" ? [<ErrorLine key={factory.id} message={`${wordsOf(status.why, name).what} What is worked on there is not in this list.`} onRetry={() => callsOf(factory).tryNow()} />] : []))
}

/**
 * The places whose list could not be read. When nothing at all is there, the page is about that. Otherwise each factory
 * costs one line, and the others stand below it.
 */
export function Troubles({ failed, alone, what }: { failed: Goals["failed"]; alone: boolean; what: "goals" | "tasks" }) {
  const first = failed[0]
  if (!first) return null
  if (alone) {
    const { why, place } = first
    const again = why.code === "away" || why.retry !== null
    return (
      <TroubleCard
        title={`The list of ${what} could not be loaded`}
        works="Talking, answering, and what you have open in other panes."
        we={again ? "We ask again by ourselves. Nothing is lost." : wordsOf(why, place.name).what}
        you={again ? "Nothing. Or try it now." : wordsOf(why, place.name).now || "Try it now, or copy the details for who looks after the factory."}
        onRetry={() => callsOf(place.factory).tryNow()}
        details={detailsOf(why)}
      />
    )
  }
  const each = new Map<Factory, Goals["failed"][number]>()
  for (const one of failed) if (!each.has(one.place.factory)) each.set(one.place.factory, one)
  return [...each.values()].map(({ place, why, old, at }) => (
    <ErrorLine key={place.factory.id} message={old ? `${wordsOf(why, place.name).what} ${lastHeard(at ?? 0)}` : `The ${what} of ${place.name} could not be loaded. ${wordsOf(why, place.name).what}`} onRetry={() => callsOf(place.factory).tryNow()} />
  ))
}
