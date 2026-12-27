// Which colleagues may use something of a service. Those who judge the work get it only when somebody names them here, and the
// one who tries the product like a customer never does: it is to see the product and nothing else.

import { useState } from "react"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Row, RowList } from "../ui/Row"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { BUILD, colleague, JUDGE } from "./say"

type Props = { title: string; roles: readonly string[]; busy?: boolean; onKeep: (roles: string[]) => void; onClose: () => void }

export function Who({ title, roles, busy, onKeep, onClose }: Props) {
  const [chosen, setChosen] = useState<readonly string[]>(roles)
  const same = chosen.length === roles.length && chosen.every((role) => roles.includes(role))
  const more = chosen.some((role) => !roles.includes(role))
  return (
    <Window
      open
      onClose={onClose}
      title="Who may use it"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} off={!chosen.length ? "Choose one colleague at least, or switch it off." : same ? "Nothing is different yet." : undefined} onPress={() => onKeep([...chosen])}>
            {more ? "Allow it this…" : "Keep it like this"}
          </Button>
          <Button onPress={onClose}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <p className="connect-says">{title}</p>
      <Pick roles={chosen} onChange={setChosen} />
    </Window>
  )
}

/** The same choice inside another form. */
export function Pick({ roles, onChange }: { roles: readonly string[]; onChange: (roles: readonly string[]) => void }) {
  const line = (role: string) => {
    const { name, does } = colleague(role)
    return <Row key={role} title={name} says={does} act={<Switch label={name} on={roles.includes(role)} onTurn={(on) => onChange(on ? [...roles, role] : roles.filter((each) => each !== role))} />} />
  }
  return (
    <>
      <h3 className="connect-part">Those who look, plan and build</h3>
      <RowList label="Those who look, plan and build">{BUILD.map(line)}</RowList>
      <h3 className="connect-part">Those who judge the work</h3>
      <p className="connect-says">What stands in a service can be written by anybody. Whoever judges the work should not be talked into something there, so they get it only when you say so.</p>
      <RowList label="Those who judge the work">{JUDGE.map(line)}</RowList>
    </>
  )
}
