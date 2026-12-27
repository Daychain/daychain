import { useId, useLayoutEffect, useRef } from "react"
import { secretsIn } from "../../../engine/src/secrets"
import { SAY } from "../words"

type Props = {
  /** What to write. It is read out, and stands in the field while that is empty. */
  label: string
  value: string
  onChange: (text: string) => void
  /** Enter. Shift with Enter begins a new line. */
  onEnter: () => void
  autoFocus?: boolean
}

/** Whether an answer has something in it that looks like a key. The agents read answers, so such a one is never sent. */
export const hasSecret = (text: string): boolean => secretsIn(text).length > 0

/** Own words as an answer. Not `Writing`: that has a button of its own, and an answer has one button that says all of it. */
export function OwnWords({ label, value, onChange, onEnter, autoFocus }: Props) {
  const id = useId()
  const area = useRef<HTMLTextAreaElement | null>(null)
  const secret = hasSecret(value)
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${element.scrollHeight}px`
  }, [value])
  return (
    <div className="ask-own">
      <textarea
        ref={area}
        className="field"
        rows={2}
        maxLength={4_000}
        value={value}
        placeholder={label}
        aria-label={label}
        aria-invalid={secret || undefined}
        aria-describedby={secret ? id : undefined}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // While an input method is composing (Japanese, Chinese, Korean), Enter picks a word.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          onEnter()
        }}
      />
      {secret ? (
        <p id={id} className="field-wrong" role="alert">
          {SAY.looksLikeKey}
        </p>
      ) : null}
    </div>
  )
}
