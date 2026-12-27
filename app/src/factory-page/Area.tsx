// Words that need more than a line, with what to write above them. They grow with what stands in them.

import { useEffect, useId, useRef, type ReactNode } from "react"
import { Long } from "../every/Words"
import "../styles/every.css"

type Props = { name: string; value: string; onChange: (value: string) => void; says?: ReactNode; placeholder?: string; first?: boolean; rows?: number; mono?: boolean }

export function Area({ name, value, onChange, says, placeholder, first = false, rows = 4, mono = false }: Props) {
  const id = useId()
  const box = useRef<HTMLDivElement | null>(null)
  // It was asked for by a press, so whoever pressed writes at once.
  useEffect(() => {
    if (first) box.current?.querySelector("textarea")?.focus()
  }, [first])
  return (
    <div className="how-area" ref={box} data-first={first ? "" : undefined}>
      <span className="field-name" aria-hidden="true">
        {name}
      </span>
      <Long label={name} value={value} onChange={(next = "") => onChange(next)} wrong={false} example={placeholder} rows={rows} mono={mono} says={says ? id : undefined} />
      {says ? (
        <p id={id} className="field-says">
          {says}
        </p>
      ) : null}
    </div>
  )
}
