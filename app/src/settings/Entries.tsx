// The settings of one page: those that people change often, all others behind one press, and what does nothing yet.

import { usePick } from "../remember"
import { Fold } from "../ui/Facts"
import { Section } from "../ui/Page"
import { useKeysOf } from "./around"
import { useLevels } from "./levels"
import { Lines } from "./Line"
import { entriesOf, works, type Setting } from "./map"
import { placeOf, type PlaceId } from "./places"
import { Row } from "./Row"
import { Values } from "./Values"

/** So many rows stand open. More than that would hide what follows below them. */
const FEW = 6
const isOn = (value: unknown): value is boolean => typeof value === "boolean"

type Props = {
  page: PlaceId
  title?: string
  /** Already on the page in another form. */
  without?: readonly string[]
  /** These stand first and open, beside those that the map marks as quick. */
  first?: readonly string[]
  /** Said when no setting of this page can be set. */
  none?: string
}

export function Entries({ page, title = "Settings", without = [], first = [], none = "Nothing here can be set yet. What is planned stands below." }: Props) {
  const levels = useLevels()
  const [open, setOpen] = usePick<boolean>(`settings/open/${page}`, false, isOn)
  const [late, setLate] = usePick<boolean>(`settings/late/${page}`, false, isOn)
  const all = entriesOf(page).filter(({ key }) => !without.includes(key))
  if (!all.length) return null
  const now = all.filter(works)
  const later = all.filter((entry) => !works(entry))
  const early = now.filter((entry) => entry.quick || first.includes(entry.key))
  const shown = early.length ? early : now.length <= FEW ? now : []
  const rest = now.filter((entry) => !shown.includes(entry))
  const label = placeOf(page)!.title
  return (
    <Section title={title}>
      <Values>
        {now.length ? null : <p className="set-news">{none}</p>}
        {shown.length ? <Rows of={shown} label={label} /> : null}
        {rest.length ? (
          <Fold key={`all ${open}`} name={shown.length ? `${rest.length} more` : `All ${rest.length} settings of this page`} open={open} onTurn={setOpen}>
            <Rows of={rest} label={`More: ${label}`} />
          </Fold>
        ) : null}
        {later.length ? (
          <Fold key={`later ${levels} ${late}`} name={later.length === 1 ? "One that does nothing yet" : `${later.length} that do nothing yet`} open={levels || late} onTurn={setLate}>
            <Rows of={later} label={`Later: ${label}`} />
          </Fold>
        ) : null}
      </Values>
    </Section>
  )
}

export function Rows({ of, label, onPlace }: { of: readonly Setting[]; label: string; onPlace?: (page: string) => void }) {
  const keysOf = useKeysOf()
  return (
    <Lines label={label}>
      {of.map((entry) => (
        <Row key={entry.key} entry={entry} keys={keysOf(entry.key)} onPlace={onPlace} />
      ))}
    </Lines>
  )
}
