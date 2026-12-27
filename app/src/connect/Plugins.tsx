// Skills and plugins that were taken over: what each brought, whether it is used, and what is newer at the place it came from.

import { useState } from "react"
import type { Can, Got, Listed } from "../calls"
import { useCanSoon } from "../change/soon"
import { plural } from "../format"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Facts, Fold } from "../ui/Facts"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { After } from "./After"
import { looking } from "./asked"
import { listed, plainName } from "./say"
import { Side } from "./Side"
import { addressIn } from "./sources"
import { isThere, useDo, type Row as Of } from "./use"

export type Plugin = Of<"plugins.list">

const KINDS: Record<string, readonly [one: string, many: string]> = { skill: ["skill", "skills"], connector: ["service", "services"], worker: ["colleague", "colleagues"], shared: ["shared text", "shared texts"] }
export const kindName = (kind: string, count: number): string => `${count} ${(KINDS[kind] ?? ["part", "parts"])[count === 1 ? 0 : 1]}`

/** "skill plant-names" and "skill plant-care" as "2 skills". */
function sayParts(parts: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const part of parts) counts.set(part.split(" ")[0]!, (counts.get(part.split(" ")[0]!) ?? 0) + 1)
  return listed([...counts].map(([kind, count]) => kindName(kind, count))) || "Nothing"
}
const nameOf = (part: string): string => plainName(part.slice(part.indexOf(" ") + 1))

export function Plugins({ of, can }: { of: Got<Listed<Plugin>>; can: Can }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!isThere(can)) return null
  // Nothing is said about them before something is there: the way to them stands below.
  if (of.data && !of.data.items.length) return null
  const shown = of.data?.items.find(({ id }) => id === open) ?? null
  return (
    <Section title="Skills and plugins">
      <Read of={of} what="The skills and plugins" holds="What agents know stays as it was.">
        {({ items }) => (
          <RowList label="Skills and plugins">
            {items.map((each) => (
              <Line key={each.id} of={each} onOpen={() => setOpen(each.id)} />
            ))}
          </RowList>
        )}
      </Read>
      <Taken of={shown} onClose={() => setOpen(null)} />
    </Section>
  )
}

function useSwitch(of: Plugin) {
  const { project } = useAround()
  const turn = useDo("plugins.switch", project?.id)
  return { ...turn, turn: (on: boolean): void => void turn.send({ ...(project ? { project: project.id } : {}), plugin: of.id, on }, { says: "your change" }).then((end) => void (end.is === "done" && say(on ? `${of.name} is used again` : `${of.name} is switched off`))) }
}
/** Something newer is only looked at. It takes the place of the old one after a yes. */
const lookNewer = (of: Plugin): void => looking.set({ what: "plugin", at: of.source, title: of.name, plugin: of.id })

function Line({ of, onOpen }: { of: Plugin; onOpen: () => void }) {
  const { project } = useAround()
  const turn = useSwitch(of)
  const mayLook = isThere(useCanSoon("plugins.look", project?.id))
  return (
    <Row
      lead={<StateMark of={of.state === "off" ? "paused" : of.state === "old" ? "stuck" : "done"} />}
      title={of.name}
      says={`${sayParts(of.parts).replace(/^./, (first) => first.toUpperCase())}. ${of.state === "off" ? "Switched off" : of.state === "old" ? "There is a newer one" : of.opened ? `Opened ${plural(of.opened, "time", "times")}` : "Nobody has opened it yet"}`}
      onOpen={onOpen}
      act={
        of.state === "old" && mayLook ? (
          <Button onPress={() => lookNewer(of)}>
            Look what is new<span className="sr-only">: {of.name}</span>
          </Button>
        ) : turn.drawn ? (
          <Switch label={of.name} on={of.state !== "off"} off={turn.busy || turn.off !== undefined} onTurn={turn.turn} />
        ) : undefined
      }
    />
  )
}

function Taken({ of, onClose }: { of: Plugin | null; onClose: () => void }) {
  const [last, setLast] = useState(of)
  if (of && of !== last) setLast(of)
  return of ? <Sheet key={of.id} of={of} onClose={onClose} /> : <Side open={false} onClose={onClose} title={last?.name ?? "A plugin"}>{null}</Side>
}

function Sheet({ of, onClose }: { of: Plugin; onClose: () => void }) {
  const { project } = useAround()
  const turn = useSwitch(of)
  const remove = useDo("plugins.remove", project?.id)
  const mayLook = isThere(useCanSoon("plugins.look", project?.id))
  const on = of.state !== "off"
  const takeAway = (): void =>
    setQuestion({
      title: `Take ${of.name} away?`,
      text: `It goes with everything it brought: ${sayParts(of.parts)}. Agents that begin from then on do not know it any more. Work that is done stays.`,
      yes: "Take it away",
      no: "Keep it",
      run: () =>
        void remove.send({ ...(project ? { project: project.id } : {}), plugin: of.id }, { says: "taking it away" }).then((end) => {
          if (end.is !== "done") return
          say(`${of.name} is taken away`)
          onClose()
        }),
    })
  const from = addressIn(of.source)
  return (
    <Side
      open
      onClose={onClose}
      title={of.name}
      foot={
        turn.drawn || remove.drawn || mayLook ? (
          <Buttons
            aside={
              remove.drawn ? (
                <Button kind="bare" busy={remove.busy} off={remove.off} onPress={takeAway}>
                  Take it away…
                </Button>
              ) : undefined
            }
          >
            {mayLook ? <Button onPress={() => (onClose(), lookNewer(of))}>{of.state === "old" ? "Look what is new" : "Look for a newer one"}</Button> : null}
            {turn.drawn ? (
              <Button kind="bare" busy={turn.busy} off={turn.off} onPress={() => turn.turn(!on)}>
                {on ? "Switch it off" : "Switch it on again…"}
              </Button>
            ) : null}
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={on ? (of.state === "old" ? "stuck" : "done") : "paused"} quiet />
          <span>
            <b>{on ? (of.state === "old" ? "There is a newer one." : "Agents know it.") : "It is switched off."}</b> {on ? (of.state === "old" ? "The one you have goes on as it is until you say yes to the new one." : "") : "Everything stays here, and no agent is told of it."}
          </span>
        </p>
        <After of={turn} still={on ? "It is still switched on." : "It is still switched off."} />
        <After of={remove} still="It is still here." />
        <Facts of={[["Opened", of.opened ? `${plural(of.opened, "time", "times")} by agents` : "Nobody has opened it yet."], ["Comes from", from ? new URL(/^https?:/i.test(from) ? from : `https://${from.replace(":", "/")}`).host : of.source]]} />
        <Section title="What it brought">
          <RowList label="What it brought">
            {of.parts.map((part) => (
              <Row key={part} title={nameOf(part)} says={kindName(part.split(" ")[0]!, 1).replace(/^1 (.)/, (_, first: string) => first.toUpperCase())} />
            ))}
          </RowList>
        </Section>
        <p className="connect-says">It is fixed to exactly what you looked at. When something newer comes, it is shown to you first.</p>
        <Fold>
          <Facts of={[["Address", of.source], ["Exactly", of.digest || "Not said"]]} />
        </Fold>
      </div>
    </Side>
  )
}
