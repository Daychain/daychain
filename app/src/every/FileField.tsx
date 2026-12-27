// A file from this device. It goes to the factory as soon as it is chosen, and the form only holds which one it is.

import { IconPaperclip, IconX } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { useCalls, useCan, wordsOf } from "../calls"
import { problem } from "../calls/line"
import { useSeat } from "../shell/seat"
import { Button, IconButton } from "../ui/Button"

/** What the files were called here. The factory only gives an id, and a form that is opened once more still has that. */
const names = new Map<string, string>()

type Props = { label: string; of: "project" | "handover"; many: boolean; value: string | string[] | undefined; onChange: (value: string | string[] | undefined) => void }

export function FileField({ label, of, many, value, onChange }: Props) {
  const calls = useCalls()
  const can = useCan("files.send")
  const { name } = useSeat()
  const picker = useRef<HTMLInputElement | null>(null)
  const stop = useRef<AbortController | null>(null)
  const [state, setState] = useState<{ sending: string | null; why: string | null }>({ sending: null, why: null })
  useEffect(() => () => stop.current?.abort(), [])
  const given = value === undefined ? [] : [value].flat()

  async function send(file: File): Promise<void> {
    stop.current = new AbortController()
    const { signal } = stop.current
    setState({ sending: file.name, why: null })
    const answer = await calls.bring({ name: file.name, for: of }, file, signal)
    if (signal.aborted) return
    if (answer.got !== "data") {
      const why = wordsOf(answer.got === "problem" ? answer.problem : problem("away", ""), name)
      return setState({ sending: null, why: `${why.what} ${why.now}`.trim() })
    }
    const { file: id } = answer.data as { file: string }
    names.set(id, file.name)
    setState({ sending: null, why: null })
    onChange(many ? [...given, id] : id)
  }

  if (can === "no") return <p className="field-says">The factory cannot take files yet.</p>
  return (
    <>
      {given.map((id) => (
        <span key={id} className="every-file">
          <span className="truncate">{names.get(id) ?? "A file you sent"}</span>
          <IconButton icon={IconX} label={`Take away ${names.get(id) ?? "the file"}`} onPress={() => onChange(many && given.length > 1 ? given.filter((each) => each !== id) : undefined)} />
        </span>
      ))}
      <input ref={picker} type="file" hidden tabIndex={-1} aria-hidden="true" onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (file) void send(file)
      }} />
      {given.length && !many ? null : (
        <span>
          <Button icon={IconPaperclip} busy={state.sending !== null} onPress={() => picker.current?.click()}>
            {state.sending ? `Sending ${state.sending}` : `Choose ${many && given.length ? "one more" : "a file"}…`}
          </Button>
          <span className="sr-only">{label}</span>
        </span>
      )}
      {state.why ? <p className="field-wrong" role="alert">{state.why}</p> : null}
    </>
  )
}
