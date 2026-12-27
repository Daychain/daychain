import { IconRefresh, IconX } from "@tabler/icons-react"
import type { ReactNode } from "react"
import type { Millis } from "@protocol"
import { copy } from "../actions"
import { dayLabel, useNow } from "../format"
import type { State } from "../states"
import { SAY } from "../words"
import { Button, IconButton } from "./Button"
import { StateMark } from "./StateMark"
import { When } from "./When"
import "../styles/places.css"

/** Something that takes the trouble away. One, and it says what happens. */
type Fix = { name: string; run: () => void }

type CardProps = {
  /** What does not work, in a few words: "The goals could not be read". */
  title: string
  /** Never leave one of the three away. When there is nothing to do for a person, `you` says so. */
  works: ReactNode
  we: ReactNode
  you: ReactNode
  /** Without it the button is "Try again now". */
  fix?: Fix
  onRetry?: () => void
  /** What a technician wants to see. It is never shown, only copied. */
  details?: string
  mark?: State
  /** Inside a page that still shows other things, instead of alone in the middle. */
  inside?: boolean
}

/** A part of the app that does not work: what still works, what we do, what you can do, and one button. */
export function TroubleCard({ title, works, we, you, fix, onRetry, details, mark = "away", inside = false }: CardProps) {
  return (
    <div className={inside ? "alone alone-inside" : "alone"} role="alert">
      <StateMark of={mark} quiet />
      <h2>{title}</h2>
      <dl>
        <dt>{SAY.stillWorks}</dt>
        <dd>{works}</dd>
        <dt>{SAY.weDo}</dt>
        <dd>{we}</dd>
        <dt>{SAY.youCan}</dt>
        <dd>{you}</dd>
      </dl>
      <div className="buttons">
        {fix ? (
          <Button onPress={fix.run}>{fix.name}</Button>
        ) : onRetry ? (
          <Button icon={IconRefresh} onPress={onRetry}>
            {SAY.tryAgain}
          </Button>
        ) : null}
        {details ? (
          <Button kind="bare" onPress={() => void copy(details, "The details")}>
            {SAY.copyDetails}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

type LineProps = {
  mark: State
  /** What is the matter, in a few words. */
  title: string
  /** What it means for the person, in one or two sentences. */
  says: ReactNode
  fix?: Fix
  /** Without it the line stays until the trouble is over. */
  onClose?: () => void
  /** Customers are touched by it, so a screen reader says it at once. */
  urgent?: boolean
}

/** The one line under the top bar, for something that touches the whole window. Never two, and not on the page that it leads to. */
export function WindowLine({ mark, title, says, fix, onClose, urgent = false }: LineProps) {
  return (
    <div className="window-line" role={urgent ? "alert" : "status"}>
      <StateMark of={mark} quiet />
      <p>
        <b>{title}.</b> {says}
      </p>
      {fix ? <Button onPress={fix.run}>{fix.name}</Button> : null}
      {onClose ? <IconButton icon={IconX} label={SAY.close} onPress={onClose} /> : null}
    </div>
  )
}

/** Above things of a factory that does not answer: they can be read, and this says how old they are. */
export function LastHeard({ at }: { at: Millis }) {
  const today = dayLabel(at, useNow()) === "Today"
  return (
    <p className="last-heard">
      <StateMark of="away" quiet />
      <span>
        What we last heard{today ? ", at " : ": "}
        <When at={at} withTime />
      </span>
    </p>
  )
}
