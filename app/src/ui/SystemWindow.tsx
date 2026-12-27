import type { ReactNode } from "react"
import { SAY } from "../words"
import { BrandMark } from "./BrandMark"
import { Button } from "./Button"
import { Facts, type Fact } from "./Facts"
import { Sheet } from "./Sheet"
import "../styles/window.css"

type Props = {
  open: boolean
  /** Where it asks: "this Mac", "this phone", "this browser". */
  place: string
  /** The question, in the exact words of the service. */
  title: string
  /** What happens, who asked, where, until when. Exactly what the service sent, word for word. */
  facts: readonly Fact[]
  /** The code that also stands at whoever asked from outside. Both have to be the same. */
  code?: string
  /** What the yes does: "Yes, put it live". */
  yes: string
  /** What stays when it is not done. "Not now" when nothing better can be said. */
  no?: string
  /** Something protects less after it. Then the button that keeps everything as it is stands out, and the yes does not. */
  weaker?: boolean
  onYes: () => void
  /** Also for closing it, Escape and a press beside it. None of them is ever a yes. */
  onNo: () => void
  children?: ReactNode
}

/**
 * Asks for a yes that only a person can give: going live, a key, less protection, rights for somebody. This is only how it
 * looks. That a person pressed has to be proven by the desktop app or a passkey, because a page can press its own buttons.
 */
export function SystemWindow({ open, place, title, facts, code, yes, no, weaker = false, onYes, onNo, children }: Props) {
  return (
    <Sheet open={open} onClose={onNo} side="center" label={title} className="system-window" urgent>
      <p className="system-from">
        <BrandMark />
        <span>Daychain on {place} asks you</span>
      </p>
      <div className="system-inside">
        <h2>{title}</h2>
        <Facts of={facts} />
        {code ? (
          <p className="system-code">
            <span>Only when this code stands there as well</span>
            <strong>{code}</strong>
          </p>
        ) : null}
        {children}
        <div className="buttons buttons-apart">
          {/* The focus is here: an Enter that was meant for something else changes nothing. */}
          <Button kind={weaker ? "main" : "plain"} onPress={onNo} first>
            {no ?? (weaker ? SAY.keepAsIs : SAY.notNow)}
          </Button>
          <Button kind={weaker ? "plain" : "answer"} onPress={onYes}>
            {yes}
          </Button>
        </div>
        <p className="system-only">{SAY.onlyYou}</p>
      </div>
    </Sheet>
  )
}
