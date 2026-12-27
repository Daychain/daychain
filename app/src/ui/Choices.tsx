import type { KeyboardEvent, ReactNode } from "react"
import "../styles/choices.css"

/** The arrow keys of a group of which one is chosen: one stop for Tab, and the arrows go round. */
function arrows(event: KeyboardEvent<HTMLElement>): void {
  const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
  if (!by || !(event.target as HTMLElement).matches('[role="radio"]')) return
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)')]
  const next = all[(all.indexOf(event.target as HTMLElement) + by + all.length) % all.length]
  event.preventDefault()
  next?.focus()
  next?.click()
}

export type Choice<Id extends string> = {
  id: Id
  title: string
  /** What follows when it is chosen. */
  says?: ReactNode
  /** One word at its end, for example a `Tag` with "Advised". */
  tag?: ReactNode
  /** Shows below it while it is chosen, for example a field for "Something else". */
  inside?: ReactNode
}

type ChoicesProps = {
  label: string
  of: readonly Choice<string>[]
  value: string | null
  onChoose: (id: string) => void
  /** Puts 1, 2 and 3 in front, the keys that choose. The one who uses this listens for them. The last, open one gets none. */
  keys?: number
  /** Why nothing can be chosen now. It all stays readable. */
  off?: boolean
}

/** Answers of which one is chosen, each with what follows from it. */
export function Choices({ label, of, value, onChoose, keys = 0, off = false }: ChoicesProps) {
  const stop = of.some((choice) => choice.id === value) ? value : of[0]?.id
  return (
    <div className="choices" role="radiogroup" aria-label={label} aria-disabled={off || undefined} onKeyDown={arrows}>
      {of.map((choice, i) => {
        const chosen = choice.id === value
        return (
          <div key={choice.id} className="choice" data-chosen={chosen || undefined}>
            <button type="button" role="radio" aria-checked={chosen} tabIndex={choice.id === stop ? 0 : -1} disabled={off} onClick={() => onChoose(choice.id)}>
              {i < keys ? (
                <span className="choice-key" aria-hidden="true">
                  {i + 1}
                </span>
              ) : (
                <span className="choice-dot" />
              )}
              <span className="choice-words">
                <span className="choice-title">{choice.title}</span>
                {choice.says ? <span className="choice-says">{choice.says}</span> : null}
              </span>
              {choice.tag}
            </button>
            {chosen && choice.inside ? <div className="choice-inside">{choice.inside}</div> : null}
          </div>
        )
      })}
    </div>
  )
}

type Segment<Id extends string> = { id: Id; name: string; count?: number }

/** A few short words of which one is chosen: which part of a page shows, or a setting with few values. */
export function Segments<Id extends string>({ label, of, value, onChoose }: { label: string; of: readonly Segment<Id>[]; value: Id; onChoose: (id: Id) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={arrows}>
      {of.map((each) => (
        <button key={each.id} type="button" role="radio" className="segment" aria-checked={each.id === value} tabIndex={each.id === value ? 0 : -1} onClick={() => onChoose(each.id)}>
          {/* The space belongs to the name: without it a screen reader says "Waits4". */}
          {each.count ? `${each.name} ` : each.name}
          {each.count ? <span className="segment-count">{each.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

/** On or off, at once. Something that only counts after a second press is a tick in a form and not this. */
export function Switch({ label, on, onTurn, off = false }: { label: string; on: boolean; onTurn: (on: boolean) => void; off?: boolean }) {
  return (
    <button type="button" role="switch" className="switch" aria-label={label} aria-checked={on} disabled={off} onClick={() => onTurn(!on)}>
      <span />
    </button>
  )
}
