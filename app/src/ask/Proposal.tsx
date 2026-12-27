import { useEffect, useRef } from "react"
import { useCan, useChange, useStatus, wordsOf, type Output, type Said } from "../calls"
import { Button, Buttons } from "../ui/Button"
import { Head } from "./Head"
import { useName } from "./name"
import { NeedsYes } from "./NeedsYes"
import type { Proposal as Wanted } from "./waiting"
import { ASK, left, whileAway } from "./words"
import "../styles/ask.css"

type Props = {
  of: Wanted
  place?: string
  next?: { left: number; go: () => void }
  /** It stands in the talk where the foreman asked it, below his own words. Then only the thing itself and its end are said. */
  inTalk?: boolean
}

/** What became of it. The factory can also say that it did not work, or that things had changed. */
const END: Record<Exclude<Wanted["state"], "open">, { title: string; says: string; done: boolean }> = {
  confirmed: { title: "You said yes", says: "It was done.", done: true },
  dismissed: { title: "You said no", says: "Nothing happened.", done: false },
  failed: { title: "You said yes, but it did not work", says: "Nothing more happens by itself.", done: false },
  stale: { title: "Things changed before you answered", says: "Nothing was done. Quin has to ask again.", done: false },
}
const NOT_SURE: Said = { what: "We do not know yet if it arrived.", now: "The line broke just then. We ask the factory, and do not send it twice." }

/** Something that the foreman wants to do and may not do alone. The same everywhere in the app. */
export function Proposal({ of, place, next, inTalk = false }: Props) {
  const name = useName()
  const away = useStatus().is === "away"
  const can = useCan("proposals.confirm")
  const yes = useChange("proposals.confirm")
  const no = useChange("proposals.dismiss")
  const card = useRef<HTMLElement | null>(null)
  const height = useRef(0)
  const now = [yes.now, no.now].find(({ is }) => is !== "idle") ?? yes.now
  const settled = now.is === "done" ? (now.data as Output<"proposals.confirm"> | null) : null
  const state = settled?.state ?? of.state
  const pressed = now.is === "done"
  useEffect(() => {
    if (pressed) card.current?.focus({ preventScroll: true })
  }, [pressed])

  if (state !== "open") {
    const end = END[state]
    const says = (state === "failed" && (settled ?? of).note) || end.says
    if (inTalk)
      return (
        <p className="ask-settled">
          <b>{of.title}</b> {end.title}. {says}
        </p>
      )
    return (
      <article ref={card} className="ask ask-answered" tabIndex={-1} aria-label={`${end.title}: ${of.title}`} style={height.current ? { minHeight: height.current } : undefined}>
        <Head mark={end.done ? "done" : "canceled"} says={end.title} place={place} goal={null} />
        <h3>{of.title}</h3>
        <p className="ask-goes">{says}</p>
        {next && next.left > 0 ? <Buttons aside={<Button onPress={next.go}>{left(next.left)}</Button>}>{null}</Buttons> : null}
      </article>
    )
  }

  const send = (by: typeof yes | typeof no): void => {
    height.current = card.current?.offsetHeight ?? 0
    yes.again()
    no.again()
    void by.send({ proposal: of.id, seen: of.seen }, { says: "your answer" })
  }
  const busy = yes.busy || no.busy
  const why = now.is === "no" || now.is === "lost" ? wordsOf(now.why, name) : now.is === "unsure" ? NOT_SURE : null
  const off = away ? whileAway(name) : undefined
  const may = can === "yes" || can === "away"
  return (
    <article ref={card} className={inTalk ? "ask ask-in-talk" : "ask"} tabIndex={-1} aria-label={of.title} aria-busy={busy || undefined}>
      {inTalk ? null : <Head mark="waiting" says="Quin asks" place={place} goal={null} />}
      <h3>{of.title}</h3>
      {inTalk ? null : <p className="ask-why">Quin wants to do this and may not do it alone.</p>}
      {why ? (
        <p className="ask-news" role="alert">
          <b>{why.what}</b> {why.now}
        </p>
      ) : null}
      {of.text ? (
        <div className="ask-open">
          <h4>In these words</h4>
          <p className="ask-text">{of.text}</p>
        </div>
      ) : null}
      {of.detail && of.detail !== of.text ? (
        <div className="ask-open">
          <h4>What Quin says about it</h4>
          <p className="ask-text">{of.detail}</p>
        </div>
      ) : null}
      {may ? (
        <Buttons>
          <Button kind="answer" busy={yes.busy} off={off ?? (no.busy ? "Your no is on its way." : undefined)} onPress={() => send(yes)}>
            Yes, do this
          </Button>
          <Button busy={no.busy} off={off ?? (yes.busy ? "Your yes is on its way." : undefined)} onPress={() => send(no)}>
            Do not do this
          </Button>
        </Buttons>
      ) : null}
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : <p className="ask-goes">{off ?? (may ? ASK.noYes : "This waits for an owner.")}</p>}
    </article>
  )
}
