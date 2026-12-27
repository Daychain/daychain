// The newer version: what is in it, what became of what you said, and what happens when you use it. Going back after it is a
// part of it, and stands here as long as the factory can do it.

import { useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import type { ChangeName } from "../calls"
import { useRead } from "../calls"
import { useTrial } from "../every/trial"
import { useImprovements } from "../improve/read"
import { MARK, stands } from "../improve/words"
import { useNow } from "../format"
import { useFactory } from "../here"
import { usePlaces } from "../goals"
import { useOpen } from "../place"
import { Unread } from "../people/Unread"
import { Line, Lines } from "../settings/Line"
import { Wrong } from "../start/Shape"
import { THIS } from "../start/where"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark, StateWord } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { notesIn, type NewerNow } from "./update"
import { useDoes } from "./read"
import { withoutCommands } from "./said"
import { Steps } from "./Steps"
import { Sure } from "./Sure"
import type { Output } from "./words"
import { offUntil, Would } from "./Would"

type Settings = Output<"factory.settings">
const NOTHING = {} as const
export const SILENT = "The factory changes over and does not answer for a minute or two. That is part of it, and this page goes on by itself."

const useWouldInstall = (of: NewerNow) => useTrial(of.offer && !of.keeps && !of.working && of.install.drawn ? ("updates.install" as ChangeName) : null, of.offer ? { version: of.offer.newest } : null, null)

export function Newer({ of, settings }: { of: NewerNow; settings: Settings | null }) {
  const { check, offer, keeps, install, working } = of
  const would = useWouldInstall(of)
  const { now } = install
  return (
    <>
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
      {install.why ? <Wrong what={withoutCommands(install.why.what)} now={install.why.now} /> : null}
      {working ? <Steps job={working} title={working.operation === "updates.install" ? "Changing over" : working.operation === "updates.go_back" ? "Going back" : "A copy is put back"} silent={SILENT} /> : null}
      {check?.is === "old" ? <LastHeard at={check.at} /> : null}
      {of.silent ? (
        <Silent settings={settings} />
      ) : check?.is === "loading" ? (
        <Loading shape="list" what="Newer versions" />
      ) : check?.is === "failed" ? (
        <Unread title="Whether there is a newer version could not be asked" why={{ ...check.why, detail: withoutCommands(check.why.detail) }} holds="Your own version. Nothing about it changed." />
      ) : offer && keeps ? (
        <Lines label="The newer version">
          <Line title={`Version ${offer.newest} is ready beside yours`} says="You keep your version. It asks you nothing until you want it.">
            <Button onPress={() => of.keep(false)}>Look at it again</Button>
          </Line>
        </Lines>
      ) : offer ? (
        <>
          <Section title="What is new">
            {notesIn(offer.notes).length ? (
              <ul className="product-lines">
                {notesIn(offer.notes).map((line, i) => (
                  <li key={i} dir="auto">
                    {line}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="product-quiet">Nobody wrote down what is new in it.</p>
            )}
          </Section>
          <Said />
          {working ? null : (
            <Section title="When you use it">
              <Would of={would} />
              {offer.safe ? null : <p className="product-note">After this one there is no way back to your version.</p>}
            </Section>
          )}
        </>
      ) : check?.data ? (
        <div className="product-bare">
          <StateWord of="done" says="You have the newest version" />
          <p>Whenever you open this page, we look whether there is a newer one.</p>
        </div>
      ) : null}
      <GoBack />
    </>
  )
}

/** The two answers, at the bottom of the page. */
export function NewerFoot({ of }: { of: NewerNow }) {
  const { offer, keeps, install, working, check } = of
  const would = useWouldInstall(of)
  if (!offer || keeps || working || install.now.is === "asks" || !install.drawn) return null
  const use = async (): Promise<void> => {
    const end = await install.send({ version: offer.newest }, { says: "changing over" })
    if (end.is === "done") say(`You use version ${offer.newest} now`)
  }
  return (
    <div className="product-foot">
      <p>You get one more look, in a window of {THIS}.</p>
      <Buttons>
        <Button onPress={() => (of.keep(true), say("You keep your version"))}>
          Keep my version
        </Button>
        <Button kind="answer" busy={install.busy} off={install.off ?? offUntil(would) ?? (check?.is === "old" ? "The factory does not answer." : undefined)} onPress={() => void use()}>
          Use version {offer.newest}…
        </Button>
      </Buttons>
    </div>
  )
}

/** What this person said about Daychain, and what became of it. Nobody claims that a version has it: it is as the list says. */
function Said() {
  const factory = useFactory()
  return usePlaces(factory).map(({ project }) => (project.can.includes("improvements.settings") ? <SaidIn key={project.id} project={project.id} /> : null))
}
function SaidIn({ project }: { project: string }) {
  const now = useNow()
  const open = useOpen()
  const itself = useRead("improvements.settings", { project }).data?.daychain === true
  const mine = useImprovements(itself ? project : null, { mine: true, about: "daychain" })
  const all = mine.data?.items ?? []
  if (!all.length) return null
  return (
    <Section title="What you said about Daychain">
      <RowList label="What you said about Daychain">
        {all.map((one) => (
          <Row key={one.id} lead={<StateMark of={MARK[one.state]} quiet />} title={<bdi>{one.title}</bdi>} says={stands(one, now)} onOpen={() => open(`improvement:${one.id}`, { ws: project, beside: true })} />
        ))}
      </RowList>
    </Section>
  )
}

/** Going back to the version before. It is only there while the factory still has everything for it. */
function GoBack() {
  const back = useDoes("updates.go_back")
  const [open, setOpen] = useState(false)
  const could = useTrial(back.drawn ? ("updates.go_back" as ChangeName) : null, NOTHING, null)
  if (could.is !== "there" || !could.trial.possible) return null
  return (
    <Section title="Going back">
      <Lines label="Going back">
        <Line title="The version before is kept" says="Everything as it was just before you changed over. What happened since then is set aside.">
          <Button off={back.off} onPress={() => setOpen(true)}>
            Go back to it…
          </Button>
        </Line>
      </Lines>
      <Sure open={open} onClose={() => setOpen(false)} title="Go back to the version before?" name="updates.go_back" input={NOTHING} of={back} yes="Go back" says="going back" steps="Going back" silent={SILENT} onDone={() => say("You have the version before again")} />
    </Section>
  )
}

const ADDRESS = /^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/
/** Nobody told this factory where newer versions are listed. It says so, and an owner can. */
function Silent({ settings }: { settings: Settings | null }) {
  const change = useDoes("factory.change_settings")
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(settings?.updatesFrom ?? "")
  const address = text.trim()
  const right = ADDRESS.test(address)
  return (
    <>
      <Lines label="Newer versions">
        <Line title="This factory looks for no newer versions" says="It asks nobody outside. When you tell it where they are listed, it looks there, and takes only what Daychain has signed.">
          {change.drawn ? (
            <Button off={change.off} onPress={() => setOpen(true)}>
              Let it look…
            </Button>
          ) : null}
        </Line>
      </Lines>
      <Sure open={open} onClose={() => setOpen(false)} title="Where are newer versions listed?" name="factory.change_settings" input={right ? { updatesFrom: address } : null} of={change} yes="Look there" says="the address" off={right ? undefined : "Write the address first."} onDone={() => say("We look there from now on")}>
        <Field label="The address of the list" type="url" first value={text} example="https://downloads.example.com/daychain" onChange={setText} says="It learns nothing about your factory." wrong={address && !right ? "It begins with https:// and has nothing behind a question mark." : undefined} />
      </Sure>
    </>
  )
}
