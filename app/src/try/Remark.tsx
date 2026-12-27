import { NeedsYes } from "../ask/NeedsYes"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import type { Ask, Said } from "../calls"
import type { ReactNode } from "react"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { SAY } from "../words"
import type { Place } from "./place"
import type { Whom } from "./send"
import "../styles/ask.css"

type Props = {
  /** Null: nobody pointed at a place yet. */
  place: Place | null
  /** A phone, where nobody has arrow keys. */
  small: boolean
  words: string
  onWords: (words: string) => void
  ways: readonly Whom[]
  says: Record<Whom, string>
  whom: Whom
  onWhom: (whom: Whom) => void
  off: string | undefined
  busy: boolean
  news: Said | null
  asks: Ask | null
  told: ReactNode
  onSend: () => void
  onNever: () => void
}

const NAMES: Record<Whom, string> = { goal: "This goal", improvements: "For later" }

/** What is not right at the place that was pointed at, in the person's own words. */
export function Remark({ place, small, words, onWords, ways, says, whom, onWhom, off, busy, news, asks, told, onSend, onNever }: Props) {
  if (!place)
    return (
      <div className="try-remark" role="status">
        <h3>Point at what is not right</h3>
        <p>Press on the place.{small ? "" : " With the keyboard, the arrow keys move the pin and Enter sets it."}</p>
      </div>
    )
  const why = off ?? (!words.trim() ? "Say in a few words what is not right." : hasSecret(words) ? SAY.looksLikeKey : undefined)
  const send = (): void => void (!why && !busy && onSend())
  return (
    <section className="try-remark" aria-label="What is not right here?">
      <h3>What is not right here?</h3>
      <OwnWords label="Say what you see, and what you expected" value={words} onChange={onWords} onEnter={send} autoFocus />
      {ways.length > 1 ? (
        <div className="try-whom">
          <Segments label="Where it goes" of={ways.map((id) => ({ id, name: NAMES[id] }))} value={whom} onChoose={onWhom} />
          <p>{says[whom]}</p>
        </div>
      ) : (
        <p className="try-quiet">{says[whom]}</p>
      )}
      {news ? (
        <p className="ask-news" role="alert">
          <b>{news.what}</b> {news.now}
        </p>
      ) : null}
      {told}
      {asks ? <NeedsYes ask={asks} /> : null}
      <Buttons>
        <Button kind="main" off={why} busy={busy} onPress={send}>
          {whom === "goal" ? "Send to the team" : "Note it for later"}
        </Button>
        <Button kind="bare" onPress={onNever}>
          Never mind
        </Button>
      </Buttons>
      <p className="try-quiet">
        {place.on === "product" ? "They get your words and where in the window you pointed, nothing else. Is it not the first page? Then say how you got there." : "They get your words, which picture it is, and the place on it. Nothing else."}
      </p>
    </section>
  )
}
