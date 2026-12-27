import type { ReactNode } from "react"
import { STATES, type State } from "../states"

const ring = <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
const line = (d: string) => <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
const cross = line("M5.2 5.2l3.6 3.6M8.8 5.2 5.2 8.8")

// Each has a shape of its own, so the colour is never the only thing that tells two of them apart.
const SHAPE: Record<State, ReactNode> = {
  // Three squares that light up in turn. They stand still when motion is off.
  working: (
    <>
      <rect x="1" y="5.5" width="3" height="3" rx="0.5" />
      <rect x="5.5" y="5.5" width="3" height="3" rx="0.5" />
      <rect x="10" y="5.5" width="3" height="3" rx="0.5" />
    </>
  ),
  waiting: <circle cx="7" cy="7" r="3.75" fill="currentColor" />,
  stuck: (
    <>
      <path d="M7 1.9 12.6 11.6a.6.6 0 0 1-.5.9H1.9a.6.6 0 0 1-.5-.9z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      {line("M7 5.6v2.6")}
      <circle cx="7" cy="10.3" r="0.8" fill="currentColor" />
    </>
  ),
  done: (
    <>
      <circle cx="7" cy="7" r="6" fill="currentColor" />
      <path d="m4.4 7.2 1.8 1.8 3.4-3.7" fill="none" stroke="var(--panel)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  wrong: (
    <>
      {ring}
      {cross}
    </>
  ),
  // Done, but hollow.
  unproven: (
    <>
      {ring}
      {line("m4.6 7.2 1.7 1.7 3.1-3.4")}
    </>
  ),
  // An eye.
  watching: (
    <>
      {line("M1.2 7S3.2 3.4 7 3.4 12.8 7 12.8 7 10.8 10.6 7 10.6 1.2 7 1.2 7Z")}
      <circle cx="7" cy="7" r="1.7" fill="currentColor" />
    </>
  ),
  paused: (
    <>
      {ring}
      {line("M5.6 5.2v3.6M8.4 5.2v3.6")}
    </>
  ),
  away: (
    <>
      <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.2 1.92" />
      {cross}
    </>
  ),
  // A lock.
  out: (
    <>
      <rect x="2.75" y="6.25" width="8.5" height="6" rx="1.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {line("M4.75 6V4.5a2.25 2.25 0 0 1 4.5 0V6")}
    </>
  ),
  blocked: (
    <>
      {ring}
      <circle cx="7" cy="7" r="1.75" fill="currentColor" />
    </>
  ),
  todo: ring,
  in_progress: (
    <>
      {ring}
      <path d="M7 4.25a2.75 2.75 0 0 0 0 5.5z" fill="currentColor" />
    </>
  ),
  in_review: (
    <>
      {ring}
      <path d="M7 7V4.25A2.75 2.75 0 1 1 4.25 7z" fill="currentColor" />
    </>
  ),
  canceled: (
    <>
      {ring}
      {line("m4.6 9.4 4.8-4.8")}
    </>
  ),
  idle: <circle cx="7" cy="7" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  read: line("M1.4 7.4l2.6 2.6 5-5.6M6.6 9.4l.6.6 5-5.6"),
}

/** How something is. Drawn once here and used wherever a state shows. `quiet` when the word stands beside it. */
export function StateMark({ of, quiet = false }: { of: State; quiet?: boolean }) {
  return (
    <svg className={`mark mark-${of}`} viewBox="0 0 14 14" role={quiet ? undefined : "img"} aria-label={quiet ? undefined : STATES[of].word} aria-hidden={quiet || undefined}>
      {SHAPE[of]}
    </svg>
  )
}

/** The mark with its word beside it. `says` is for a word that fits better here: "Tried in a browser". */
export function StateWord({ of, says }: { of: State; says?: string }) {
  return (
    <span className="state-word">
      <StateMark of={of} quiet />
      <span title={STATES[of].means}>{says ?? STATES[of].word}</span>
    </span>
  )
}
