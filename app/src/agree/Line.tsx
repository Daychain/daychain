import { IconMessageCircle, IconX } from "@tabler/icons-react"
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from "react"
import { IconButton } from "../ui/Button"

type Props = {
  /** What it is called for who hears it: "Point 3", "Read like this, 1". */
  name: string
  /** Its number. Left out: a line that is no point. */
  at?: number
  text: string
  /** Nobody can change it now. */
  off: boolean
  /** What is to know about it: "New", "Changed by you". */
  news?: string
  /** How it read before. */
  was?: string
  onChange: (text: string) => void
  onAway?: () => void
  onTalk?: () => void
}

/** One line of the list as a field. It grows with its words, and Enter goes on to the next one. */
export function Line({ name, at, text, off, news, was, onChange, onAway, onTalk }: Props) {
  const id = useId()
  const area = useRef<HTMLTextAreaElement | null>(null)
  const grow = (): void => {
    const element = area.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${element.scrollHeight}px`
  }
  useLayoutEffect(grow, [text])
  // The same words need more lines when the pane becomes narrow or the letters large.
  useEffect(() => {
    const element = area.current?.parentElement
    if (!element || typeof ResizeObserver === "undefined") return
    let width = element.clientWidth
    const watch = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      grow()
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // While an input method is composing (Japanese, Chinese, Korean), Enter picks a word.
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    const all = [...(event.currentTarget.closest(".ask")?.querySelectorAll<HTMLElement>("textarea, input") ?? [])]
    all[all.indexOf(event.currentTarget) + 1]?.focus()
  }
  return (
    <li className="agree-point" data-plain={at === undefined || undefined}>
      <span className="agree-at" aria-hidden="true">
        {at ?? "·"}
      </span>
      <div className="agree-words">
        <textarea ref={area} rows={1} aria-label={name} aria-describedby={news ? id : undefined} value={text} readOnly={off} onChange={(event) => onChange(event.target.value)} onKeyDown={keys} />
        {news ? (
          <p id={id} className="agree-was">
            <b>{news}</b>
            {was ? `. Before: “${was}”` : null}
          </p>
        ) : null}
      </div>
      {onTalk ? (
        <span className="agree-talk">
          <IconButton icon={IconMessageCircle} label={`Talk about ${name.charAt(0).toLowerCase()}${name.slice(1)}`} onPress={onTalk} />
        </span>
      ) : null}
      {off || !onAway ? null : <IconButton icon={IconX} label={`Take ${name.charAt(0).toLowerCase()}${name.slice(1)} away`} onPress={onAway} />}
    </li>
  )
}
