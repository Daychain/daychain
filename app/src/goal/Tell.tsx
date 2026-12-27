import type { Id } from "@protocol"
import { useTabDraft } from "../remember"
import { say } from "../ui"
import { Writing } from "../ui/Writing"
import { Outcome } from "./Reading"
import { useDoing } from "./use"

/** Something to say to a colleague while it works. It cannot be said to one who does not. */
export function Tell({ project, to, attempt, keep, onSent }: { project: Id; to: { name: string }; attempt: number; keep: string; onSent?: () => void }) {
  const [text, setText] = useTabDraft(keep)
  const tell = useDoing("agents.message", project)
  if (!tell.drawn) return null
  const send = async () => {
    const sent = await tell.send({ project, attempt, text: text.trim() }, { says: "your message" })
    if (sent.is !== "done") return
    setText("")
    onSent?.()
    say(`${to.name} reads it before the next step.`)
  }
  return (
    <>
      <Outcome of={tell.now} says="your message" />
      <Writing asks={`Say something to ${to.name}`} reader={`${to.name} reads it before the next step.`} value={text} onChange={setText} onSend={() => void send()} off={tell.off} sending={tell.busy} />
    </>
  )
}
