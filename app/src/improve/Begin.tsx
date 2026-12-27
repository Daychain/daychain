// How improvements begin in this project: never by themselves, one at a time after a yes, or by themselves. Beside it stands
// why the next one has not begun yet.

import { useEffect, useState } from "react"
import { useCan, type Got } from "../calls"
import { NeedsYes } from "../ask/NeedsYes"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { StateMark } from "../ui/StateMark"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { useAct } from "./read"
import { plain } from "./said"
import type { Settings } from "./words"

type Way = Settings["way"]
const WAYS: readonly { id: Way; title: string; now: string; says: string }[] = [
  { id: "off", title: "Only when somebody starts one", now: "Nothing here begins by itself.", says: "The list is kept and put in order, and you press the button." },
  { id: "ask", title: "Ask me", now: "One at a time begins, after your yes.", says: "The most important one is asked about when there is time. After “Not now” it rests for a week." },
  { id: "itself", title: "Start when there is time", now: "They begin by themselves when there is time.", says: "Only what the factory itself saw failing, one at a time and at most three a day. What somebody said in their own words is still asked about. It costs money, so it needs a proof that it is you." },
]

const WAITS_FOR_YOU = /^It waits for (?:your|a) yes/

export function Begin({ project, of, titleOf }: { project: string; of: Got<Settings>; titleOf: (id: string) => string | undefined }) {
  const may = useCan("improvements.set", project)
  const [open, setOpen] = useState(false)
  const settings = of.data
  if (!settings) return null
  const { way, waits, stopped, asks } = settings
  // The question stands above by itself. For a moment after its answer the factory still says that it waits for one.
  const why = stopped ? plain(stopped, titleOf) : waits && !asks && way !== "off" && !WAITS_FOR_YOU.test(waits) ? plain(waits, titleOf) : ""
  return (
    <div className="improve-line">
      <StateMark of={stopped ? "stuck" : way === "off" ? "paused" : "in_progress"} quiet />
      <p>
        <b>{stopped ? "It stopped by itself." : WAYS.find(({ id }) => id === way)!.now}</b> {why}
      </p>
      {may === "yes" || may === "away" ? (
        <Button kind="link" onPress={() => setOpen(true)}>
          Change
        </Button>
      ) : null}
      {open ? <Ways project={project} way={way} away={may === "away"} onClose={() => setOpen(false)} /> : null}
    </div>
  )
}

function Ways({ project, way, away, onClose }: { project: string; way: Way; away: boolean; onClose: () => void }) {
  const [chosen, setChosen] = useState<Way>(way)
  const { now, busy, send, why } = useAct("improvements.set", project)
  // It can also be said on another device while this window is open.
  useEffect(() => setChosen(way), [way])
  const go = async (): Promise<void> => {
    const end = await send({ project, way: chosen }, { says: "how improvements begin" })
    if (end.is !== "done") return
    say(WAYS.find(({ id }) => id === chosen)!.now)
    onClose()
  }
  return (
    <Window
      open
      onClose={onClose}
      title="How improvements begin"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} off={away ? "The factory does not answer now." : chosen === way ? "It is so already." : undefined} onPress={() => void go()}>
            Do it this way
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <Choices label="How improvements begin" of={WAYS} value={chosen} onChoose={(id) => setChosen(id as Way)} off={busy} />
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
      {why ? <Wrong {...why} /> : null}
    </Window>
  )
}
