// The field at the foot of the list: one line about what is not right, or what somebody wishes.

import { useState } from "react"
import { offWhileAway, useCan } from "../calls"
import { useName } from "../ask/name"
import { useTabDraft } from "../remember"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Segments } from "../ui/Choices"
import { Writing } from "../ui/Writing"
import { useAct } from "./read"
import type { Improvement } from "./words"

const MOST = 200
type Kind = Extract<Improvement["kind"], "fault" | "wish">

/** The first line is what it is called. What is longer goes along in full. */
export function reportOf(words: string): { title: string; text?: string } {
  const all = words.trim()
  const first = all.split("\n")[0]!.trim()
  const title = first.length > MOST ? `${first.slice(0, MOST - 1).trimEnd()}…` : first
  return title === all ? { title } : { title, text: all }
}

/** What to say once it arrived. */
export function heardAs(is: "new" | "known", one: Pick<Improvement, "title" | "state" | "place"> | null): string {
  if (!one) return "Noted, where Daychain itself is worked on"
  if (is === "known") return `That was known already, as “${one.title}”. It counts once more.`
  return one.state === "ready" ? `Noted. It stands at place ${one.place} of what comes next.` : "Noted. It stands under New."
}

export function Say({ project, name: called }: { project: string; name: string }) {
  const can = useCan("signals.report", project)
  const name = useName()
  const [words, setWords] = useTabDraft(`improve/say/${project}`)
  const [kind, setKind] = useState<Kind>("fault")
  const { busy, send, why } = useAct("signals.report", project)
  if (can !== "yes" && can !== "away") return null
  const go = async (): Promise<void> => {
    const end = await send({ project, kind, ...reportOf(words) }, { says: "your words" })
    if (end.is !== "done") return
    setWords("")
    setKind("fault")
    say(heardAs(end.data.is, end.data.improvement))
  }
  return (
    <div className="improve-foot">
      {why ? <Wrong {...why} /> : null}
      <Writing
        asks="What is not right, or what do you wish?"
        reader={`Goes to ${called}. One line is enough`}
        value={words}
        onChange={setWords}
        onSend={() => void go()}
        sending={busy}
        off={can === "away" ? offWhileAway(name) : undefined}
        act={
          words.trim() ? (
            <Segments<Kind>
              label="What it is"
              of={[
                { id: "fault", name: "Not right" },
                { id: "wish", name: "A wish" },
              ]}
              value={kind}
              onChoose={setKind}
            />
          ) : null
        }
      />
    </div>
  )
}
