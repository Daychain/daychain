import { useEffect, useMemo, useRef, useState } from "react"
import { callsOf, wordsOf } from "../calls"
import { FactoryContext, useFactory } from "../here"
import { own } from "../store"
import { say, ui, useUi, type UiState } from "../ui"
import { Button } from "../ui/Button"
import { Loading } from "../ui/Loading"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { SAY } from "../words"
import { Approval } from "./Approval"
import { forget, givenOf, isAbout, keyOf } from "./given"
import { lineOf } from "./line"
import { useName } from "./name"
import { after, standing } from "./order"
import { Proposal } from "./Proposal"
import { Question } from "./Question"
import { Request } from "./Request"
import type { Thing, Unknown, Waiting } from "./waiting"
import type { Ways } from "./ways"
import "../styles/ask.css"

type Props = {
  /** From `useWaiting`. The number beside it comes from the same. */
  of: Waiting
  ways?: Ways
}

/** How long the lists of all factories may take before those that are there are shown. */
const PATIENT_MS = 800

const givenHere = (thing: Thing) => (thing.kind === "question" ? own(givenOf(thing.factory).get(), keyOf(thing.question)) : undefined)

/**
 * Everything that waits for you. One stands in full, the others are one line each. A press on a line opens it in its place
 * and folds the one before. An answered one stays, with what became of it, until you go on to the next.
 */
export function Waits({ of, ways }: Props) {
  const around = useFactory()
  const [open, setOpen] = useState<string | null>(null)
  const [moved, setMoved] = useState(false)
  // Several lists come one after the other. What is read first would stand first, so there is a short wait for the others.
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENT_MS)
    return () => clearTimeout(timer)
  }, [])
  const began = useRef(false)
  if (late || of.unknown.every(({ why }) => why !== null)) began.current = true
  const held = useRef<string[]>([])
  const known = useRef(new Map<string, Thing>())
  for (const thing of of.things) known.current.set(thing.key, thing)

  const waits = useMemo(() => new Set(of.things.map(({ key }) => key)), [of.things])
  const first = held.current.find((key) => waits.has(key)) ?? of.things[0]?.key ?? null
  const shown = open ?? first
  // The one in full stays for as long as it is the one in full, whatever became of it. The view decides what it shows.
  const order = standing(held.current, of.things.map(({ key }) => key), (key) => key === shown && known.current.has(key))
  if (began.current) held.current = order
  // From now on it is this one, also when another one is the first.
  if (began.current && open === null && shown !== null) setOpen(shown)

  const go = (key: string | null): void => {
    const before = shown === null ? undefined : known.current.get(shown)
    if (before?.kind === "question" && ["saved", "gone"].includes(givenHere(before)?.is ?? "")) forget(before.factory, before.question)
    setMoved(true)
    setOpen(key)
  }

  // A message or a link was about this one.
  const pointed = useUi((state) => state.pointed)
  const meant = pointed === null ? undefined : of.things.find((thing) => isMeant(thing, pointed))?.key
  // All of it is known, and it is not there.
  const over = pointed !== null && meant === undefined && began.current && !of.unknown.some(({ factory }) => factory.id === pointed.factory)
  useEffect(() => {
    if (meant === undefined && !over) return
    ui.set((state) => ({ ...state, pointed: null }))
    if (meant !== undefined) go(meant)
    else say("That one does not wait any more")
  }, [meant, over])

  if (!began.current) return <Loading shape="list" what="What waits for you" />
  const at = shown === null ? -1 : order.indexOf(shown)
  const rows = (keys: readonly string[], label: string) =>
    keys.length ? (
      <RowList label={label}>
        {keys.map((key) => {
          const thing = known.current.get(key)!
          const { title, says } = lineOf(thing)
          return <Row key={key} lead={<StateMark of="waiting" />} title={title} says={says} end={thing.since === null ? undefined : <When at={thing.since} />} onOpen={() => go(key)} />
        })}
      </RowList>
    ) : null

  const thing = shown === null ? undefined : known.current.get(shown)
  const next = shown === null ? null : after(order, shown, waits)
  const left = of.things.filter(({ key }) => key !== shown).length
  // The factory you are in has its own line under the top bar. It is told here only when nothing else is there of it.
  const unknown = of.unknown.filter(({ factory, why }) => why !== null && !(factory === around && why.code === "away" && of.things.some((each) => each.factory === factory)))
  const on = next === null ? undefined : { left, go: () => go(next) }
  return (
    <div className="waits">
      {rows(order.slice(0, Math.max(0, at)), "Waits for you as well")}
      {thing ? (
        <FactoryContext value={thing.factory}>
          <One key={thing.key} of={thing} over={!waits.has(thing.key)} ways={ways} focus={moved} next={on} />
        </FactoryContext>
      ) : null}
      {rows(order.slice(at + 1), "Waits for you as well")}
      {/* After the list: a line that goes out while you write must not push what you write away. */}
      {unknown.map((each) => (
        <FactoryContext key={each.factory.id} value={each.factory}>
          <NotKnown of={each} />
        </FactoryContext>
      ))}
    </div>
  )
}

/** Two factories, or two projects of one, can each have a question 5. */
function isMeant(thing: Thing, { factory, in: project, id }: NonNullable<UiState["pointed"]>): boolean {
  if (thing.factory.id !== factory) return false
  if (thing.kind === "question") return isAbout(thing.question, id) && (project === null || thing.question.project === project)
  return id === (thing.kind === "request" ? thing.ask.id : thing.kind === "proposal" ? thing.proposal.id : thing.approval.digest)
}

type OneProps = { of: Thing; over: boolean; ways?: Ways; focus: boolean; next?: { left: number; go: () => void } }
function One({ of, over, ways, focus, next }: OneProps) {
  const place = of.place || undefined
  if (of.kind === "question") return <Question of={of.question} place={place} ways={ways} focus={focus} next={next} />
  if (of.kind === "request") return <Request of={of.ask} place={place} next={next} />
  if (of.kind === "proposal") return <Proposal of={of.proposal} place={place} next={next} />
  return <Approval of={of.approval} project={of.project} place={place} over={over} next={next} />
}

/** A factory of which it is not known what waits there. It never looks as if nothing did. */
function NotKnown({ of: { factory, why } }: { of: Unknown }) {
  const name = useName()
  const away = why?.code === "away"
  const said = why ? wordsOf(why, name) : null
  return (
    <p className="ask-unknown" role="status">
      <StateMark of="away" quiet />
      <span>
        <b>{away ? `${name} does not answer.` : `We could not read what waits at ${name}.`}</b> {away ? "Something may wait there. You see it as soon as it answers again." : `${said?.what ?? ""} ${said?.now ?? ""}`.trim()}
      </span>
      <Button kind="bare" onPress={() => callsOf(factory).tryNow()}>
        {SAY.tryAgain}
      </Button>
    </p>
  )
}
