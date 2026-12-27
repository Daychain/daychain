import { useEffect, useRef, useState } from "react"
import { useCalls, useCan, useChange, useRead, useStatus, wordsOf, type Ask } from "../calls"
import { useApp } from "../here"
import { useWayToYes } from "../native/way"
import type { State } from "../states"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { When } from "../ui/When"
import { useName } from "./name"
import { Head } from "./Head"
import { ASK, left, whileAway, whoAsked } from "./words"
import "../styles/ask.css"

/** Exactly what would happen, for whom and until when: the words of the service and not of who asked. */
export function factsOf(ask: Ask, who: string): Fact[] {
  return [
    ["What happens", ask.does.length > 1 ? <ul>{ask.does.map((each, i) => <li key={i}>{each}</li>)}</ul> : (ask.does[0] ?? ask.operation)],
    ...(ask.costs ? [["What it costs", ask.costs] as const] : []),
    ["Asked by", who],
    ["Counts until", <When at={ask.ends} withTime />],
  ]
}

/** What came of a request, in the words for whoever looks at it. */
export function endOf(ask: Ask, me?: string): { mark: State; title: string; says: string } | null {
  const by = ask.settledBy && ask.settledBy.id === me ? "You" : ask.settledBy?.name
  switch (ask.state) {
    case "open":
      return null
    case "yes":
      return {
        mark: ask.carried === "failed" || ask.carried === "unknown" ? "wrong" : "done",
        title: `${by ?? "Somebody"} said yes`,
        says: { running: "It is being done now.", done: "It was done.", failed: "It did not work. Nothing more happens by itself.", unknown: "Nobody can say whether it was done. Look at how things stand." }[ask.carried ?? "running"] ?? "",
      }
    case "no":
      return { mark: "canceled", title: by ? `${by} said no` : "The answer was no", says: "Nothing happened." }
    case "ended":
      return { mark: "canceled", title: "Nobody said yes in time", says: `Nothing happened. ${ASK.noYes}` }
    case "stale":
      return { mark: "canceled", title: "Things changed before somebody said yes", says: "Nothing happened. It has to be asked again." }
    default:
      return { mark: "canceled", title: "The request was taken back", says: "Nothing happened." }
  }
}

/** Where a request of your own came from. */
const FROM: Partial<Record<Ask["by"]["through"], string>> = { app: "in the app on another device", browser: "in a browser", command: "in a terminal" }

type Props = { of: Ask; place?: string; next?: { left: number; go: () => void } }

/** Something that a program of somebody asks for and only a person can allow, or that you asked for at another place. Nothing has happened yet. */
export function Request({ of, place, next }: Props) {
  const name = useName()
  const away = useStatus().is === "away"
  const got = useRead("asks.get", { ask: of.id })
  const can = useCan("asks.settle")
  const no = useChange("asks.settle")
  const ask = got.data ?? of
  const card = useRef<HTMLElement | null>(null)
  const [height, setHeight] = useState(0)
  const { button, more, here } = useWayToYes(ask)
  const me = useApp((state) => state.me?.user.id)
  const end = endOf(no.now.is === "done" ? no.now.data : ask, me)
  const over = end !== null
  useEffect(() => {
    if (over && (document.activeElement === null || document.activeElement === document.body)) card.current?.focus({ preventScroll: true })
  }, [over])

  const own = ask.by.kind === "person"
  // The window that asked for it can be gone, and then the next one shows it here.
  const asked = useCalls().askedHere(ask.id)
  const who = own ? (asked ? "You, in this app" : `You, ${FROM[ask.by.through] ?? "at another place"}`) : whoAsked(ask)
  const title = own ? "Do you say yes to this?" : `May ${ask.by.name} do this?`
  if (end)
    return (
      <article ref={card} className="ask ask-answered" tabIndex={-1} aria-label={end.title} style={height ? { minHeight: height } : undefined}>
        <Head mark={end.mark} says={end.title} place={place} goal={null} />
        <h3>{ask.does[0] ?? title}</h3>
        {ask.does.length > 1 ? <p className="ask-mine">{ask.does.slice(1).join("\n")}</p> : null}
        <p className="ask-goes">{end.says}</p>
        {next && next.left > 0 ? <Buttons aside={<Button onPress={next.go}>{left(next.left)}</Button>}>{null}</Buttons> : null}
      </article>
    )
  const why = no.now.is === "no" || no.now.is === "lost" ? wordsOf(no.now.why, name) : null
  return (
    <article ref={card} className="ask" aria-label={title}>
      <Head mark="waiting" says={own ? (asked ? "Waits for your yes" : "Asked with your sign-in") : "A program asks"} place={place} goal={null} />
      <h3>{title}</h3>
      <p className="ask-why">{own && asked ? "You asked for this here, and did not say yes to it yet. Nothing has happened." : own ? "Somebody who is signed in as you asked for this at another place. If that was not you, say no and sign that device out." : "A program can only ask for this. Nothing happens until a person says yes."}</p>
      {why ? (
        <p className="ask-news" role="alert">
          <b>{why.what}</b> {why.now}
        </p>
      ) : null}
      <div className="ask-facts">
        <Facts of={factsOf(ask, who)} />
        {here && !own ? null : (
          <p className="ask-code">
            <span>Only when this code stands there as well</span>
            <strong>{ask.code}</strong>
          </p>
        )}
      </div>
      {ask.words ? (
        <div className="ask-open">
          <h4>What {ask.by.name} says about it</h4>
          <p className="ask-text">{ask.words}</p>
        </div>
      ) : null}
      <Buttons>
        {button}
        {can === "yes" || can === "away" ? (
          <Button
            off={away ? whileAway(name) : undefined}
            busy={no.busy}
            onPress={() => {
              setHeight(card.current?.offsetHeight ?? 0)
              void no.send({ ask: ask.id, seen: ask.seen, yes: false }, { says: "your no" })
            }}
          >
            Say no
          </Button>
        ) : null}
      </Buttons>
      {more}
      <p className="ask-goes">{no.now.is === "unsure" ? "We do not know yet if your no arrived. Nothing happens without a yes." : ASK.noYes}</p>
      <Fold>
        <Facts of={[["Asked", <When at={ask.made} withTime />], ["Number", ask.id], ["What would be called", ask.operation]]} />
      </Fold>
    </article>
  )
}
