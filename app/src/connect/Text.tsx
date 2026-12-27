// More than one line to write in, with the same name above and the same words below as a field of one line.

import { useId, type ReactNode } from "react"
import "../styles/choices.css"

type Props = { label: string; value: string; onChange: (value: string) => void; rows?: number; example?: string; says?: ReactNode; wrong?: ReactNode; /** Addresses are not spelled like words. */ plain?: boolean; first?: boolean }

export function Text({ label, value, onChange, rows = 3, example, says, wrong, plain = false, first }: Props) {
  const id = useId()
  const below = wrong ?? says
  return (
    <div className="field-line">
      <label htmlFor={id} className="field-name">
        {label}
      </label>
      <textarea id={id} className="field" rows={rows} value={value} placeholder={example} spellCheck={!plain} autoComplete="off" aria-invalid={wrong ? true : undefined} aria-describedby={below ? `${id}-says` : undefined} data-first={first ? "" : undefined} onChange={(event) => onChange(event.target.value)} />
      {below ? (
        <p id={`${id}-says`} className={wrong ? "field-wrong" : "field-says"} role={wrong ? "alert" : undefined}>
          {below}
        </p>
      ) : null}
    </div>
  )
}
