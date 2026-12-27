// The computer that the factory runs on: which version, copies for safety, memory, what is wrong with it, and its log.

import { lazy, Suspense, useState } from "react"
import { useName } from "../ask/name"
import { useCalls, useCan, useList, useRead } from "../calls"
import { useDoingSoon, useReadSoon } from "../change/soon"
import { openOperation } from "../every/open"
import { useTrial } from "../every/trial"
import { plural, useNow } from "../format"
import { useFactory } from "../here"
import { native, saveAs } from "../native"
import { goPage } from "../rooms"
import { sizeOf } from "../start/folder"
import { isNear } from "../start/where"
import { useStore } from "../store"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { sayWhen, When } from "../ui/When"
import { SideSheet } from "../ui/Window"
import { doctorOf } from "./doctor"
import { Entries } from "./Entries"
import { Line, Lines } from "./Line"
import { Read } from "./Read"
import { saidWhen } from "./shows"
import { TakeOff } from "./TakeOff"
import { Way } from "./Way"

const NOTHING = {} as const
const MacSettings = lazy(() => import("../shell/MacSettings"))

export function Computer() {
  const factory = useFactory()
  const near = isNear(factory)
  const name = useName()
  const inApp = useStore(native, (state) => state.on)
  return (
    <>
      <PageHead title="This computer" says={near ? "What the factory needs of this computer, and how it is." : `${name} runs on ${factory.seat.get().where}. This is about that computer, not about the one in front of you.`} />
      <Lines label="The factory on its computer">
        <Version />
        <Copies />
        <Memory />
      </Lines>
      <Doctor />
      {inApp ? (
        <Section title="The app on this Mac">
          <div className="set-before">
            <Suspense fallback={<Loading shape="list" what="The app on this Mac" />}>
              <MacSettings />
            </Suspense>
          </div>
        </Section>
      ) : null}
      <Entries page="machine" first={["service.name", "service.zone", "service.computersMb", "service.address", "service.port"]} />
      <Log />
      <TakeOff />
    </>
  )
}

function Version() {
  const about = useRead("factory.about", NOTHING)
  const now = useReadSoon("updates.check", NOTHING)
  const install = useDoingSoon("updates.install")
  const back = useDoingSoon("updates.go_back")
  // There is a version before only after an update, and only for a while. The factory says so when it is asked what would happen.
  const could = useTrial(back.drawn ? "updates.go_back" : null, NOTHING, null)
  const newer = now?.data && now.data.newest !== now.data.have ? now.data : null
  return (
    <Line
      title={`Daychain ${about.data?.version ?? ""}`.trim()}
      says={newer ? `Version ${newer.newest} is ready.${newer.safe ? " You can go back afterwards." : " It cannot go back afterwards."}` : now?.data ? "This is the newest version." : now?.is === "failed" ? (now.why.code === "not-now" ? "It does not look for newer versions yet." : "Whether there is a newer one could not be found out.") : about.is === "failed" ? "The version could not be read." : "The program that the factory runs on."}
      from={[newer?.notes || null]}
    >
      {newer && install.drawn ? (
        <Button off={install.off} onPress={() => openOperation("updates.install", { version: newer.newest })}>
          {`Change over to ${newer.newest}…`}
        </Button>
      ) : null}
      {could.is === "there" && could.trial.possible ? (
        <Button kind="bare" off={back.off} onPress={() => openOperation("updates.go_back")}>
          Go back to the one before…
        </Button>
      ) : null}
    </Line>
  )
}

const FEW = { limit: 20 } as const
/** Copies of everything that the factory needs to go on. Drawn as soon as the factory can make them. */
function Copies() {
  const now = useNow()
  const { reads } = useCalls()
  const list = useReadSoon("backups.list", FEW)
  const make = useDoingSoon("backups.create")
  const check = useDoingSoon("backups.check")
  const restore = useDoingSoon("backups.restore")
  if (!list && !make.drawn) return null
  const items = [...(list?.data?.items ?? [])].sort((a, b) => b.made - a.made)
  // Those of another factory can lie in the same folder, and none of them keeps this one safe.
  const own = items.filter(({ of }) => !of)
  const [last] = own
  const says = list?.is === "failed" ? "Which copies there are could not be read." : last ? `The last one is from ${saidWhen(last.made, now)}, ${sizeOf(last.bytes)}. ${last.wrong ? "It is damaged." : last.checked ? "It was tried out, and it opens." : "Nobody has tried it out yet."}` : list?.data ? "There is none yet." : "Being read"
  return (
    <Line
      title="Copy for safety"
      says={says}
      from={[last ? `${plural(own.length, "copy", "copies")} in ${last.where.slice(0, last.where.lastIndexOf("/")) || last.where}` : null]}
      below={
        <>
          <Way of={make.now} />
          <Way of={check.now} />
        </>
      }
    >
      {items.length && restore.drawn ? (
        <MenuButton label="Put one back" className="button" placement="bottom-end" items={items.map((each) => ({ id: each.id, label: sayWhen(each.made, now), says: `${each.of ? `Of ${each.of}, not of this factory. ` : ""}Version ${each.version}, ${sizeOf(each.bytes)}`, onSelect: () => openOperation("backups.restore", { backup: each.id }) }))}>
          Put one back…
        </MenuButton>
      ) : null}
      {last && check.drawn ? (
        <Button kind="bare" busy={check.busy} off={check.off} onPress={() => void check.send({ backup: last.id }, { says: "trying the copy" }).then(({ is }) => is === "done" && (reads.look("backups.list" as never, FEW as never), say("The copy was tried out")))}>
          Try the last one
        </Button>
      ) : null}
      {make.drawn ? (
        <Button busy={make.busy} off={make.off} onPress={() => void make.send({}, { says: "making a copy" }).then(({ is }) => is === "done" && (reads.look("backups.list" as never, FEW as never), say("A copy was made")))}>
          Make one now
        </Button>
      ) : null}
    </Line>
  )
}

/** What the closed computers of the team use now, against what they may use. */
function Memory() {
  const can = useCan("factory.settings")
  const settings = useRead("factory.settings", can === "yes" || can === "away" ? NOTHING : null)
  const computers = useReadSoon("computers.list", { limit: 100 })
  const most = settings.data?.computersMb
  if (!most) return null
  const items = computers?.data?.items ?? []
  const used = items.reduce((sum, { memoryMb }) => sum + (memoryMb ?? 0), 0)
  const all = `${gb(most)} GB for all of them together.`
  return <Line title="Memory for the computers of your team" says={!computers?.data ? all : items.length ? `${plural(items.length, "computer runs", "computers run")} now, with ${gb(used)} of ${gb(most)} GB.` : `None runs now. ${all}`} from={["How much it is can be set below"]} />
}
const gb = (mb: number): string => String(Number((mb / 1_024).toFixed(1)))

function Doctor() {
  const { reads } = useCalls()
  const factory = useFactory()
  const got = useRead("factory.doctor", NOTHING)
  const [looked, setLooked] = useState(false)
  return (
    <Section
      title="What it needs"
      act={
        <Button
          kind="bare"
          onPress={() => {
            reads.look("factory.doctor", NOTHING)
            setLooked(true)
          }}
        >
          Look again
        </Button>
      }
    >
      <Read of={got} what="What it needs">
        {({ lines }) => {
          const told = lines.map(doctorOf)
          const wrong = told.filter(({ ok, must }) => !ok && must)
          const rest = told.filter((each) => !wrong.includes(each))
          const rows = (of: typeof told): React.ReactNode => of.map((line, i) => <Row key={i} lead={<StateMark of={line.ok ? "done" : line.must ? "stuck" : "todo"} quiet={line.ok} />} title={line.what} says={line.says} />)
          return (
            <>
              <p className="set-news" role={looked ? "status" : undefined}>
                {wrong.length ? `${plural(wrong.length, "thing is", "things are")} not right.` : `Everything is there. ${plural(lines.length, "thing was", "things were")} looked at.`}
              </p>
              {wrong.length ? <RowList label="What is not right">{rows(wrong)}</RowList> : null}
              <Fold name={wrong.length ? "What is right" : "What was looked at"}>
                <RowList label="What was looked at">{rows(rest)}</RowList>
              </Fold>
              {wrong.length ? (
                <Buttons>
                  <Button onPress={() => goPage(factory, "trouble")}>What you can do</Button>
                </Buttons>
              ) : null}
            </>
          )
        }}
      </Read>
    </Section>
  )
}

const LEVELS = [
  { id: "info", name: "Everything" },
  { id: "warning", name: "Warnings" },
  { id: "error", name: "Errors" },
] as const

/** The log of the service, and all of it in one text for whoever helps. Nothing is sent. */
function Log() {
  const can = useCan("logs.read")
  const mayReport = useCan("factory.report")
  const [open, setOpen] = useState(false)
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("info")
  const [find, setFind] = useState("")
  const [asked, setAsked] = useState("")
  const [helps, setHelps] = useState(false)
  const [list, more] = useList("logs.read", open && (can === "yes" || can === "away") ? { limit: 50, level, ...(asked ? { find: asked } : {}) } : null)
  if (can === "no" || can === "role") return null
  return (
    <Section title="When something is wrong with Daychain">
      <Fold name="What it wrote down" open={open} onTurn={setOpen}>
        <div className="set-tools">
          <Field label="Find in the log" bare example="Find a word, and press Enter" type="search" value={find} onChange={(text) => (setFind(text), text || setAsked(""))} onEnter={() => setAsked(find.trim())} />
          <Segments label="How bad" of={LEVELS} value={level} onChoose={(id) => setLevel(id as typeof level)} />
        </div>
        <Read of={list} what="The log">
          {({ items, more: rest }) =>
            items.length ? (
              <>
                <ol className="set-log" tabIndex={0} aria-label="What it wrote down">
                  {items.map((line, i) => (
                    <li key={i} data-level={line.level}>
                      <When at={line.at} withTime /> <b>{line.part}</b> <span>{line.line}</span>
                    </li>
                  ))}
                </ol>
                {rest ? (
                  <Button kind="bare" onPress={more}>
                    Show older ones
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="set-news">Nothing like that was written down.</p>
            )
          }
        </Read>
      </Fold>
      {mayReport === "yes" ? (
        <Buttons>
          <Button onPress={() => setHelps(true)}>For somebody who helps you…</Button>
        </Buttons>
      ) : null}
      <SideSheet open={helps} onClose={() => setHelps(false)} title="For somebody who helps you">
        {helps ? <Report /> : null}
      </SideSheet>
    </Section>
  )
}

function Report() {
  const got = useRead("factory.report", NOTHING)
  return (
    <Read of={got} what="What to give somebody">
      {({ text }) => (
        <>
          <p>Versions, what is wrong, and the last lines of the log. Read it first. Nothing was sent, and nothing will be: you give it to somebody yourself.</p>
          <pre className="set-whole" tabIndex={0} aria-label="What you would give them">
            {text}
          </pre>
          <Buttons>
            <Button onPress={() => void saveAs("About this factory.txt", text).then((name) => name && say(`Kept as ${name}.`), (why: Error) => say(why.message))}>Keep as a file</Button>
          </Buttons>
        </>
      )}
    </Read>
  )
}
