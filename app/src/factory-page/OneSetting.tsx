// One setting among the things it belongs to. The list of settings leaves out what nobody ever set, and that is asked for by
// itself here: what stands beside a colleague can always be changed.

import { useState, type ReactNode } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useRead } from "../calls"
import { useNow } from "../format"
import { useAround, useHeld } from "../settings/around"
import { Control } from "../settings/Control"
import { Editor } from "../settings/Editor"
import { Line } from "../settings/Line"
import { settingOf, works, type Setting } from "../settings/map"
import { More } from "../settings/More"
import { titleOf } from "../settings/Row"
import { shows } from "../settings/shows"
import { useTurn, type Turn } from "../settings/turn"
import { Weaker } from "../settings/Weaker"
import { fixedBy, whence, type Held } from "../settings/whence"
import { Wrong } from "../start/Shape"
import { Button } from "../ui/Button"
import { useSettled } from "./shape"

/** A value as it counts now, also one that nobody ever set. Null while it is not known. */
export function useSet(entry: Setting, id: string): { held: Held | null; turn: Turn } {
  const { project } = useAround()
  const known = useHeld(id)
  const can = useCan("settings.get", project?.id)
  const got = useRead("settings.get", known.is === "untold" && can === "yes" && project ? { project: project.id, key: id } : null).data?.setting
  const held = known.held ?? (got ? { value: got.value, from: got.from, where: got.where, locked: got.locked } : null)
  const turn = useTurn(entry, id, held)
  useSettled(turn)
  return { held, turn }
}

type Props = {
  id: string
  /** In place of the title and the words that the map of all settings has for it. */
  title?: string
  says?: string
  /** The thing that changes it, where there is a better one than the settings have. */
  children?: (value: unknown, turn: Turn, off: string | undefined) => ReactNode
}

export function OneSetting({ id, ...rest }: Props) {
  const entry = settingOf(id)
  // One that this version of the map does not know, or that does nothing yet, is not drawn.
  return entry && works(entry) ? <One id={id} entry={entry} {...rest} /> : null
}

function One({ id, entry, title = titleOf(entry), says = `${entry.says} ${entry.does}`, children }: Props & { entry: Setting }) {
  const { shared, is } = useAround()
  const { held, turn } = useSet(entry, id)
  const name = useName()
  const now = useNow()
  const [open, setOpen] = useState<"write" | "more" | null>(null)
  if (!held) return null
  const fixed = fixedBy(entry, held)
  const may = !fixed && (turn.may === "yes" || turn.may === "away")
  const off = is === "old" || turn.may === "away" ? offWhileAway(name) : undefined
  const toggle = (part: "write" | "more"): void => setOpen(open === part ? null : part)
  return (
    <Line
      name={id}
      title={title}
      says={says}
      from={[
        fixed ?? whence(held, shared, now),
        turn.may === "role" && !fixed ? "An owner can change it" : null,
        turn.back && !off ? (
          <Button kind="link" onPress={turn.back}>
            Put it back
          </Button>
        ) : null,
        <Button kind="link" pressed={open === "more"} onPress={() => toggle("more")} tip={`More about ${title}`}>
          {open === "more" ? "Less" : "More"}
        </Button>,
      ]}
      below={
        <>
          {open === "write" && may ? <Editor entry={entry} value={held.value} busy={turn.busy} onClose={() => setOpen(null)} onSave={(value) => void turn.turn(value).then((done) => done && setOpen(null))} /> : null}
          {turn.why ? <Wrong {...turn.why} /> : null}
          {turn.ask ? <NeedsYes ask={turn.ask} /> : null}
          {open === "more" ? <More entry={entry} id={id} held={held} turn={turn} /> : null}
          {turn.weaker ? <Weaker entry={entry} now={held.value} of={turn.weaker} onYes={turn.yes} onNo={turn.no} /> : null}
        </>
      }
    >
      {may ? (
        (children?.(held.value, turn, off) ?? <Control entry={{ ...entry, title }} value={held.value} onTurn={(value) => void turn.turn(value)} off={off} busy={turn.busy} onWrite={() => toggle("write")} writing={open === "write"} />)
      ) : (
        <span className="set-read">
          <span className="set-short">{shows(entry.holds, held.value) ?? "Set"}</span>
        </span>
      )}
    </Line>
  )
}
