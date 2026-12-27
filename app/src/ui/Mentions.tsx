import { useImperativeHandle, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react"
import { Popover, type Anchor } from "./Popover"

export type Mentioned = {
  id: string
  /** The name that is written into the text, after the sign. */
  name: string
  /** What it is, in a word or two: "makes things", "goal". */
  says?: string
  lead?: ReactNode
}

/** What is being written after an "@" at the place of the cursor, without the sign. Null when there is none. */
export function mentionAt(text: string, caret: number): string | null {
  const found = /(?:^|[\s(])@([\p{L}\p{N}._-]{0,40})$/u.exec(text.slice(0, caret))
  return found ? found[1]! : null
}

/** The field hands its keys here first. True means that the key was for the list. */
export type MentionKeys = { onKey: (event: KeyboardEvent) => boolean }

type Props = { ref: Ref<MentionKeys>; id: string; anchor: RefObject<Anchor | null>; of: readonly Mentioned[]; onPick: (one: Mentioned) => void; onClose: () => void; onAt: (id: string | null) => void }

/** Whom or what the text can name: people, colleagues, goals and files. The focus stays in the field, so writing goes on. */
export function Mentions({ ref, id, anchor, of, onPick, onClose, onAt }: Props) {
  const [at, setAt] = useState(0)
  const now = Math.min(at, of.length - 1)
  const go = (next: number) => {
    const to = (next + of.length) % of.length
    setAt(to)
    onAt(`${id}-${to}`)
  }
  useImperativeHandle(ref, () => ({
    onKey: (event) => {
      if (!of.length) return false
      if (event.key === "ArrowDown") go(now + 1)
      else if (event.key === "ArrowUp") go(now - 1)
      else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") onPick(of[now]!)
      else return false
      event.preventDefault()
      return true
    },
  }))
  return (
    <Popover anchor={anchor} open={of.length > 0} onClose={onClose} placement="top-start">
      <div id={id} className="menu" role="listbox" aria-label="Whom or what you mean">
        {of.map((one, i) => (
          <button
            key={one.id}
            id={`${id}-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            className="menu-item"
            aria-selected={i === now}
            // The field keeps the focus: a press here must not take it.
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={() => i !== now && go(i)}
            onClick={() => onPick(one)}
          >
            {one.lead}
            <span className="menu-label">{one.name}</span>
            {one.says ? <span className="menu-hint">{one.says}</span> : null}
          </button>
        ))}
      </div>
    </Popover>
  )
}
