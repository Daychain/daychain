import { useId, type ReactNode } from "react"
import { Icon, type TablerIcon } from "./Icon"
import "../styles/choices.css"

type Props = {
  /** What to write in it. It stays readable while something stands in the field. */
  label: string
  /** The label is not drawn, because what is around it says it. A screen reader still says it. */
  bare?: boolean
  value: string
  onChange: (value: string) => void
  /** An example, never the only place of something that a person has to know. */
  example?: string
  icon?: TablerIcon
  /** A quiet sentence below it. */
  says?: ReactNode
  /** What is not right with what stands there, and how it would be. It takes the place of `says`. */
  wrong?: ReactNode
  type?: "text" | "search" | "email" | "url" | "number"
  onEnter?: () => void
  off?: boolean
  first?: boolean
}

/** One line to write in. A key or a password is never typed in the app: that is a window of the vault. */
export function Field({ label, bare = false, value, onChange, example, icon, says, wrong, type = "text", onEnter, off = false, first }: Props) {
  const id = useId()
  const below = wrong ?? says
  return (
    <div className="field-line">
      <label htmlFor={id} className={bare ? "sr-only" : "field-name"}>
        {label}
      </label>
      <span className={icon ? "field-box field-has-icon" : "field-box"}>
        {icon ? <Icon of={icon} /> : null}
        <input
          id={id}
          className="field"
          type={type}
          value={value}
          placeholder={example}
          disabled={off}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={below ? `${id}-says` : undefined}
          data-first={first ? "" : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && onEnter?.()}
        />
      </span>
      {below ? (
        <p id={`${id}-says`} className={wrong ? "field-wrong" : "field-says"} role={wrong ? "alert" : undefined}>
          {below}
        </p>
      ) : null}
    </div>
  )
}
