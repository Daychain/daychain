import { IconBookmark, IconTrash } from "@tabler/icons-react"
import { useState } from "react"
import { useFactory } from "../here"
import { useStore } from "../store"
import { say, setArranging, useUi } from "../ui"
import { Button, Buttons, IconButton } from "../ui/Button"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Row, RowList } from "../ui/Row"
import { Window } from "../ui/Window"
import { dropLayout, keepLayout, keptLayouts } from "./layouts"

const LONGEST = 60

/** Gives the panes a name, and lists what was kept so far. The ready ones stand in the menu "Arrange" with these. */
export function Arrangements() {
  const { bench } = useFactory()
  const open = useUi((state) => state.arranging)
  const kept = useStore(keptLayouts, (all) => all)
  const [name, setName] = useState("")
  const next = name.trim().slice(0, LONGEST)
  const close = () => setArranging(false)
  const keep = () => {
    if (!next) return
    keepLayout(next, bench.space().root, bench.store.get().ws)
    setName("")
    close()
    say(`Kept as “${next}”. It stands under Arrange`)
  }
  return (
    <Window open={open} onClose={close} title="Keep this arrangement">
      <Field label="Name" value={name} onChange={setName} example="Morning look" says={kept.some((each) => each.name === next) ? "You have one with this name. This one takes its place." : "The panes and their tabs as you see them now. One click brings them back."} first onEnter={keep} />
      <Buttons>
        <Button kind="main" onPress={keep} off={next ? undefined : "Type a name first."}>
          Keep it
        </Button>
      </Buttons>
      {kept.length ? (
        <RowList label="Arrangements you kept">
          {kept.map((layout) => (
            <Row
              key={layout.id}
              lead={<Icon of={IconBookmark} />}
              title={layout.name}
              onOpen={() => {
                close()
                bench.applyKept(layout)
                say(`Arranged as “${layout.name}”`, false)
              }}
              act={<IconButton icon={IconTrash} label={`Remove “${layout.name}”`} onPress={() => (dropLayout(layout.id), say(`“${layout.name}” is removed`))} />}
            />
          ))}
        </RowList>
      ) : null}
    </Window>
  )
}
