// One window before something that cannot simply be undone: what would happen, in the words of the factory, a reason when
// there is one to give, and the button that says what it does. What became of it stands in the same window.

import { useEffect, useState, type ReactNode } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { hasSecret } from "../ask/OwnWords"
import type { ChangeName, ChangeOptions, Job } from "../calls"
import type { Doing } from "../change/soon"
import { useTrial } from "../every/trial"
import { Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { withoutCommands } from "./said"
import { Steps } from "./Steps"
import { offUntil, Would } from "./Would"
import type { Input, Name, Output } from "./words"

type Props<N extends Name> = {
  open: boolean
  onClose: () => void
  title: string
  name: N
  /** Null: something is still missing, and `off` says what. */
  input: Input<N> | null
  /** The version that was seen, for what may not be changed in between. */
  seen?: string
  of: Doing<N> & { why?: { what: string; now: string } | null }
  /** What the button does: "Go back to version 13". */
  yes: string
  /** What it is, for the line that tells what became of it: "going back". */
  says: string
  off?: string
  /** The label of a line for the reason, when the operation takes one. */
  reason?: string
  /** Above what would happen. */
  children?: ReactNode
  /** The title of its steps, when it goes on for a while. */
  steps?: string
  silent?: string
  onDone?: (data: Output<N>) => void
}

const MOST = 1_000

export function Sure<N extends Name>({ open, onClose, title, name, input, seen, of, yes, says, off, reason, children, steps, silent, onDone }: Props<N>) {
  const [note, setNote] = useState("")
  useEffect(() => {
    if (open) setNote("")
  }, [open])
  const words = note.trim()
  const { now, busy } = of
  const working = now.is === "works" ? (now.job as Job) : null
  const under = now.is === "asks" || working !== null
  // What it would do does not hang on the reason, so typing one asks nothing again.
  const trial = useTrial(open && !under ? (name as ChangeName) : null, input as Record<string, unknown> | null, seen ?? null)
  const asks = trial.is === "there" && trial.trial.asks
  const stops = of.off ?? off ?? offUntil(trial) ?? (hasSecret(words) ? SAY.looksLikeKey : undefined)
  const go = async (): Promise<void> => {
    if (!input || stops !== undefined) return
    const end = await of.send({ ...input, ...(words ? { note: words } : {}) } as Input<N>, { says, ...(seen ? { if: seen } : {}) } satisfies ChangeOptions)
    if (end.is !== "done") return
    onClose()
    onDone?.(end.data)
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title={title}
      foot={
        under ? (
          <Buttons>
            <Button onPress={onClose}>{working ? SAY.close : SAY.neverMind}</Button>
          </Buttons>
        ) : (
          <>
            {asks ? <p className="product-foot-says">You get one more look, in a window of {THIS}.</p> : null}
            <Buttons>
              <Button kind="main" busy={busy} off={stops} onPress={() => void go()}>
                {yes}
              </Button>
              <Button kind="bare" onPress={onClose}>
                {SAY.neverMind}
              </Button>
            </Buttons>
          </>
        )
      }
    >
      <div className="product-sure">
        {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
        {working ? (
          <Steps job={working} title={steps ?? title} silent={silent} />
        ) : (
          <>
            {children}
            {under ? null : <Would of={trial} />}
            {reason && !under ? <Field label={reason} value={note} onChange={(to) => setNote(to.slice(0, MOST))} says="It goes on the record. You can leave it out." onEnter={() => void go()} /> : null}
          </>
        )}
        {of.why ? <Wrong what={withoutCommands(of.why.what)} now={of.why.now} /> : null}
      </div>
    </Window>
  )
}
