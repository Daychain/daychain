// Who may say yes to what: the table of the roles, and who is asked in particular.

import { IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange } from "../calls"
import { useWhy, Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices, Switch } from "../ui/Choices"
import { PersonFace } from "../ui/Faces"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { ABOUT, decidesOf, MAY, roleIs, sayNames, type About, type Person } from "./team"

/** So many names show before somebody is looked for. */
const SHOWN = 6
const COLUMNS = ["Owner", "Member", "Viewer"] as const

export function Decides({ people, owner }: { people: readonly Person[]; owner: boolean }) {
  const [open, setOpen] = useState(false)
  const name = useName()
  const can = useCan("people.assign")
  // Only a factory that tells who was named can be asked who it is. Nothing is guessed for the others.
  const known = people.some((person) => decidesOf(person) !== null)
  const named = (about: About): string[] => people.filter((person) => decidesOf(person)?.includes(about)).map((person) => person.name)
  return (
    <Section title="Who may say yes to what">
      <table className="people-may">
        <thead>
          <tr>
            <td />
            {COLUMNS.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MAY.map(([what, ...may]) => (
            <tr key={what}>
              <th scope="row">{what}</th>
              {may.map((yes, i) => (
                <td key={COLUMNS[i]}>{yes ? <><StateMark of="done" quiet /><span className="sr-only">Yes</span></> : "No"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="people-says">A role counts on all devices of somebody at once, and for the outside agents that work for them.</p>
      {known && ABOUT.some(({ id }) => named(id).length) ? (
        <ul className="people-named" aria-label="Who is asked in particular">
          {ABOUT.filter(({ id }) => named(id).length).map(({ id, name: about }) => (
            <li key={id}>
              <b>{about}</b> goes to {sayNames(named(id), 3)}.
            </li>
          ))}
        </ul>
      ) : null}
      {owner && people.length && (can === "yes" || can === "away") ? (
        <Buttons>
          <Button off={can === "away" ? offWhileAway(name) : undefined} onPress={() => setOpen(true)}>
            Say who is asked…
          </Button>
        </Buttons>
      ) : null}
      <Name open={open} people={people} known={known} onClose={() => setOpen(false)} />
    </Section>
  )
}

/** Somebody who answers questions of one kind, for a factory where not every owner should be asked about everything. */
function Name({ open, people, known, onClose }: { open: boolean; people: readonly Person[]; known: boolean; onClose: () => void }) {
  const [about, setAbout] = useState<About | null>(null)
  const [picked, setPicked] = useState<readonly string[]>([])
  const [find, setFind] = useState("")
  const assign = useChange("people.assign")
  const why = useWhy(assign.now)
  // Somebody who only looks cannot answer, so nobody can name them.
  const able = people.filter(({ role }) => role !== "viewer")
  const words = find.trim().toLowerCase()
  const fits = able.filter((person) => picked.includes(person.id) || person.name.toLowerCase().includes(words))
  // Thirty names would push away everything else in the window. The chosen ones always stand there.
  const shown = [...fits].sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || Number(b.role === "owner") - Number(a.role === "owner") || a.name.localeCompare(b.name)).slice(0, Math.max(SHOWN, picked.length))
  const choose = (id: string): void => {
    setAbout(id as About)
    setPicked(able.filter((person) => decidesOf(person)?.includes(id as About)).map((person) => person.id))
    assign.again()
  }
  const keep = async (): Promise<void> => {
    if (!about) return
    const end = await assign.send({ about, people: [...picked] }, { says: "who is asked" })
    if (end.is !== "done") return
    const names = able.filter(({ id }) => picked.includes(id)).map((person) => person.name)
    say(names.length ? `${sayNames(names, 3)} ${names.length === 1 ? "is" : "are"} asked now` : "Any owner is asked now")
    onClose()
  }
  const inside = (
    <div className="people-pick">
      {able.length > 8 ? <Field label="Find somebody" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="A name" /> : null}
      <RowList label="Who is asked">
        {shown.map((person) => (
          <Row
            key={person.id}
            lead={<PersonFace name={person.name} quiet />}
            title={person.name}
            says={roleIs(person.role).name}
            act={<Switch label={`Ask ${person.name}`} on={picked.includes(person.id)} onTurn={(on) => setPicked((now) => (on ? [...now, person.id] : now.filter((id) => id !== person.id)))} />}
          />
        ))}
      </RowList>
      {fits.length > shown.length ? <p className="people-says">And {fits.length - shown.length} more. Type a name to find them.</p> : null}
    </div>
  )
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Who is asked about what"
      foot={
        <Buttons>
          <Button kind="main" busy={assign.busy} off={about ? undefined : "Choose first what it is about."} onPress={() => void keep()}>
            {picked.length || !about ? "Ask them" : "Ask any owner"}
          </Button>
          <Button onPress={onClose}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <p className="people-lead">Without a name, any owner is asked. Whoever you name is asked instead, and an owner can still answer.{known ? "" : " This factory does not tell yet whom it asks now, so what you choose here takes the place of that."}</p>
      <Choices label="About what" value={about} onChoose={choose} of={ABOUT.map(({ id, name, says }) => ({ id, title: name, says, inside }))} />
      {why ? <Wrong what={why.what} now={why.now} /> : null}
    </Window>
  )
}
