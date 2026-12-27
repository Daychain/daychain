// Everything else about one setting, for who wants to know more: where it is written, what counts below it, who may change
// it, when a change counts, and on which layer it is said.

import { useState } from "react"
import { useCan, useRead } from "../calls"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Facts, type Fact } from "../ui/Facts"
import { useAround } from "./around"
import { LAYERS, layersOf, type LayerId } from "./doors"
import { guardsOf, type Setting } from "./map"
import { shows } from "./shows"
import type { Turn } from "./turn"
import { keptIn, WHEN, WHO, type Held } from "./whence"

export function More({ entry, id, held, turn }: { entry: Setting; id: string; held: Held | null; turn: Turn }) {
  const { project, shared, told } = useAround()
  const may = useCan("settings.get", project?.id)
  const known = told.has(id)
  const got = useRead("settings.get", known && may === "yes" && project ? { project: project.id, key: id } : null)
  const below = held?.under ? { value: held.under.value, from: "from the files of the factory" } : got.data?.below
  const mayRules = useCan("rules.list", project?.id)
  const guards = guardsOf(entry)
  const rules = useRead("rules.list", guards.length && mayRules === "yes" && project ? { project: project.id, limit: 100 } : null)
  // The factory says what is protected and how careful it is now. The app has no words of its own for that.
  const protects = guards.flatMap((guard) => rules.data?.items.filter(({ key }) => key === guard).map(({ says }) => says) ?? [])
  const layers = layersOf(entry.lives.in, entry.who === "self", shared)
  const file = held?.where?.replace(/:(\d+)$/, ", line $1")
  const facts: Fact[] = [
    ...(entry.but ? [["So far", entry.but] as const] : []),
    ["When it counts", WHEN[entry.from]],
    ["Who may change it", WHO[entry.who]],
    ...(guards.length ? [["Asks for a yes", "When it would protect less than now. An owner has to give it, with a proof that it is a person."] as const] : []),
    ...(protects.length ? [["What it protects", protects.length > 1 ? <ul key="protects">{protects.map((each) => <li key={each}>{each}</li>)}</ul> : protects[0]] as const] : []),
    ["It is written in", file ?? sentence(keptIn(entry))],
    ...(entry.lives.in === "program" || entry.who === "nobody" || turn.may !== "waits" ? [] : [["To change it", <>Write it in {keptIn(entry)}{/^[\w.<>-]+$/.test(entry.lives.at) ? <>, as <code>{entry.lives.at}</code></> : null}. This factory cannot write it from here yet.</>] as const]),
    ...(below ? [["Below it", [shows(entry.holds, below.value) ?? "Another value", plainFrom(below.from)].filter(Boolean).join(", ")] as const] : []),
    ...(got.is === "failed" ? [["Below it", "This could not be read."] as const] : []),
    ["Its name in the files", <code key="name">{id}</code>],
  ]
  return (
    <div className="set-more">
      <Facts of={facts} />
      {turn.layers && layers.length > 1 && held ? <Layer entry={entry} held={held} layers={layers} turn={turn} /> : null}
    </div>
  )
}
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
/** The service names a file and a line, or only a layer. */
const plainFrom = (from: string | null): string => (!from ? "" : from === "daychain" || from === "import" ? "as it came with Daychain" : `from ${from.replace(/:(\d+)$/, ", line $1")}`)

/** The same value, said on another layer: for this project alone, or for the whole factory. */
function Layer({ entry, held, layers, turn }: { entry: Setting; held: Held; layers: LayerId[]; turn: Turn }) {
  const now = layers.find((each) => each === held.from) ?? layers[0]!
  const [to, setTo] = useState<LayerId>(now)
  return (
    <div className="set-layer">
      <span className="set-title">Where it counts</span>
      <Segments label={`Where ${entry.title} counts`} of={layers.map((id) => ({ id, name: LAYERS[id] }))} value={to} onChoose={setTo} />
      {to === held.from ? null : (
        <Buttons>
          <Button busy={turn.busy} onPress={() => void turn.turn(held.value, to)}>{`Say “${shows(entry.holds, held.value) ?? "this"}” for ${INSIDE[to]}`}</Button>
        </Buttons>
      )}
    </div>
  )
}
const INSIDE: Record<LayerId, string> = { project: "only this project", factory: "the whole factory", organization: "every factory of the organization", machine: "this computer", person: "only you" }
