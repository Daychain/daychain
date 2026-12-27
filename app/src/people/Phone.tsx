// One more device of your own: a phone, or another computer.

import { useEffect, useState } from "react"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange } from "../calls"
import { useWhy, Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { Given, useAddress, type Made } from "./Given"

export function Phone({ open, computer, onClose }: { open: boolean; computer: boolean; onClose: () => void }) {
  const name = useName()
  const can = useCan("invites.create")
  const { address, known } = useAddress()
  const make = useChange("invites.create")
  const why = useWhy(make.now)
  const [made, setMade] = useState<Made | null>(null)
  useEffect(() => void (open || (setMade(null), make.again())), [open, make.again])
  const go = async (): Promise<void> => {
    const end = await make.send(address ? { hours: 1 } : {}, { says: "the new way in" })
    if (end.is === "done") setMade(end.data)
  }
  const title = computer ? "Connect another computer" : "Connect my phone"
  if (made)
    return (
      <Window open={open} onClose={onClose} title={title}>
        <Given made={made} who={computer ? "the other computer" : "Your phone"} picture={!computer} onAgain={() => (setMade(null), make.again())} onClose={onClose} />
      </Window>
    )
  const nowhere = known && !address
  return (
    <Window
      open={open}
      onClose={onClose}
      title={title}
      foot={
        <Buttons>
          <Button kind="main" busy={make.busy} off={can === "away" ? offWhileAway(name) : undefined} onPress={() => void go()}>
            {nowhere ? "Make a code anyway" : "Make a way in"}
          </Button>
          <Button onPress={onClose}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <p className="people-lead">It can do there what you can do here, and works once. You can sign the device out again whenever you like.</p>
      {nowhere ? (
        <p className="people-lead">
          <b>{computer ? "Another computer" : "A phone"} cannot reach this factory yet.</b> It only answers on {THIS}. An owner gives it an address from outside in the settings of the factory. A code works on {THIS} until then, for example in another browser.
        </p>
      ) : null}
      {why ? <Wrong what={why.what} now={why.now} /> : null}
    </Window>
  )
}
