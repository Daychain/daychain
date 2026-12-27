// Who did what, and who said yes. It is written down by the factory with every change, and nothing here can change it.

import { IconChevronDown, IconSearch } from "@tabler/icons-react"
import { useMemo, useRef, useState } from "react"
import { useCalls, useCan, useList, useRead, type Item } from "../calls"
import { sayOf } from "../every/sentences"
import { isKnown } from "../every/book"
import { clock, dayLabel, exactTime, useNow } from "../format"
import { useDoing } from "../goal/use"
import { saveAs } from "../native"
import { didOf, whatCame } from "../people/record"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { SideSheet } from "../ui/Window"
import { Read } from "./Read"
import { Way } from "./Way"

type Entry = Item<"records.list">
const PART = 50
const WHOLE = { limit: 200 } as const

/** What the page about outside agents has no words for, because no program may do it. */
const DID: Record<string, string> = {
  "settings.set": "Changed a setting", "settings.reset": "Took a setting back", "autonomy.set": "Changed what is asked", "factory.rename": "Gave the factory another name", "factory.change_settings": "Changed how the service is set up", "factory.restart": "Started a part again",
  "improvements.set": "Changed how improvements begin", "projects.place": "Said where a project is", "projects.rename": "Gave a project another name", "projects.archive": "Put a project away", "projects.restore": "Brought a project back", "projects.remove": "Deleted a project",
  "approvals.give": "Said yes to how careful the factory is", "approvals.withdraw": "Took the yes back", "accounts.sign_in": "Began to sign in to a model", "people.change_role": "Gave somebody another role", "people.remove": "Took somebody out", "devices.sign_out": "Signed a device out",
  "invites.accept": "Came in", "invites.approve": "Let a device in", "programs.change": "Changed what an outside agent may do", "programs.stop": "Shut an outside agent out", "programs.start": "Let an outside agent in again", "asks.settle": "Answered a request", "imports.add": "Built on shared parts",
  "imports.update": "Took newer shared parts", "imports.remove": "Stopped building on shared parts", "records.export": "Took the record along", "proofs.add": "Added a way to say yes", "proofs.remove": "Took a way to say yes away",
}
/** What was refused never reads as done. */
const saysDid = (operation: string, ok = true): string => didOf(operation, ok ? "did" : "tried") ?? (Object.hasOwn(DID, operation) ? (ok ? DID[operation]! : `Not done: ${DID[operation]}`) : isKnown(operation) ? sayOf(operation) : operation)

/** What people look for, by the beginning of the names of operations. */
const ABOUT = [
  { id: "", name: "Everything" }, { id: "goals.", name: "Goals" }, { id: "questions.", name: "Answers" }, { id: "asks.", name: "What was asked for a yes" }, { id: "limits.", name: "Limits" }, { id: "settings.", name: "Settings" }, { id: "autonomy.", name: "What is asked" },
  { id: "projects.", name: "Projects" }, { id: "people.", name: "People" }, { id: "programs.", name: "Outside agents" }, { id: "releases.", name: "Going live" }, { id: "secrets.", name: "Keys" }, { id: "factory.", name: "The factory itself" },
] as const
const DAY = 86_400_000
const SPANS = [{ id: 0, name: "At any time" }, { id: 1, name: "Today" }, { id: 7, name: "In the last seven days" }, { id: 30, name: "In the last thirty days" }] as const

export function Record() {
  const can = useCan("records.list")
  const now = useNow()
  const [by, setBy] = useState("")
  const [about, setAbout] = useState("")
  const [days, setDays] = useState(0)
  const [words, setWords] = useState("")
  const [shown, setShown] = useState<Entry | null>(null)
  const from = days ? new Date(now - (days - 1) * DAY).setHours(0, 0, 0, 0) : undefined
  const input = { limit: PART, ...(by ? { by } : {}), ...(about ? { operation: about } : {}), ...(from ? { from } : {}) }
  const [list, more] = useList("records.list", can === "yes" || can === "away" ? input : null)
  if (can === "role" || can === "no")
    return (
      <>
        <PageHead title="Record" />
        <Empty title="The record is for owners">It says who did what, and who said yes. Ask an owner of the factory when you want to know something of it.</Empty>
      </>
    )
  const asked = words.toLowerCase().split(/\s+/).filter(Boolean)
  const has = (entry: Entry): boolean => {
    const text = `${saysDid(entry.operation, entry.ok)} ${entry.by.name} ${entry.by.for ?? ""} ${entry.target} ${entry.detail}`.toLowerCase()
    return asked.every((word) => text.includes(word))
  }
  const filtered = !!(by || about || days)
  return (
    <>
      <PageHead title="Record" says="Who did what, and who said yes. Every change writes itself down here, and nobody can take a line out in this app." />
      <div className="set-tools">
        <Field label="Find in what is shown" bare example="Find in what is shown" type="search" icon={IconSearch} value={words} onChange={setWords} />
        <Who by={by} onBy={setBy} />
        <Choice label="What" of={ABOUT} value={about} onChoose={setAbout} />
        <Choice label="When" of={SPANS} value={days} onChoose={setDays} />
      </div>
      <Read of={list} what="The record" holds="Everything goes on being written down.">
        {({ items, more: rest }) => {
          const all = asked.length ? items.filter(has) : items
          return (
            <>
              {all.length ? (
                <Days of={all} now={now} onOpen={setShown} />
              ) : (
                <Empty title={asked.length || filtered ? "Nothing like that" : "Nothing was changed yet"}>{asked.length && rest ? "Not in what is shown. Older lines can be read as well." : asked.length || filtered ? "Try another word, or look at everything." : "As soon as somebody changes something, it stands here."}</Empty>
              )}
              {rest ? (
                <Button kind="bare" onPress={more}>
                  Show older ones
                </Button>
              ) : null}
            </>
          )
        }}
      </Read>
      <Along from={from} />
      <SideSheet open={!!shown} onClose={() => setShown(null)} title={shown ? saysDid(shown.operation, shown.ok) : "A line of the record"}>
        {shown ? <Whole of={shown} /> : null}
      </SideSheet>
    </>
  )
}

function Days({ of, now, onOpen }: { of: readonly Entry[]; now: number; onOpen: (entry: Entry) => void }) {
  const days = useMemo(() => {
    const all: { name: string; entries: Entry[] }[] = []
    for (const entry of of) {
      const name = dayLabel(entry.at, now)
      const last = all.at(-1)
      if (last?.name === name) last.entries.push(entry)
      else all.push({ name, entries: [entry] })
    }
    return all
  }, [of, now])
  return days.map(({ name, entries }) => (
    <Section key={name} title={name}>
      <RowList label={`Record of ${name.toLowerCase()}`}>
        {entries.map((entry) => {
          const { mark, says } = whatCame(entry, null, null)
          return <Row key={entry.id} lead={<StateMark of={mark} quiet={mark === "done"} />} title={saysDid(entry.operation, entry.ok)} says={[whoOf(entry), says].filter(Boolean).join(". ")} end={clock(entry.at)} onOpen={() => onOpen(entry)} />
        })}
      </RowList>
    </Section>
  ))
}
/** An outside agent is often called "Claude Code for Anna" already. */
const whoOf = ({ by }: Entry): string => (by.for && !by.name.endsWith(` for ${by.for}`) ? `${by.name} for ${by.for}` : by.name)

const THROUGH: Record<Entry["by"]["through"], string> = {
  app: "The app",
  browser: "A browser",
  command: "The command line",
  agent: "The door for agents",
  call: "A program that called the service",
  webhook: "A message from another service",
  factory: "The factory itself",
}

/** One line in full, with what is only for who looks closely. */
function Whole({ of }: { of: Entry }) {
  const { says } = whatCame(of, null, null)
  const facts: Fact[] = [
    ["Who", whoOf(of)],
    ["When", exactTime(of.at)],
    ["What", isKnown(of.operation) ? `${sayOf(of.operation)}.` : saysDid(of.operation)],
    ["What came of it", says || "It was done."],
    // A newer factory can know a way that this app does not.
    ["Through", THROUGH[of.by.through] ?? of.by.through],
  ]
  return (
    <>
      <Facts of={facts} />
      <Fold name="Exactly as it was written down">
        <Facts
          of={[
            ["Number", String(of.id)],
            ["Operation", <code key="operation">{of.operation}</code>],
            ...(of.target ? [["About", of.target] as const] : []),
            ...(of.detail ? [["With", <span key="detail" className="set-raw">{of.detail}</span>] as const] : []),
            ...(of.ask ? [["The request", of.ask] as const] : []),
            ...(of.from ? [["From the address", of.from] as const] : []),
          ]}
        />
      </Fold>
    </>
  )
}

function Who({ by, onBy }: { by: string; onBy: (id: string) => void }) {
  const [mayPeople, mayPrograms] = [useCan("people.list"), useCan("programs.list")]
  const people = useRead("people.list", mayPeople === "yes" ? WHOLE : null)
  const programs = useRead("programs.list", mayPrograms === "yes" ? WHOLE : null)
  const all = [{ id: "", name: "Everybody" }, ...(people.data?.items ?? []), ...(programs.data?.items ?? [])].map(({ id, name }) => ({ id, name }))
  return <Choice label="Who" of={all} value={by} onChoose={onBy} />
}

function Choice<T extends string | number>({ label, of, value, onChoose }: { label: string; of: readonly { id: T; name: string }[]; value: T; onChoose: (id: T) => void }) {
  const now = of.find(({ id }) => id === value)?.name ?? of[0]!.name
  return (
    <MenuButton label={`${label}: ${now}`} title={label} className="button set-pick" placement="bottom-start" items={of.map(({ id, name }) => ({ id: String(id), label: name, checked: id === value, onSelect: () => onChoose(id) }))}>
      <span className="set-short">{now}</span>
      <Icon of={IconChevronDown} size={12} />
    </MenuButton>
  )
}

/** All of it as a file. It has names of people in it, so a person has to say yes, and the file is fetched after that. */
function Along({ from }: { from?: number }) {
  const calls = useCalls()
  const write = useDoing("records.export")
  const made = useRef<string | null>(null)
  const [ready, setReady] = useState(false)
  const now = write.now
  if (now.is === "works") made.current = now.job.id
  else if (now.is === "asks") made.current = now.ask.id
  if (!write.drawn) return null
  const keep = async (): Promise<void> => {
    const answer = made.current ? await calls.file("files.get", { of: made.current }) : null
    if (answer?.got !== "file") return say("The file could not be fetched. It is kept for thirty days, so try it again.")
    const name = await saveAs(`Record ${new Date().toISOString().slice(0, 10)}.csv`, await answer.file.text()).catch(() => null)
    if (name) say(`Kept as ${name}.`)
  }
  return (
    <Section title="Take it with you" says="One file with every line of the time that is chosen above, for a table or another program. It has names of people in it, so you are asked for your yes.">
      <Buttons>
        {ready ? (
          <Button onPress={() => void keep()}>Save the file</Button>
        ) : (
          <Button busy={write.busy} off={write.off} onPress={() => void write.send({ form: "csv", ...(from ? { from } : {}) }, { says: "writing the file" }).then(({ is }) => is === "done" && setReady(true))}>
            Write the file…
          </Button>
        )}
      </Buttons>
      <Way of={now} />
    </Section>
  )
}
