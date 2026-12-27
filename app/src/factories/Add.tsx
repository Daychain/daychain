// One more factory. Three ways: a project on this computer, another computer over ssh, or something that somebody sent.

import { useState } from "react"
import { openPage } from "../ask/confirm"
import { useCan } from "../calls"
import { FactoryContext } from "../here"
import { inApp } from "../../../shell/ui/calls"
import { goStart } from "../start/begun"
import { readTyped } from "../start/typed"
import { isNear, THIS } from "../start/where"
import type { Factory } from "../factory"
import { showFactory } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { SAY } from "../words"
import { useConnect } from "./connect"
import type { Seat } from "./seats"
import { Steps } from "./Steps"

type Way = "here" | "ssh" | "sent"

export function Add({ seats, onClose, onOpen }: { seats: readonly Seat[]; onClose: () => void; onOpen: (id: string) => void }) {
  const near = seats.find(({ factory, state }) => factory && state !== "out" && isNear(factory))?.factory ?? null
  return near ? (
    <FactoryContext value={near}>
      <Near near={near} onClose={onClose} onOpen={onOpen} />
    </FactoryContext>
  ) : (
    <Where near={null} onClose={onClose} onOpen={onOpen} />
  )
}

/** A new project belongs to the factory of this computer, when it runs here and this person may make one. */
function Near({ near, onClose, onOpen }: { near: Factory; onClose: () => void; onOpen: (id: string) => void }) {
  const may = useCan("projects.create")
  return <Where near={may === "yes" ? near : null} onClose={onClose} onOpen={onOpen} />
}

function Where({ near, onClose, onOpen }: { near: Factory | null; onClose: () => void; onOpen: (id: string) => void }) {
  const connect = useConnect()
  const [chosen, setChosen] = useState<Way | null>(null)
  const way = chosen ?? (near ? "here" : connect ? "ssh" : "sent")
  const [typed, setTyped] = useState("")
  /** What goes on with the steps. Null: nothing was begun. */
  const [going, setGoing] = useState<string | null>(null)
  const words = typed.trim()
  const read = readTyped(words, location.origin)
  /** The app goes there itself, once the certificate of that address is good. Without one, on this computer, a browser shows it. */
  const inside = connect !== null && read?.is === "elsewhere" && read.url.startsWith("https:")

  if (going !== null && connect)
    return (
      <Steps
        connect={connect}
        typed={going}
        onAnother={() => setGoing(null)}
        onClose={onClose}
        onDone={(id) => {
          onClose()
          onOpen(id)
        }}
      />
    )

  const go = (): void => {
    if (way === "here" && near) {
      onClose()
      showFactory(near.id)
      goStart(near)
    } else if (way === "ssh" && connect && words) setGoing(words)
    else if (way === "sent" && read?.is === "elsewhere") inside ? setGoing(words) : openPage(read.url)
  }
  const off = way === "here" ? undefined : !words ? (way === "ssh" ? "Type its address first." : "Paste the address first.") : way === "sent" && read?.is !== "elsewhere" ? "This is not the address of another factory." : undefined
  /** Said below the field, as soon as it is clear what was pasted. */
  const about =
    way !== "sent" || !words
      ? null
      : read?.is === "elsewhere"
        ? inside
          ? `This leads to ${read.host}.`
          : `This leads to ${read.host}. It opens in a window of its own with its own sign-in, because a page can only talk to the factory that it comes from.`
        : read?.is === "code"
          ? "A code counts at the factory that made it. Open the address of that factory, and type the code there."
          : read?.is === "own"
            ? "This leads to the factory that you see here already."
            : null

  return (
    <section className="factories-box" aria-label="Where does it run?">
      <h2>Where does it run?</h2>
      <Choices
        label="Where does it run?"
        value={way}
        onChoose={(next) => {
          setChosen(next as Way)
          setTyped("")
        }}
        of={[
          ...(near ? [{ id: "here", title: `On ${THIS}`, says: "For a new project. You choose the folder." }] : []),
          {
            id: "ssh",
            title: "On another computer",
            says: "You log in there with ssh, as you do now.",
            inside: connect ? (
              <Field label="The other computer" value={typed} onChange={setTyped} example="name@computer" says="As you would write it behind ssh. A name from your ssh settings works too." onEnter={go} />
            ) : (
              <p className="factories-says">{inApp() ? "This version of the app cannot do this yet. If that factory has an address of its own, take the last way." : "A page in a browser cannot log in to another computer. The Daychain app can, with the ssh that you have. If that factory has an address of its own, take the last way."}</p>
            ),
          },
          {
            id: "sent",
            title: "Somebody gave me a link",
            says: "An address, or a code from another person.",
            inside: (
              <>
                <Field label="The address or the link" value={typed} onChange={setTyped} example="https://…" onEnter={go} wrong={words.length > 9 && !read ? "This is not an address that can be used. It has to begin with https://" : undefined} />
                {about ? <p className="factories-says">{about}</p> : null}
              </>
            ),
          },
        ]}
      />
      <Buttons>
        {way === "ssh" && !connect ? null : (
          <Button kind="main" onPress={go} off={off}>
            {way === "sent" && !inside && read?.is === "elsewhere" ? `Open ${read.host}` : "Go on"}
          </Button>
        )}
        <Button kind="bare" onPress={onClose}>
          {SAY.neverMind}
        </Button>
      </Buttons>
    </section>
  )
}
