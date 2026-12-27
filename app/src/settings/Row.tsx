// One setting of the map, wherever it stands: on its page, among the first ten, in what a search found.

import { IconLock } from "@tabler/icons-react"
import { useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useName } from "../ask/name"
import { offWhileAway } from "../calls"
import { useNow } from "../format"
import { usePick } from "../remember"
import { Wrong } from "../start/Shape"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { Tag } from "../ui/Tag"
import { SAY } from "../words"
import { useAround, useHeld } from "./around"
import { Control } from "./Control"
import { Editor, Whole } from "./Editor"
import { Line } from "./Line"
import { isMany, whichOf, works, type Setting } from "./map"
import { More } from "./More"
import { isEmpty, shows } from "./shows"
import { useTurn } from "./turn"
import { Weaker } from "./Weaker"
import { fixedBy, keptIn, whence } from "./whence"
import { placeOf, pageOfSetting } from "./places"

type Props = {
  entry: Setting
  /** Those of this kind that the factory has: one for each worker, one for each check. */
  keys: readonly string[]
  /** Says on which page it stands, and leads there. */
  onPlace?: (page: string) => void
}

export function Row({ entry, keys, onPlace }: Props) {
  // Whoever looks at what one worker is told wants its names and its model as well.
  const kind = /<(\w+)>/.exec(entry.key.replace("<project>/", ""))?.[1]
  const [which, setWhich] = usePick(`settings/which/${kind ?? ""}`, "")
  const key = keys.find((each) => whichOf(each) === which) ?? keys[0] ?? entry.key
  return <One key={key} entry={entry} id={key} keys={keys} onWhich={(next) => setWhich(whichOf(next))} onPlace={onPlace} />
}

/** "“Done”" in the titles of the map stands in straight signs, because they are code there. */
export const titleOf = ({ title }: Pick<Setting, "title">): string => title.replace(/"(.+?)"/g, "“$1”")

function One({ entry, id, keys, onWhich, onPlace }: Omit<Props, "keys"> & { id: string; keys: readonly string[]; onWhich: (key: string) => void }) {
  const { shared, is: reads } = useAround()
  const { held, is } = useHeld(id)
  const turn = useTurn(entry, id, held)
  const name = useName()
  const now = useNow()
  const [open, setOpen] = useState<"write" | "more" | null>(null)
  const title = titleOf(entry)
  const does = works(entry)
  const fixed = fixedBy(entry, held)
  const many = isMany(entry) && keys.length > 1
  const which = isMany(entry) && keys.length ? whichOf(id) : ""
  const line = held ? shows(entry.holds, held.value) : null
  const may = does && !fixed && held && turn.may !== "waits" && turn.may !== "role" && entry.holds.is !== "screen"
  const off = reads === "old" || turn.may === "away" ? offWhileAway(name) : undefined
  const back = turn.back && held?.under ? `Back to ${shows(entry.holds, held.under.value) ?? "what the files say"}` : "Put it back"
  const toggle = (part: "write" | "more"): void => setOpen(open === part ? null : part)

  const place = onPlace && placeOf(pageOfSetting(entry))
  return (
    <Line
      name={entry.key}
      title={
        <>
          {title}
          {many ? (
            <>
              {" "}
              <MenuButton label={`${title} for ${which}`} title="Choose another one" className="text-button set-which" placement="bottom-start" items={keys.map((key) => ({ id: key, label: whichOf(key), checked: key === id, onSelect: () => onWhich(key) }))}>
                for {which}
              </MenuButton>
            </>
          ) : which ? (
            <span className="set-which"> for {which}</span>
          ) : null}
          {does ? null : <Tag later>{SAY.notYet}</Tag>}
        </>
      }
      says={`${entry.says} ${entry.does}`}
      from={[
        place ? (
          <Button kind="link" onPress={() => onPlace(place.id)}>
            {place.title}
          </Button>
        ) : null,
        fixed ?? (held ? whence(held, shared, now) : is === "failed" ? "Its value could not be read" : is === "untold" ? "The factory does not say what it is set to" : null),
        !fixed && does && held && turn.may === "waits" ? `Set in ${keptIn(entry)}` : turn.may === "role" && !fixed ? "An owner can change it" : null,
        turn.back && !off ? (
          <Button kind="link" onPress={turn.back}>
            {back}
          </Button>
        ) : null,
        <Button kind="link" pressed={open === "more"} onPress={() => toggle("more")} tip={`More about ${title}`}>
          {open === "more" ? "Less" : "More"}
        </Button>,
      ]}
      below={
        <>
          {open === "write" && held ? (
            may ? (
              <Editor
                entry={entry}
                value={held.value}
                busy={turn.busy}
                onClose={() => setOpen(null)}
                onSave={(value) => void turn.turn(value).then((done) => done && setOpen(null))}
              />
            ) : (
              <Whole title={title} value={held.value} />
            )
          ) : null}
          {turn.why ? <Wrong {...turn.why} /> : null}
          {turn.ask ? <NeedsYes ask={turn.ask} /> : null}
          {open === "more" ? <More entry={entry} id={id} held={held} turn={turn} /> : null}
          {turn.weaker ? <Weaker entry={entry} now={held?.value} of={turn.weaker} onYes={turn.yes} onNo={turn.no} /> : null}
        </>
      }
    >
      {held ? (
        may ? (
          <Control entry={entry} value={held.value} onTurn={(value) => void turn.turn(value)} off={off} busy={turn.busy} onWrite={() => toggle("write")} writing={open === "write"} />
        ) : line !== null && (entry.holds.is !== "screen" || isEmpty(held.value)) ? (
          <span className="set-read">
            {fixed ? <Icon of={IconLock} size={14} /> : null}
            <span className="set-short">{line}</span>
          </span>
        ) : (
          <Button kind="bare" pressed={open === "write"} onPress={() => toggle("write")}>
            {open === "write" ? "Fold it" : "Read it"}
          </Button>
        )
      ) : null}
    </Line>
  )
}
