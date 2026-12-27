// "Not yet": the reason goes to the team, and nothing changes for customers.

import { useEffect, useState } from "react"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { useAct } from "./read"
import { withoutCommands } from "./said"
import type { Release } from "./words"

const MOST = 1_000

type Props = { project: string; release: Release; offer: string; refuse: ReturnType<typeof useAct<"releases.refuse">>; open: boolean; onClose: () => void }

export function NotYet({ project, release, offer, refuse, open, onClose }: Props) {
  const [words, setWords] = useState("")
  useEffect(() => {
    if (open) setWords("")
  }, [open])
  const note = words.trim()
  const off = refuse.off ?? (!note ? "Write in a line what is still missing." : note.length > MOST ? `That is too long. ${MOST} letters fit.` : hasSecret(note) ? SAY.looksLikeKey : undefined)
  const go = async (): Promise<void> => {
    if (off !== undefined) return
    const end = await refuse.send({ project, release: release.id, offer, note }, { says: "your answer" })
    if (end.is !== "done") return
    say("Your team knows what is missing. Your customers keep what they have.")
    onClose()
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Not yet?"
      foot={
        <Buttons>
          <Button kind="main" busy={refuse.busy} off={off} onPress={() => void go()}>
            Not yet
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <div className="product-sure">
        <p>Your customers keep what they have. When you want it later, it is put together and tried again.</p>
        <OwnWords label="What is still missing" value={words} onChange={setWords} onEnter={() => void go()} autoFocus />
        {refuse.why ? <Wrong what={withoutCommands(refuse.why.what)} now={refuse.why.now} /> : null}
      </div>
    </Window>
  )
}
