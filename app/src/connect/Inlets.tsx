// Reports from outside: addresses to which a monitor, a form on a website or another service can send something. What comes in is a
// report and never an order.

import { useState } from "react"
import { copy } from "../actions"
import { useCan, useList, type Item } from "../calls"
import { useDoing } from "../goal/use"
import { useNow } from "../format"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import { useWhy } from "../start/Shape"
import type { State } from "../states"
import { useStore } from "../store"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Facts, Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { sayWhen, When } from "../ui/When"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { After } from "./After"
import { door } from "./asked"
import { Once, type Shown } from "./Once"
import { Side } from "./Side"
import { isThere } from "./use"

type Inlet = Item<"inlets.list">
const PART = 200
const FORMS: readonly { id: Inlet["form"]; title: string; says: string }[] = [
  { id: "plain", title: "A form on your site, or a monitor", says: "Anything that can send words to an address" },
  { id: "github", title: "GitHub", says: "What happens in a repository there" },
  { id: "sentry", title: "Sentry", says: "Errors that your customers run into" },
  { id: "standard", title: "Another service", says: "One that signs what it sends, by the common way called Standard Webhooks" },
]
export const CAME: Record<string, { mark: State; says: string }> = { waits: { mark: "waiting", says: "On its way" }, done: { mark: "done", says: "Arrived" }, failed: { mark: "wrong", says: "Did not arrive" }, "given-up": { mark: "wrong", says: "Given up" } }

const shownOf = (title: string, { inlet, secret, link, how }: { inlet: Inlet; secret: string | null; link: string | null; how: string[] }): Shown => ({
  title,
  how,
  elsewhere: !secret && !link,
  copies: [
    ...(link ? [{ name: "Copy the address with the key in it", says: "The address", text: link }] : []),
    { name: "Copy the address", says: "The address", text: inlet.url },
    ...(secret ? [{ name: "Copy the key", says: "The key", text: secret }] : []),
  ],
})

export function Inlets() {
  const { project } = useAround()
  const can = useCan("inlets.list", project?.id)
  const [list] = useList("inlets.list", project && isThere(can) ? { project: project.id, limit: PART } : null)
  const mayAdd = isThere(useCan("inlets.create", project?.id))
  const [open, setOpen] = useState<string | null>(null)
  const [once, setOnce] = useState<Shown | null>(null)
  const adding = useStore(door, (which) => which === "in")
  const now = useNow()
  if (!project || !isThere(can)) return null
  const shown = list.data?.items.find(({ id }) => id === open) ?? null
  return (
    <Section title="Reports from outside" act={mayAdd ? <Button onPress={() => door.set("in")}>Make an address…</Button> : undefined}>
      <Read of={list} what="The addresses for reports" holds="What comes in is still taken.">
        {({ items }) =>
          items.length ? (
            <RowList label="Reports from outside">
              {items.map((each) => (
                <Row key={each.id} lead={<StateMark of={each.state === "off" ? "paused" : each.reach ? "stuck" : "done"} />} title={each.name} says={each.reach ? "Nothing on the internet can reach it at the moment" : `${FORMS.find(({ id }) => id === each.form)?.title ?? "Another service"}. ${each.last ? `Last one ${sayWhen(each.last, now)}` : "Nothing has come yet"}`} onOpen={() => setOpen(each.id)} />
              ))}
            </RowList>
          ) : (
            <p className="connect-says">A monitor, a form on your site or another service can tell the factory when something is wrong. What comes in is a report, and starts nothing by itself.</p>
          )
        }
      </Read>
      <Sheet of={shown} onClose={() => setOpen(null)} onOnce={setOnce} />
      {adding ? <New project={project.id} onOnce={setOnce} /> : null}
      {once ? <Once of={once} onClose={() => setOnce(null)} /> : null}
    </Section>
  )
}

function New({ project, onOnce }: { project: string; onOnce: (shown: Shown) => void }) {
  const create = useDoing("inlets.create", project)
  const why = useWhy(create.now)
  const [form, setForm] = useState<Inlet["form"]>("plain")
  const [name, setName] = useState("")
  const close = (): void => door.set(null)
  const send = async (): Promise<void> => {
    const end = await create.send({ project, name: name.trim(), form }, { says: "the new address" })
    if (end.is !== "done") return
    close()
    onOnce(shownOf(`The address for “${name.trim()}” is ready`, end.data))
  }
  return (
    <Window
      open
      onClose={close}
      title="An address for reports"
      foot={
        <Buttons>
          <Button kind="main" busy={create.busy} off={name.trim() ? create.off : "Give it a name first."} onPress={() => void send()}>
            Make the address
          </Button>
          <Button onPress={close}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <div className="connect-form">
        <Field label="Its name" value={name} onChange={setName} example="Errors of the shop" first />
        <Choices label="Who will send something" of={FORMS} value={form} onChoose={(id) => setForm(id as Inlet["form"])} />
        <p className="connect-says">It comes with a key of its own, which you put into the other service. Whoever has it can send reports, and nothing else.</p>
        <After of={{ now: create.now, why }} still="No address was made." />
      </div>
    </Window>
  )
}

function Sheet({ of, onClose, onOnce }: { of: Inlet | null; onClose: () => void; onOnce: (shown: Shown) => void }) {
  const [last, setLast] = useState(of)
  if (of && of !== last) setLast(of)
  return of ? <Inside key={of.id} of={of} onClose={onClose} onOnce={onOnce} /> : <Side open={false} onClose={onClose} title={last?.name ?? "An address"}>{null}</Side>
}
function Inside({ of, onClose, onOnce }: { of: Inlet; onClose: () => void; onOnce: (shown: Shown) => void }) {
  const at = { project: of.project, inlet: of.id }
  const renew = useDoing("inlets.renew", of.project)
  const remove = useDoing("inlets.remove", of.project)
  const renewWhy = useWhy(renew.now)
  const removeWhy = useWhy(remove.now)
  const [came] = useList("inlets.deliveries", { ...at, limit: 25 })
  const end = (): void =>
    setQuestion({
      title: `Close “${of.name}”?`,
      text: "The address never works again. What came in stays.",
      yes: "Close it for good",
      no: "Keep it",
      run: () => void remove.send(at, { says: "closing it" }).then((done) => void (done.is === "done" && (say("It is closed"), onClose()))),
    })
  return (
    <Side
      open
      onClose={onClose}
      title={of.name}
      foot={
        <Buttons
          aside={
            remove.drawn ? (
              <Button kind="bare" busy={remove.busy} off={remove.off} onPress={end}>
                Close it…
              </Button>
            ) : undefined
          }
        >
          <Button onPress={() => void copy(of.url, "The address")}>Copy the address</Button>
          {renew.drawn ? (
            <Button kind="bare" busy={renew.busy} off={renew.off} onPress={() => void renew.send(at, { says: "the new key" }).then((done) => void (done.is === "done" && onOnce(shownOf(`A new key for “${of.name}”`, done.data))))}>
              Give it a new key
            </Button>
          ) : null}
        </Buttons>
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={of.state === "off" ? "paused" : of.reach ? "stuck" : "done"} quiet />
          <span>
            <b>{of.state === "off" ? "It takes nothing at the moment." : of.reach ? "Nothing on the internet can reach it." : "It takes reports."}</b> {of.reach ?? ""}
          </span>
        </p>
        <After of={{ now: renew.now, why: renewWhy }} still="Its key stays as it was." />
        <After of={{ now: remove.now, why: removeWhy }} still="It is still open." />
        <Facts of={[["From", FORMS.find(({ id }) => id === of.form)?.title ?? "Another service"], ["Last one", of.last ? <When key="last" at={of.last} withTime /> : "Nothing has come yet"], ["Its key", "Nobody can see it again. With a new one the old one works for one more day."]]} />
        <Section title="What came in">
          <Read of={came} what="What came in" holds="It is still taken.">
            {({ items }) => (items.length ? <RowList label="What came in">{items.map((each) => <Row key={each.id} lead={<StateMark of={CAME[each.state]?.mark ?? "todo"} quiet />} title={each.says || CAME[each.state]?.says || "Something"} end={<When at={each.at} withTime />} />)}</RowList> : <p className="connect-says">Nothing has come yet.</p>)}
          </Read>
        </Section>
        <Fold>
          <Facts of={[["Address", of.url]]} />
        </Fold>
      </div>
    </Side>
  )
}
