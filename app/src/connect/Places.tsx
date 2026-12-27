// In which projects a service is connected. Each project has its own files, so each is asked on its own, and each gets its own yes.

import { useAround } from "../settings/around"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { connection, looking } from "./asked"
import { HOW, sayMay, type Connection } from "./say"
import { isThere, useAll } from "./use"
import { useCanSoon } from "../change/soon"

export function Places({ of }: { of: Connection }) {
  const { project, projects } = useAround()
  if (projects.length < 2) return null
  return (
    <Section title="For which projects">
      <RowList label="For which projects">
        {projects.map((each) => (
          <Place key={each.id} of={of} id={each.id} name={each.name} here={each.id === project?.id} />
        ))}
      </RowList>
    </Section>
  )
}

function Place({ of, id, name, here }: { of: Connection; id: string; name: string; here: boolean }) {
  const { choose } = useAround()
  const { can, list } = useAll("connectors.list", here ? null : { project: id }, id)
  const mayLook = isThere(useCanSoon("connectors.look", id))
  const there = here ? of : (list.data?.items.find((each) => each.id === of.id) ?? null)
  const go = (then: () => void): void => {
    connection.set(null)
    choose(id)
    then()
  }
  if (!here && !isThere(can)) return <Row lead={<StateMark of="todo" quiet />} title={name} says="You cannot see what is connected there" />
  if (!here && list.is === "failed") return <Row lead={<StateMark of="away" quiet />} title={name} says="What is connected there could not be read" />
  if (there) return <Row lead={<StateMark of={HOW[there.state].mark} quiet />} title={name} says={here ? "This is the one you look at" : there.state === "ready" ? sayMay(there.tools) : HOW[there.state].says} act={here ? undefined : <Button onPress={() => go(() => connection.set(of.id))}>Look<span className="sr-only"> at it in {name}</span></Button>} />
  // Only a service of Daychain's own list can be found again by its name. Of any other the factory does not say the address here.
  const known = of.from === "daychain"
  return <Row lead={<StateMark of="todo" quiet />} title={name} says={list.is === "loading" ? "One moment" : known ? "Not connected" : "Not connected. There you paste its address once more"} act={list.data && known && mayLook ? <Button onPress={() => go(() => looking.set({ what: "service", at: of.id, title: of.name }))}>Connect it there…</Button> : undefined} />
}
