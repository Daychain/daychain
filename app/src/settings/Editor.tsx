// Below a row: a place to write what does not fit into it, or to read it when it cannot be changed here.

import { useState } from "react"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { linesOf, typedLines, whole, withLines } from "./shows"
import type { Setting } from "./map"

type Props = { entry: Setting; value: unknown; busy: boolean; onSave: (value: unknown) => void; onClose: () => void }

export function Editor({ entry, value, busy, onSave, onClose }: Props) {
  const { holds, title } = entry
  const lines = holds.is === "list" || (holds.is === "command" && Array.isArray(value))
  const [text, setText] = useState(value === null || value === undefined ? "" : whole(value))
  const save = (): void => {
    if (lines) return onSave(withLines(value, typedLines(text)))
    onSave(text.trim() || null)
  }
  const empty = !lines && !text.trim() && !("none" in holds && holds.none)
  const long = lines || (holds.is === "text" && (!!holds.long || text.includes("\n") || text.length > 90))
  return (
    <div className="set-editor">
      {long ? (
        <label>
          <span className="field-name">{lines ? "One on each line" : title}</span>
          <textarea className="field" autoFocus rows={Math.min(14, Math.max(3, text.split("\n").length + 1))} value={text} spellCheck={!lines} onChange={(event) => setText(event.target.value)} />
        </label>
      ) : (
        <Field label={title} value={text} onChange={setText} onEnter={save} />
      )}
      <Buttons>
        <Button onPress={save} busy={busy} off={empty ? "Something has to stand there." : undefined}>
          Save
        </Button>
        <Button kind="bare" onPress={onClose}>
          Never mind
        </Button>
      </Buttons>
    </div>
  )
}

/** The whole of a value that is only read here. */
export function Whole({ title, value }: { title: string; value: unknown }) {
  const text = linesOf(value)?.join("\n") ?? whole(value)
  return (
    <div className="set-editor">
      <pre className="set-whole" tabIndex={0} aria-label={title}>
        {text}
      </pre>
    </div>
  )
}
