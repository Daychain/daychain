// Addresses of your own that hear what happens here, each signed with a key, so that they can check where it comes from.

import { useState } from "react"
import { useCan, useList, type Item } from "../calls"
import { Chips } from "../every/Chips"
import { useDoing } from "../goal/use"
import { Read } from "../settings/Read"
import { useWhy } from "../start/Shape"
import { useStore } from "../store"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Facts, Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { After } from "./After"
import { door } from "./asked"
import { CAME } from "./Inlets"
import { Once, type Shown } from "./Once"
import { listed } from "./say"
import { Side } from "./Side"
import { isThere } from "./use"
import "../styles/every.css"

type Hook = Item<"webhooks.list">
const PART = 200
/** What an address can hear about, in groups: the beginning of a type counts for all of them. */
const ABOUT: readonly { id: string; name: string }[] = [
  { id: "goal.", name: "Goals" }, { id: "question.", name: "Questions" }, { id: "ask.", name: "Requests for a yes" }, { id: "change.", name: "Changes" }, { id: "task.", name: "Work" }, { id: "finding.", name: "Faults" },
  { id: "release.", name: "Releases" }, { id: "place.", name: "What is live" }, { id: "limit.", name: "Limits" }, { id: "trouble.", name: "Trouble of the factory" },
]
const sayTypes = (types: readonly string[]): string => {
  if (!types.length) return "Hears everything"
  const known = ABOUT.filter(({ id }) => types.some((type) => type.startsWith(id) || `${type}.` === id)).map(({ name }) => name.toLowerCase())
  return known.length ? `Hears about ${listed(known)}` : "Hears about a few things"
}
const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : url)
const MARK = { on: "done", off: "paused", failing: "stuck" } as const

export function Hooks() {
  const can = useCan("webhooks.list")
  const [list] = useList("webhooks.list", isThere(can) ? { limit: PART } : null)
  const mayAdd = isThere(useCan("webhooks.create"))
  const [open, setOpen] = useState<string | null>(null)
  const [once, setOnce] = useState<Shown | null>(null)
  const adding = useStore(door, (which) => which === "out")
  if (!isThere(can)) return null
  const shown = list.data?.items.find(({ id }) => id === open) ?? null
  return (
    <Section title="Telling another service" act={mayAdd ? <Button onPress={() => door.set("out")}>Add an address…</Button> : undefined}>
      <Read of={list} what="The addresses that are told" holds="They are told as before.">
        {({ items }) =>
          items.length ? (
            <RowList label="Telling another service">
              {items.map((each) => (
                <Row key={each.id} lead={<StateMark of={MARK[each.state]} />} title={hostOf(each.url)} says={each.state === "failing" ? "It does not take what we send" : each.state === "off" ? "Switched off" : sayTypes(each.types)} onOpen={() => setOpen(each.id)} />
              ))}
            </RowList>
          ) : (
            <p className="connect-says">An address of yours can hear what happens here, for example when a goal is done.</p>
          )
        }
      </Read>
      <Sheet of={shown} onClose={() => setOpen(null)} onOnce={setOnce} />
      {adding ? <New onOnce={setOnce} /> : null}
      {once ? <Once of={once} onClose={() => setOnce(null)} /> : null}
    </Section>
  )
}

const shownOf = (title: string, secret: string | null): Shown => ({ title, how: secret ? ["Put the key into the program at your address. With it that program can check that a message comes from here."] : [], elsewhere: !secret, copies: secret ? [{ name: "Copy the key", says: "The key", text: secret }] : [] })

function About({ types, onChange }: { types: readonly string[]; onChange: (types: string[]) => void }) {
  return (
    <div className="connect-about">
      <span className="field-name">What it hears about</span>
      <Chips label="What it hears about" of={[{ id: "", name: "Everything" }, ...ABOUT]} chosen={types.length ? types : [""]} onPress={(id) => onChange(id === "" ? [] : types.includes(id) ? types.filter((each) => each !== id) : [...types, id])} />
    </div>
  )
}
const wrongUrl = (url: string): string | undefined => (!url.trim() || /^https:\/\/[^\s/]+\.[^\s/]+/i.test(url.trim()) ? undefined : "It begins with https:// and has the name of a server.")

function New({ onOnce }: { onOnce: (shown: Shown) => void }) {
  const create = useDoing("webhooks.create")
  const why = useWhy(create.now)
  const [url, setUrl] = useState("")
  const [types, setTypes] = useState<string[]>(["goal."])
  const [full, setFull] = useState(false)
  const close = (): void => door.set(null)
  const send = async (): Promise<void> => {
    const end = await create.send({ url: url.trim(), types, full }, { says: "the new address" })
    if (end.is !== "done") return
    close()
    onOnce(shownOf(`${hostOf(url.trim())} hears what happens here`, end.data.secret))
  }
  return (
    <Window
      open
      onClose={close}
      title="Tell an address what happens here"
      foot={
        <Buttons>
          <Button kind="main" busy={create.busy} off={!url.trim() ? "Write the address first." : (wrongUrl(url) ?? create.off)} onPress={() => void send()}>
            Tell this address…
          </Button>
          <Button onPress={close}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <div className="connect-form">
        <Field label="Its address" type="url" value={url} onChange={setUrl} example="https://hooks.example.com/daychain" wrong={wrongUrl(url)} first />
        <About types={types} onChange={setTypes} />
        <RowList label="How much it is told">
          <Row title="Send everything about it" says={full ? "The words of your goals and questions go there as well." : "It only hears what changed. It has to sign in here to read more."} act={<Switch label="Send everything about it" on={full} onTurn={setFull} />} />
        </RowList>
        <After of={{ now: create.now, why }} still="Nothing is sent there." />
      </div>
    </Window>
  )
}

function Sheet({ of, onClose, onOnce }: { of: Hook | null; onClose: () => void; onOnce: (shown: Shown) => void }) {
  const [last, setLast] = useState(of)
  if (of && of !== last) setLast(of)
  return of ? <Inside key={of.id} of={of} onClose={onClose} onOnce={onOnce} /> : <Side open={false} onClose={onClose} title={last ? hostOf(last.url) : "An address"}>{null}</Side>
}
function Inside({ of, onClose, onOnce }: { of: Hook; onClose: () => void; onOnce: (shown: Shown) => void }) {
  const at = { webhook: of.id }
  const [change, renew, test, again, remove] = [useDoing("webhooks.change"), useDoing("webhooks.renew"), useDoing("webhooks.test"), useDoing("webhooks.send_again"), useDoing("webhooks.remove")]
  const whys = [useWhy(change.now), useWhy(renew.now), useWhy(test.now), useWhy(again.now), useWhy(remove.now)]
  const [sent] = useList("webhooks.deliveries", { ...at, limit: 25 })
  const [types, setTypes] = useState<string[]>(of.types)
  const same = types.length === of.types.length && types.every((each) => of.types.includes(each))
  const name = hostOf(of.url)
  const end = (): void =>
    setQuestion({
      title: `Tell ${name} nothing more?`,
      text: "It hears nothing from here any more. You can add the address again, with a new key.",
      yes: "Tell it nothing more",
      no: "Keep it",
      run: () => void remove.send(at, { says: "taking it away" }).then((done) => void (done.is === "done" && (say(`${name} hears nothing more`), onClose()))),
    })
  return (
    <Side
      open
      onClose={onClose}
      title={name}
      foot={
        <Buttons
          aside={
            remove.drawn ? (
              <Button kind="bare" busy={remove.busy} off={remove.off} onPress={end}>
                Take it away…
              </Button>
            ) : undefined
          }
        >
          {change.drawn ? (
            <Button busy={change.busy} off={change.off} onPress={() => void change.send({ ...at, on: of.state === "off" }, { says: "your change" })}>
              {of.state === "off" ? "Switch it on" : "Switch it off"}
            </Button>
          ) : null}
          {test.drawn ? (
            <Button kind="bare" busy={test.busy} off={test.off} onPress={() => void test.send(at, { says: "the made-up message" }).then((done) => void (done.is === "done" && say(done.data.state === "done" ? "It took the made-up message" : done.data.says || "It did not take the made-up message")))}>
              Send a made-up message
            </Button>
          ) : null}
          {renew.drawn ? (
            <Button kind="bare" busy={renew.busy} off={renew.off} onPress={() => void renew.send(at, { says: "the new key" }).then((done) => void (done.is === "done" && onOnce(shownOf(`A new key for ${name}`, done.data.secret))))}>
              Give it a new key
            </Button>
          ) : null}
        </Buttons>
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={MARK[of.state]} quiet />
          <span>
            <b>{of.state === "on" ? `${sayTypes(of.types)}.` : of.state === "off" ? "It is switched off." : "It does not take what we send."}</b> {of.state === "failing" ? "We try each message again, and later less often." : ""}
          </span>
        </p>
        {[change, renew, test, again, remove].map((each, i) => (
          <After key={i} of={{ now: each.now, why: whys[i]! }} />
        ))}
        {change.drawn ? (
          <div className="connect-form">
            <About types={types} onChange={setTypes} />
            {same ? null : (
              <Buttons>
                <Button busy={change.busy} off={change.off} onPress={() => void change.send({ ...at, types }, { says: "your change" }).then((done) => void (done.is === "done" && say("Saved")))}>
                  Tell it about this
                </Button>
              </Buttons>
            )}
          </div>
        ) : null}
        <Section title="What was sent">
          <Read of={sent} what="What was sent" holds="It is told as before.">
            {({ items }) =>
              items.length ? (
                <RowList label="What was sent">
                  {items.map((each) => (
                    <Row key={each.id} lead={<StateMark of={CAME[each.state]?.mark ?? "todo"} quiet />} title={ABOUT.find(({ id }) => each.type.startsWith(id))?.name ?? "A message"} says={each.says || CAME[each.state]?.says} end={<When at={each.at} withTime />} act={again.drawn && (each.state === "failed" || each.state === "given-up") ? <Button busy={again.busy} off={again.off} onPress={() => void again.send({ ...at, delivery: each.id }, { says: "sending it again" })}>Send it again</Button> : undefined} />
                  ))}
                </RowList>
              ) : (
                <p className="connect-says">Nothing was sent yet.</p>
              )
            }
          </Read>
        </Section>
        <Fold>
          <Facts of={[["Address", of.url], ["For", of.projects ? `${of.projects.length} projects` : "All projects"], ["Since", <When key="made" at={of.made} withTime />]]} />
        </Fold>
      </div>
    </Side>
  )
}
