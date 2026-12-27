// All factories that this device knows: where they run, how they are, and the way to one more.

import { useState } from "react"
import { useTabScroll } from "../remember"
import type { ScreenProps } from "../tabs"
import { IconPlus } from "@tabler/icons-react"
import { useNow } from "../format"
import { Button } from "../ui/Button"
import { Page, PageHead } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateWord } from "../ui/StateMark"
import { sayWhen } from "../ui/When"
import { howMany } from "../words"
import { Add } from "./Add"
import { adding } from "./adding"
import { One } from "./One"
import { useSeats, type Seat } from "./seats"
import { Tile } from "./Tile"
import { useStore } from "../store"
import "../styles/start.css"
import "../styles/factories.css"

/** What it works on, where it is, and since when nothing is heard of it. Everything else stands in its own view. */
const saysOf = ({ projects, where, state, heard }: Seat, now: number): string =>
  [projects ? howMany(projects, "project") : "", where, state === "away" ? (heard ? `Last heard at ${sayWhen(heard, now)}` : "Not heard since you opened this window") : ""].filter(Boolean).join(". ")

export function List({ tabId }: ScreenProps) {
  const seats = useSeats()
  const now = useNow()
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const add = useStore(adding, (open) => open)
  const [open, setOpen] = useState<string | null>(null)
  const one = seats.find(({ id }) => id === open) ?? null
  return (
    <div className="factories" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title="Factories" says="Each one is a team with its own work, on any computer you can reach." act={add ? undefined : <Button icon={IconPlus} onPress={() => adding.set(true)}>Add a factory</Button>} />
        {add ? <Add seats={seats} onClose={() => adding.set(false)} onOpen={setOpen} /> : null}
        <div className="factories-list">
          <RowList label="Factories">
            {seats.map((seat) => (
              <Row key={seat.id} lead={<Tile id={seat.id} name={seat.name} own={seat.view?.mark.colour} />} title={seat.name} says={saysOf(seat, now)} end={<StateWord of={seat.state} says={seat.word} />} onOpen={() => setOpen(seat.id)} />
            ))}
          </RowList>
        </div>
      </Page>
      <One seat={one} onClose={() => setOpen(null)} />
    </div>
  )
}
