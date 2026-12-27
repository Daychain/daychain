// Changing one setting, from the press to its end. What can protect less is asked before it is sent: the factory says what
// would happen, and as long as nobody agreed to that nothing goes out. The yes itself is given in the window of the system.

import { useState } from "react"
import type { Input } from "../../../api/operations"
import { useName } from "../ask/name"
import { useCalls, useCan, useChange, wordsOf, type Ask, type ChangeName, type Going, type Problem, type Said } from "../calls"
import { useDoingSoon } from "../change/soon"
import { tryOut, type Trial } from "../every/trial"
import { useFactory } from "../here"
import { say } from "../ui"
import { recordOf, useAround } from "./around"
import { doorOf, type LayerId } from "./doors"
import { works, type Setting } from "./map"
import { WHEN, type Held } from "./whence"

type Run = { name: ChangeName | "settings.set" | "settings.reset"; input: Record<string, unknown>; value: unknown }

export type Turn = {
  /** `waits`: this factory cannot write it yet. `role`: somebody else can. */
  may: "yes" | "away" | "role" | "waits"
  /** It can also be said on which layer. */
  layers: boolean
  busy: boolean
  weaker: { value: unknown; trial: Trial } | null
  ask: Ask | null
  why: Said | null
  turn: (value: unknown, layer?: LayerId) => Promise<boolean>
  /** Takes it back, so that the value below counts again. Null: that cannot be done here. */
  back: (() => void) | null
  /** The two answers to what would protect less. */
  yes: () => void
  no: () => void
}

export function useTurn(entry: Setting, key: string, held: Held | null): Turn {
  const factory = useFactory()
  const name = useName()
  const { reads } = useCalls()
  const { project } = useAround()
  const id = project?.id
  const door = doorOf(key)
  const can = useCan(door?.name ?? "me.get", door?.service ? undefined : id)
  // The number of hooks stays the same, so a row without a door of its own holds one that it never uses.
  const own = useChange(door?.name ?? "notices.read")
  const set = useDoingSoon("settings.set", id)
  const reset = useDoingSoon("settings.reset", id)
  const [looks, setLooks] = useState(false)
  const [weaker, setWeaker] = useState<{ run: Run; trial: Trial } | null>(null)
  const [why, setWhy] = useState<Said | null>(null)

  const fixed = !works(entry) || held?.locked || entry.who === "nobody"
  const may = fixed ? "waits" : door && (can === "yes" || can === "away" || can === "role") ? can : set.drawn ? (set.off ? "away" : "yes") : "waits"

  const send = async ({ name: operation, input }: Run): Promise<boolean> => {
    const options = { says: "your change" }
    const now: Going<unknown> =
      operation === "settings.set" ? await set.send(input as Input<"settings.set">, options)
      : operation === "settings.reset" ? await reset.send(input as Input<"settings.reset">, options)
      : await own.send(input as never, options)
    if (now.is === "no" || now.is === "lost") setWhy(wordsOf(now.why, name))
    if (now.is !== "done") return false
    say(`Saved. ${sinceOf(entry, now.data)}`.trim())
    if (door?.said) reads.look("records.list", recordOf(door.name, door.service ? null : id!))
    return true
  }
  const start = async (run: Run): Promise<boolean> => {
    if (looks || own.busy || set.busy || reset.busy) return false
    setWhy(null)
    if (entry.guard === null) return send(run)
    setLooks(true)
    const answer = await tryOut(factory, run.name as ChangeName, run.input, null)
    setLooks(false)
    if ("why" in answer) return (setWhy(wordsOf({ ...answer.why, change: true } satisfies Problem, name)), false)
    const { trial } = answer
    if (!trial.possible) return (setWhy(trial.problem ? wordsOf(trial.problem, name) : { what: "This cannot be done now.", now: "Nothing was changed." }), false)
    if (!trial.asks) return send(run)
    setWeaker({ run, trial })
    return false
  }

  const turn = (value: unknown, layer?: LayerId): Promise<boolean> =>
    start(door && !layer ? { name: door.name, input: door.input(value, id ?? ""), value } : { name: "settings.set", input: { ...(id ? { project: id } : {}), key, value, ...(layer ? { layer } : {}) }, value })

  const chosen = held && !["daychain", "import", "device", "service"].includes(held.from)
  const back =
    may !== "yes" || !chosen ? null
    : held.under && door ? () => void turn(held.under!.value)
    : reset.drawn && !reset.off ? () => void start({ name: "settings.reset", input: { ...(id ? { project: id } : {}), key }, value: undefined })
    : null
  const going = [own.now, set.now, reset.now].find(({ is }) => is === "asks")
  return {
    may,
    layers: set.drawn && !fixed,
    busy: looks || own.busy || set.busy || reset.busy,
    weaker: weaker && { value: weaker.run.value, trial: weaker.trial },
    ask: going?.is === "asks" ? going.ask : null,
    why,
    turn,
    back,
    yes: () => {
      const run = weaker?.run
      setWeaker(null)
      if (run) void send(run)
    },
    no: () => setWeaker(null),
  }
}

/** When it counts. The factory knows better than the map when it says something about it. */
function sinceOf(entry: Setting, data: unknown): string {
  const said = (data ?? {}) as { needsYes?: unknown; afterRestart?: unknown }
  if (said.needsYes === true) return WHEN["after your yes"]
  if (Array.isArray(said.afterRestart)) return said.afterRestart.length ? WHEN.restart : WHEN.now
  // What was sent needed no yes, or has it already: then it is not said that one is still to come.
  return entry.from === "after your yes" ? "" : WHEN[entry.from]
}
