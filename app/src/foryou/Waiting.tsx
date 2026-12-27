// What waits for you: the list at the left and the question at the right. In a narrow room it is the one column of Home.

import { useEffect, useMemo, useRef, useState } from "react"
import { Approval } from "../ask/Approval"
import { forget, givenOf, keyOf } from "../ask/given"
import { lineOf } from "../ask/line"
import { after, standing } from "../ask/order"
import { Proposal } from "../ask/Proposal"
import { Question } from "../ask/Question"
import { Request } from "../ask/Request"
import { Waits } from "../ask/Waits"
import type { Thing, Waiting as Waits_ } from "../ask/waiting"
import { FactoryContext } from "../here"
import { useAfter } from "../home/read"
import { own } from "../store"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { WAYS } from "../wish/open"
import { Missing } from "./Timeline"

/** How long all factories may take before what is there is shown. */
const PATIENT_MS = 800

type Props = {
  /** From `useWaiting`. The number of this part comes from the same. */
  of: Waits_
  /** What a factory is called. */
  nameOf: (thing: { factory: Thing["factory"] }) => string
  /** Room for the list and the question beside each other. */
  wide: boolean
  onAlone: () => void
}

export function Waiting({ of, nameOf, wide, onAlone }: Props) {
  const patient = useAfter(PATIENT_MS)
  // Once something was shown it stays: a factory that comes later must not take the page away again.
  const began = useRef(false)
  if (patient || of.unknown.every(({ why }) => why !== null)) began.current = true
  // The one that you answered last is still in front of you when nothing waits any more, until you leave the page.
  const had = useRef(false)
  if (of.things.length) had.current = true

  if (!began.current) return <Loading shape="list" what="What waits for you" />
  if (had.current) return wide ? <Beside of={of} nameOf={nameOf} /> : <Waits of={of} ways={WAYS} />
  const missing = <Unknowns of={of} nameOf={nameOf} />
  if (of.unknown.length) return of.unknown.some(({ why }) => why) ? missing : <Loading shape="list" what="What waits for you" />
  return (
    <Empty title="Nothing waits for you" act={<Button onPress={onAlone}>See what was decided without you</Button>}>
      What is yours to say stands here: promises to your customers, money, law, data, and going live. The team decides the rest.
    </Empty>
  )
}

function Unknowns({ of, nameOf }: Pick<Props, "of" | "nameOf">) {
  return of.unknown.map(({ factory, why }) => (why ? <Missing key={factory.id} of={{ factory, name: nameOf({ factory }), why, heard: null }} waits /> : null))
}

function Beside({ of, nameOf }: Pick<Props, "of" | "nameOf">) {
  const [open, setOpen] = useState<string | null>(null)
  const [moved, setMoved] = useState(false)
  const held = useRef<string[]>([])
  const known = useRef(new Map<string, Thing>())
  for (const thing of of.things) known.current.set(thing.key, thing)
  const waits = useMemo(() => new Set(of.things.map(({ key }) => key)), [of.things])

  const shown = open ?? of.things[0]?.key ?? null
  // The one in full keeps its place whatever became of it, so nothing moves under the hand.
  const order = standing(held.current, of.things.map(({ key }) => key), (key) => key === shown && known.current.has(key))
  held.current = order
  // From now on it is this one, also when a more pressing one comes in above it.
  useEffect(() => {
    if (open === null && shown !== null) setOpen(shown)
  }, [open, shown])

  const go = (key: string): void => {
    const before = shown === null || shown === key ? undefined : known.current.get(shown)
    if (before?.kind === "question" && ["saved", "gone"].includes(own(givenOf(before.factory).get(), keyOf(before.question))?.is ?? "")) forget(before.factory, before.question)
    setMoved(true)
    setOpen(key)
  }
  const thing = shown === null ? undefined : known.current.get(shown)
  const next = shown === null ? null : after(order, shown, waits)
  const left = of.things.filter(({ key }) => key !== shown).length
  return (
    <div className="foryou-beside">
      <div className="foryou-list">
        <RowList label="Waits for you">
          {order.map((key) => {
            const each = known.current.get(key)!
            const { title, says } = lineOf(each)
            return <Row key={key} lead={<StateMark of={waits.has(key) ? "waiting" : "done"} />} title={title} says={says} selected={key === shown} onOpen={() => go(key)} />
          })}
        </RowList>
        <Unknowns of={of} nameOf={nameOf} />
      </div>
      {thing ? (
        <FactoryContext value={thing.factory}>
          <One key={thing.key} of={thing} over={!waits.has(thing.key)} focus={moved} next={next === null ? undefined : { left, go: () => go(next) }} />
        </FactoryContext>
      ) : null}
    </div>
  )
}

function One({ of, over, focus, next }: { of: Thing; over: boolean; focus: boolean; next?: { left: number; go: () => void } }) {
  const place = of.place || undefined
  if (of.kind === "question") return <Question of={of.question} place={place} ways={WAYS} focus={focus} next={next} />
  if (of.kind === "request") return <Request of={of.ask} place={place} next={next} />
  if (of.kind === "proposal") return <Proposal of={of.proposal} place={place} next={next} />
  return <Approval of={of.approval} project={of.project} place={place} over={over} next={next} />
}
