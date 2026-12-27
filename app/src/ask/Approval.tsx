import { useCan, useChange, useStatus, wordsOf } from "../calls"
import { Button, Buttons } from "../ui/Button"
import { Head } from "./Head"
import { useName } from "./name"
import type { Approval as Rules } from "./waiting"
import { ASK, left, whileAway } from "./words"
import "../styles/ask.css"

/**
 * New rules for the factory, or a change that makes it less careful. The yes to it needs a proof, so the button only asks:
 * the window for it comes from `SystemAsk`.
 */
export function Approval({ of, project: given, place, over = false, next }: { of: Rules; /** The project whose rules these are. */ project?: string; place?: string; /** It does not wait any more. */ over?: boolean; next?: { left: number; go: () => void } }) {
  const name = useName()
  const away = useStatus().is === "away"
  const project = given ?? of.asks.find((each) => each.project !== null)?.project ?? undefined
  const can = useCan("approvals.give")
  const give = useChange("approvals.give")
  const why = give.now.is === "no" || give.now.is === "lost" ? wordsOf(give.now.why, name) : null
  const weaker = of.asks.some((each) => each.why === "weaker")
  const title = weaker ? "May the factory be less careful?" : "May the factory work by these new rules?"
  if (over)
    return (
      <article className="ask ask-answered" tabIndex={-1} aria-label={title}>
        <Head mark="done" says={ASK.waitsNoMore} place={place} goal={null} />
        <h3>{title}</h3>
        <p className="ask-goes">{give.now.is === "done" ? "You said yes. The rules count from now on." : "An owner said yes to it, or the rules are other ones now."}</p>
        {next && next.left > 0 ? <Buttons aside={<Button onPress={next.go}>{left(next.left)}</Button>}>{null}</Buttons> : null}
      </article>
    )
  return (
    <article className="ask" aria-label={title}>
      <Head mark="waiting" says="About the factory itself" place={place} goal={null} />
      <h3>{title}</h3>
      <p className="ask-why">You decide this, because it changes what the factory may do. It does not count before an owner says yes.</p>
      {why ? (
        <p className="ask-news" role="alert">
          <b>{why.what}</b> {why.now}
        </p>
      ) : null}
      <ul className="ask-list">
        {of.asks.flatMap((each, i) => each.says.map((says, j) => <li key={`${i}.${j}`}>{says}</li>))}
      </ul>
      {can === "yes" || can === "away" ? (
        <Buttons>
          <Button kind="main" busy={give.busy} off={away ? whileAway(name) : undefined} onPress={() => void (of.digest && give.send({ project, seen: of.digest }, { says: "your yes" }))}>
            Go on to your yes…
          </Button>
        </Buttons>
      ) : null}
      {away ? <p className="ask-goes">{whileAway(name)}</p> : null}
    </article>
  )
}
