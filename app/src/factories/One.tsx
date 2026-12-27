// More about one factory: how it is, what it is called here and in which colour, and taking it off this device. None of it
// changes what the factory does, but its name for everybody.

import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react"
import { callsOf, useCan, useChange, useRead } from "../calls"
import type { Factory } from "../factory"
import { FactoryContext, here, removeFactory, renameFactory } from "../here"
import { goPage } from "../rooms"
import { useWhy, Wrong } from "../start/Shape"
import { say, setQuestion, showFactory } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { LastHeard } from "../ui/Trouble"
import { StateWord } from "../ui/StateMark"
import { SideSheet } from "../ui/Window"
import { COLOURS, setHue, useHue } from "./colour"
import { useConnect, type Connect } from "./connect"
import { count } from "./project"
import { roleOf } from "./roles"
import type { Seat } from "./seats"
import { Steps } from "./Steps"
import { Tile } from "./Tile"

export function One({ seat, onClose }: { seat: Seat | null; onClose: () => void }) {
  // It keeps what it shows while it goes away.
  const [last, setLast] = useState(seat)
  if (seat && seat !== last) setLast(seat)
  const shown = seat ?? last
  return (
    <SideSheet open={!!seat} onClose={onClose} title={shown?.name ?? "A factory"}>
      {seat ? seat.factory ? (
        <FactoryContext key={seat.id} value={seat.factory}>
          <Inside seat={seat} onClose={onClose} />
        </FactoryContext>
      ) : (
        <Inside key={seat.id} seat={seat} onClose={onClose} />
      ) : null}
    </SideSheet>
  )
}

function Inside({ seat, onClose }: { seat: Seat; onClose: () => void }) {
  const { factory, view, state, says, heard } = seat
  const connect = useConnect()
  /** Signing in again, or comparing a new key: the same steps as for a new one. */
  const [again, setAgain] = useState(false)
  const why = view && (view.state.is === "stopped" || view.state.is === "away") ? view.state.why : null
  const steps = connect && view && (why === "signed-out" || why === "server-unknown")

  if (again && connect && view) return <Steps connect={connect} again={view.id} onAnother={() => setAgain(false)} onClose={() => setAgain(false)} onDone={() => setAgain(false)} />
  return (
    <div className="factories-one">
      <p className="factories-state">
        <Tile id={seat.id} name={seat.name} own={view?.mark.colour} size="x" />
        <StateWord of={state} says={seat.word} />
      </p>
      {says ? <p className="factories-says">{says}</p> : null}
      {state === "away" && heard ? <LastHeard at={heard} /> : null}
      <Buttons>
        {state === "away" ? (
          <Button onPress={() => (factory ? callsOf(factory).tryNow() : view && void connect?.tryNow(view.id).catch(() => say("It could not be tried")))}>Try it now</Button>
        ) : null}
        {steps ? <Button onPress={() => setAgain(true)}>{why === "signed-out" ? "Type a new code" : "Compare its key"}</Button> : null}
        {view?.state.is === "off" && connect ? <Button onPress={() => void connect.turn(view.id, false).catch(() => say("It could not be switched on"))}>Switch it on</Button> : null}
        {factory ? (
          <Button
            onPress={() => {
              onClose()
              showFactory(factory.id)
              if (state !== "out") goPage(factory, "home")
            }}
          >
            {state === "out" ? "Sign in" : "Go there"}
          </Button>
        ) : null}
      </Buttons>
      {factory && state !== "out" ? <About seat={seat} factory={factory} /> : <Facts of={[["Where", seat.where]]} />}
      <Name seat={seat} connect={connect} />
      <Colour seat={seat} />
      <TakeAway seat={seat} connect={connect} onGone={onClose} />
    </div>
  )
}

/** What the factory says about itself and about you. What did not arrive is left out, and nothing is guessed. */
function About({ seat, factory }: { seat: Seat; factory: Factory }) {
  const me = useRead("me.get", {})
  const about = useRead("factory.about", {})
  const { data } = seat.status ?? {}
  const facts: Fact[] = [
    ["Where", seat.where],
    ...(data ? ([["Projects", data.projects.length ? data.projects.map(({ name }) => name).join(", ") : "None yet"]] as Fact[]) : []),
    ...(data?.working ? ([["At work", count(data.working, "colleague")]] as Fact[]) : []),
    ...(me.data?.person ? ([["You are", `${me.data.person.name}. ${roleOf(me.data.person.role)}`]] as Fact[]) : []),
  ]
  return (
    <>
      <Facts of={facts} />
      {about.data ? (
        <Fold>
          <Facts of={[["Version", about.data.version], ["Its day begins in", about.data.zone], ["Address", factory.seat.get().where], ...(about.data.key ? ([["Its key", <span className="factories-key">{about.data.key}</span>]] as Fact[]) : [])]} />
        </Fold>
      ) : null}
    </>
  )
}

function Name({ seat, connect }: { seat: Seat; connect: Connect | null }) {
  const { factory, view } = seat
  const [name, setName] = useState(seat.name)
  const [failed, setFailed] = useState(false)
  useEffect(() => setName(seat.name), [seat.name])
  const next = name.trim().slice(0, 40)
  const keep = (): void => {
    if (!next || next === seat.name) return
    setFailed(false)
    if (factory) renameFactory(factory, next)
    if (view && connect) void connect.rename(view.id, next).catch(() => setFailed(true))
    say(`It is called ${next} here`)
  }
  return (
    <section className="factories-part">
      <Field label="What you call it" value={name} onChange={setName} says="Only on this device. The others keep their own name for it." onEnter={keep} />
      <Buttons>
        <Button onPress={keep} off={!next ? "Type a name first." : next === seat.name ? "This is its name already." : undefined}>
          Keep this name
        </Button>
        {factory ? <ForAll name={next} factory={factory} /> : null}
      </Buttons>
      {failed ? <Wrong what="The app could not keep this name." now="Try it again in a moment." /> : null}
    </section>
  )
}

/** The name that the factory has for itself, which everybody sees who did not choose their own. */
function ForAll({ name, factory }: { name: string; factory: Factory }) {
  const can = useCan("factory.rename")
  const own = useRead("factory.about", {}).data?.name
  const rename = useChange("factory.rename")
  const why = useWhy(rename.now)
  if (can !== "yes" || !name || !own || own === name) return null
  return (
    <>
      <Button
        kind="bare"
        busy={rename.busy}
        onPress={() =>
          void rename.send({ name }, { says: "the new name" }).then(({ is }) => {
            if (is !== "done") return
            callsOf(factory).reads.look("factory.about", {})
            say(`It is called ${name} for everybody`)
          })
        }
      >
        Call it this for everybody
      </Button>
      {why ? <Wrong {...why} /> : null}
    </>
  )
}

function Colour({ seat }: { seat: Seat }) {
  const now = useHue(seat.id, seat.name, seat.view?.mark.colour)
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button")]
    const next = all[(all.indexOf(event.target as HTMLElement) + by + all.length) % all.length]
    next?.focus()
    next?.click()
  }
  return (
    <section className="factories-part">
      <h3 id="factories-colour">Its colour</h3>
      <div className="factories-colours" role="radiogroup" aria-labelledby="factories-colour" onKeyDown={keys}>
        {COLOURS.map(({ hue, name }) => (
          <button key={hue} className="tile" type="button" role="radio" aria-checked={hue === now} aria-label={name} title={name} tabIndex={hue === now ? 0 : -1} style={{ "--tile-hue": hue } as CSSProperties} onClick={() => setHue(seat.id, hue)} />
        ))}
      </div>
    </section>
  )
}

function TakeAway({ seat, connect, onGone }: { seat: Seat; connect: Connect | null; onGone: () => void }) {
  const { factory, view, name } = seat
  const [failed, setFailed] = useState(false)
  if (factory === here)
    return (
      <section className="factories-part">
        <p className="factories-says">These pages come from this factory, so it always stands in the list.</p>
      </section>
    )
  if (!factory && !connect) return null
  const go = async (): Promise<void> => {
    setFailed(false)
    if (view && connect) {
      const said = await connect.remove(view.id).catch(() => "failed" as const)
      if (said === "failed") return setFailed(true)
      if (!said) return
      if (factory) removeFactory(factory.id)
      onGone()
      return say(!said.erasedHere ? `${name} could not be taken out of the list for good, and can be back after a restart` : said.signedOutThere ? `${name} is off this device, and this device is signed out there` : `${name} is off this device. It did not answer, so an owner has to sign this device out there`)
    }
    if (factory) removeFactory(factory.id)
    onGone()
    say(`${name} is off this device`)
  }
  return (
    <section className="factories-part">
      <Buttons>
        <Button
          onPress={() =>
            // The app asks itself, because no page may take a factory out of its list.
            view && connect
              ? void go()
              : setQuestion({
                  title: `Take ${name} off this device?`,
                  text: "The factory goes on with all its work, and nothing is deleted there. To come back you need to sign in again.",
                  yes: "Take it off",
                  no: "Keep it",
                  run: () => void go(),
                })
          }
        >
          Take it off this device…
        </Button>
      </Buttons>
      {failed ? <Wrong what="It could not be taken off." now="Nothing changed. Try it again in a moment." /> : null}
    </section>
  )
}
