// What Daychain is, in one look, and the three ways in: set it up, look at the example, or join somebody.

import { useEffect, useRef, useState } from "react"
import { useCan, useChange, useStatus } from "../calls"
import { useFactory } from "../here"
import { useStore } from "../store"
import { BrandMark } from "../ui/BrandMark"
import { Button } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Code } from "./Code"
import { EXAMPLE } from "./begun"
import { Away, Goes, useWhy, Wrong } from "./Shape"
import { isNear, whereIs } from "./where"

/** One of each kind, as they are in every factory. */
const TEAM = ["foreman-1", "planner-1", "coder-1", "tester-1", "reviewer-1", "user_tester-1", "senior-1", "explorer-1"]

export function Welcome({ onSetUp, onLook }: { onSetUp: () => void; onLook: () => void }) {
  const factory = useFactory()
  const signedIn = useStore(factory.login, ({ token }) => !!token)
  const looking = useStore(factory.login, ({ offered }) => !!offered)
  const note = useStore(factory.login, ({ note }) => note)
  const [code, setCode] = useState(false)
  if (code) return <Code onClose={() => setCode(false)} />
  return (
    <>
      <span className="start-brand">
        <BrandMark size={48} />
      </span>
      <div className="start-faces" aria-hidden="true">
        {TEAM.map((id, i) => (
          <AgentFace key={id} id={id} name="" state={i % 3 ? "working" : "idle"} size="x" quiet />
        ))}
      </div>
      <h1>A team that works for you</h1>
      <p className="start-says">You say what you want to be true for your customers. The team plans it, makes it, tries it, and shows you proof. You decide what is yours to decide, and nothing else.</p>
      {signedIn ? (
        <Ways onSetUp={onSetUp} onLook={onLook} />
      ) : looking ? (
        <Goes>One moment. The factory is asked about the link that you opened.</Goes>
      ) : (
        <>
          {note ? <Wrong what={note} /> : null}
          <div className="start-ways">
            <Button kind="main" onPress={() => setCode(true)}>
              I have a link or a code
            </Button>
          </div>
          {isNear(factory) ? (
            // The words of `daychain up` and of README.md. The token itself is nowhere on this page: only who can read the file gets in.
            <p className="start-quiet">
              You are not signed in at this factory yet. To sign in, press “I have a link or a code” and paste the token of this computer. On a Mac, this copies it without showing it:
              <br />
              <code>pbcopy &lt; ~/.local/state/daychain/control/desktop.token</code>
              <br />
              Anywhere else, copy the one line in that file. Whoever has the token is an owner here. Whoever looks after it can give you a code, too.
            </p>
          ) : (
            <p className="start-quiet">
              You are not signed in at this factory yet. Whoever looks after it can give you a link or a code. On a server of your own: <code>sudo daychain server:invite</code>
            </p>
          )}
        </>
      )}
      {signedIn ? (
        <p className="start-quiet">
          The factory runs on {whereIs(factory)}. What a model has to see goes to who makes that model, and to nobody else.{" "}
          <Button kind="link" onPress={() => setCode(true)}>
            I have a link or a code from somebody
          </Button>
        </p>
      ) : null}
    </>
  )
}

function Ways({ onSetUp, onLook }: { onSetUp: () => void; onLook: () => void }) {
  const status = useStatus()
  const mayMake = useCan("projects.create")
  const mayShow = useCan("projects.restore")
  const show = useChange("projects.restore")
  const why = useWhy(show.now)
  const lead = useRef<HTMLButtonElement | null>(null)
  const ready = mayMake === "yes"
  // Nobody has pressed anything yet, so Return does what is meant first. Whoever is somewhere else already is left there.
  useEffect(() => {
    if (ready && (!document.activeElement || document.activeElement === document.body)) lead.current?.focus({ preventScroll: true })
  }, [ready])

  if (status.is === "away")
    return <Away />
  return (
    <>
      <div className="start-ways">
        {ready ? (
          <Button kind="main" ref={lead} onPress={onSetUp}>
            Set it up
          </Button>
        ) : null}
        {mayShow === "yes" ? (
          <Button
            busy={show.busy}
            onPress={() =>
              void show.send({ project: EXAMPLE }, { says: "the example" }).then(({ is }) => {
                if (is === "done") onLook()
              })
            }
          >
            Look around with an example first
          </Button>
        ) : null}
      </div>
      {mayMake === "role" ? <p className="start-quiet">You can look here. An owner of this factory adds the first project.</p> : null}
      {why ? <Wrong {...why} /> : null}
    </>
  )
}
