// Moving everything to another computer. Until the factory can do it in one go, it is a copy that is put back over there: the
// steps stand here in the order in which they are done.

import { useState } from "react"
import { Line, Lines } from "../settings/Line"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { SILENT } from "./Newer"
import { useDoes } from "./read"
import { Sure } from "./Sure"

/** The same as the service takes: a name and an address, without anything that a shell would read. */
const LOGIN = /^[a-z_][a-z0-9_.-]*@[A-Za-z0-9.:[\]-]+$/i

export function Moving() {
  const move = useDoes("factory.move")
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const to = text.trim()
  const right = LOGIN.test(to)
  return (
    <Section title="To another computer">
      {move.drawn ? (
        <>
          <Lines label="To another computer">
            <Line title="Move everything" says="The factories, the record and the vault go there. This computer can then never start their work again.">
              <Button off={move.off} onPress={() => (setText(""), setOpen(true))}>
                Move it…
              </Button>
            </Line>
          </Lines>
          <Sure open={open} onClose={() => setOpen(false)} title="Move the factory to another computer?" name="factory.move" input={right ? { to } : null} of={move} yes="Move it" says="moving the factory" off={right ? undefined : "Write first where it goes."} steps="The factory moves" silent={SILENT} onDone={() => say("The factory is on the other computer")}>
            <Field label="Your sign-in on the new computer" first value={text} example="anna@new.example.com" onChange={setText} wrong={to && !right ? "Write it like this: anna@new.example.com" : undefined} />
          </Sure>
        </>
      ) : (
        <>
          <ol className="product-lines">
            <li>Choose a folder on a disk that you can take with you, make a recovery word, and make a copy.</li>
            <li>Connect the disk to the other computer, set up Daychain there, and choose the same folder on this page.</li>
            <li>Put the copy back there. Its keys open with the recovery word.</li>
            <li>Let the factory here rest from then on, so that never two of them do the same work.</li>
          </ol>
          <Fold>
            <p>The recovery word is never typed in the app, because it opens every key. On the other computer, in a terminal:</p>
            <pre className="product-code">daychain backups:open-keys</pre>
          </Fold>
        </>
      )}
    </Section>
  )
}
