// The window that asks for one line before something is done: why it is put aside, what was seen when it came back.

import { useEffect, useState } from "react"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { Deeds, Reasoned } from "./deeds"

type Form = { title: string; label: string; does: string; must: boolean; says: string; done: string }
const FORMS: Record<Reasoned, Form> = {
  aside: { title: "Put it aside?", label: "Why, so that nobody has to ask later", does: "Put it aside", must: true, says: "It is not worked on. Only a person brings it back, and when it gets worse you hear it once.", done: "Put aside. You find it at the end of the list." },
  back: { title: "It came back?", label: "What was seen, and where", does: "It came back", must: false, says: "It opens again and stands higher than before.", done: "It is open again" },
  open: { title: "Take it up again?", label: "What is different now", does: "Take it up again", must: false, says: "It goes back into the order.", done: "It is in the list again" },
  repaired: { title: "It is repaired already?", label: "How it was repaired", does: "It is repaired", must: true, says: "Nothing here has proven it. We look for 14 days whether it comes back.", done: "Noted. We look whether it comes back." },
}
const CALL = { aside: "improvements.decline", back: "improvements.open", open: "improvements.open", repaired: "improvements.repaired" } as const
/** As many letters as the factory takes. */
const MOST = 500

export function Reason({ deeds, project, onDone }: { deeds: Deeds; project: string; onDone?: () => void }) {
  const { asked, unask, run, busy, why, off } = deeds
  const [words, setWords] = useState("")
  const key = asked ? `${asked.does} ${asked.one.id}` : ""
  useEffect(() => setWords(""), [key])
  // While the window goes away it still has its words.
  const form = FORMS[asked?.does ?? "aside"]
  const text = words.trim()
  const missing = off ?? (form.must && !text ? "Write it in a line first." : hasSecret(text) ? SAY.looksLikeKey : text.length > MOST ? `That is too long. ${MOST} letters fit.` : undefined)
  const go = async (): Promise<void> => {
    if (!asked || missing !== undefined) return
    const input = { project, improvement: asked.one.id, ...(text ? { note: text } : {}) }
    const end = await run(CALL[asked.does], input as { project: string; improvement: string; note: string }, { says: "your words" })
    if (!end || "no" in end) return
    say(form.done)
    unask()
    onDone?.()
  }
  return (
    <Window
      open={asked !== null}
      onClose={unask}
      title={form.title}
      foot={
        <Buttons>
          <Button kind="main" busy={busy !== null} off={missing} onPress={() => void go()}>
            {form.does}
          </Button>
          <Button kind="bare" onPress={unask}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <div className="improve-form">
        <p className="improve-quiet">
          <bdi>“{asked?.one.title}”</bdi>
        </p>
        <p>{form.says}</p>
        <OwnWords label={form.must ? form.label : `${form.label}. You can leave it empty.`} value={words} onChange={setWords} onEnter={() => void go()} autoFocus />
        {why ? <Wrong {...why} /> : null}
      </div>
    </Window>
  )
}
