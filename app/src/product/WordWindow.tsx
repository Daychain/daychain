// The recovery word, once. It opens every key in the copies, so it is covered until somebody asks to see it, and it is
// forgotten with this window: nothing here keeps it.

import { useEffect, useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { useDoes } from "./read"
import { withoutCommands } from "./said"

type Props = { of: ReturnType<typeof useDoes<"backups.set_word">>; open: boolean; onClose: () => void }

export function WordWindow({ of, open, onClose }: Props) {
  const { now, why, busy, off } = of
  const [shown, setShown] = useState(false)
  const [kept, setKept] = useState(false)
  const made = now.is === "done" ? now.data : null
  useEffect(() => {
    if (open) (setShown(false), setKept(false))
  }, [open])
  const close = (): void => (of.again(), onClose())
  // Only what really is in the clipboard counts as kept.
  const take = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(made!.word)
      setKept(true)
      say("The word copied")
    } catch {
      say("This window may not use the clipboard. Show the word and write it down.")
    }
  }
  return (
    <Window
      open={open}
      onClose={close}
      title="Recovery word"
      foot={
        <Buttons>
          {made ? (
            <Button kind="main" off={kept ? undefined : "Write it down or copy it first. It is not shown again."} onPress={close}>
              I have kept it
            </Button>
          ) : (
            <>
              <Button kind="main" busy={busy} off={off} onPress={() => void of.send({}, { says: "the recovery word" })}>
                Make the word
              </Button>
              <Button kind="bare" onPress={close}>
                {SAY.neverMind}
              </Button>
            </>
          )}
        </Buttons>
      }
    >
      <div className="product-sure">
        {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
        {why ? <Wrong what={withoutCommands(why.what)} now={why.now} /> : null}
        {made ? (
          <>
            <p className="product-word">{shown ? <code>{made.word}</code> : <span>It is covered. Look around you first.</span>}</p>
            <Buttons>
              {shown ? null : <Button onPress={() => (setShown(true), setKept(true))}>Show it</Button>}
              <Button onPress={() => void take()}>Copy it</Button>
            </Buttons>
            <p>{made.says}</p>
          </>
        ) : (
          <>
            <p>You get six groups of letters and digits. Whoever has them and a copy can read every key, so they belong on paper or in a password manager.</p>
            <p>It opens the copies that are made from then on. A word that you made before does not open those.</p>
          </>
        )}
      </div>
    </Window>
  )
}
