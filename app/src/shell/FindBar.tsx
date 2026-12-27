import { IconChevronDown, IconChevronUp, IconX } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { call } from "../../../shell/ui/calls"
import { settleFocus } from "../focus"
import { native } from "../native"
import { Icon } from "../ui/Icon"

/** Finds a word in the window. A browser has this itself, so it is here for the desktop app only. */
export default function FindBar() {
  const [text, setText] = useState("")
  const [found, setFound] = useState(true)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const close = () => {
    native.set((state) => ({ ...state, finding: false }))
    settleFocus()
  }
  const go = async (back: boolean, what = text) => {
    if (!what) return setFound(true)
    const answer = await call("find_in_page", { text: what, back }).catch(() => ({ found: false }))
    setFound(answer.found)
  }
  return (
    <div
      className="find-bar"
      role="search"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        close()
      }}
    >
      <input
        ref={field}
        className="field"
        type="text"
        aria-label="Find in this window"
        placeholder="Find in this window"
        maxLength={200}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return
          event.preventDefault()
          void go(event.shiftKey)
        }}
      />
      <span className="settings-meta" role="status">
        {found ? "" : "Not here"}
      </span>
      <button type="button" className="icon-button" aria-label="The one before" title="The one before" disabled={!text} onClick={() => void go(true)}>
        <Icon of={IconChevronUp} />
      </button>
      <button type="button" className="icon-button" aria-label="The next one" title="The next one" disabled={!text} onClick={() => void go(false)}>
        <Icon of={IconChevronDown} />
      </button>
      <button type="button" className="icon-button" aria-label="Stop finding" title="Stop finding" onClick={close}>
        <Icon of={IconX} />
      </button>
    </div>
  )
}
