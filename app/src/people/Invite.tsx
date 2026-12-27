// Asking somebody in: a name, what they may do, and how long the link works. The link or the code comes after a yes.

import { useEffect, useState } from "react"
import type { Role } from "@protocol"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange } from "../calls"
import { useWhy, Wrong } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { Choices, Segments } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { Given, useAddress, type Made } from "./Given"
import { firstName, ROLES } from "./team"

const HOURS = [
  { id: "24", name: "One day" },
  { id: "72", name: "Three days" },
  { id: "168", name: "A week" },
] as const

export function Invite({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [made, setMade] = useState<{ made: Made; who: string } | null>(null)
  const [round, setRound] = useState(0)
  // What was made is shown once. It is gone with the window, and the invitation stays in the list.
  useEffect(() => void (open || setMade(null)), [open])
  const again = (): void => {
    setMade(null)
    setRound((now) => now + 1)
  }
  if (made)
    return (
      <Window open={open} onClose={onClose} title={`The way in for ${made.who}`}>
        <Given made={made.made} who={made.who} onAgain={again} onClose={onClose} />
      </Window>
    )
  return <Form key={round} open={open} onClose={onClose} onMade={(it, name) => setMade({ made: it, who: firstName(name) })} />
}

function Form({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: (made: Made, name: string) => void }) {
  const factory = useName()
  const can = useCan("invites.create")
  const { address, known } = useAddress()
  const [name, setName] = useState("")
  const [role, setRole] = useState<Role>("viewer")
  const [hours, setHours] = useState<(typeof HOURS)[number]["id"]>("24")
  const make = useChange("invites.create")
  const why = useWhy(make.now)
  const who = name.trim()
  const go = async (): Promise<void> => {
    if (!who || make.busy || can !== "yes") return
    const end = await make.send({ person: who, role, ...(address ? { hours: Number(hours) } : {}) }, { says: "the invitation" })
    if (end.is === "done") onMade(end.data, who)
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Invite somebody"
      foot={
        <Buttons>
          <Button kind="main" busy={make.busy} off={!who ? "Type a name first." : can === "away" ? offWhileAway(factory) : undefined} onPress={() => void go()}>
            {address ? "Make the link" : "Make the code"}
          </Button>
          <Button onPress={onClose}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <p className="people-lead">
        {address || !known
          ? "You get a link that works once. Whoever opens it is in, on the device they open it with."
          : "You get a code that works once, for 15 minutes. This factory has no address from outside yet, so there is no link that you could send."}
      </p>
      <Field label="Who is it?" value={name} onChange={setName} example="Ben" says="The team sees this name." onEnter={() => void go()} first />
      <Choices label="What they may do" value={role} onChoose={(id) => setRole(id as Role)} of={ROLES.map(({ id, name: title, says }) => ({ id, title, says: id === "owner" && address ? `${says} You say yes once more when they open the link.` : says }))} />
      {address ? (
        <div className="people-line">
          <span>The link works for</span>
          <Segments label="How long the link works" of={HOURS} value={hours} onChoose={setHours} />
        </div>
      ) : null}
      {why ? <Wrong what={why.what} now={why.now} /> : null}
    </Window>
  )
}
