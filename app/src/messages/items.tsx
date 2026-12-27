import { useState, type ReactNode } from "react"
import type { Id } from "@protocol"
import { copy } from "../actions"
import { useDoingSoon } from "../change/soon"
import { clock, dayLabel } from "../format"
import { useFactory, useMay } from "../here"
import { say as tell } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import type { MenuItem } from "../ui/Menu"
import { Window } from "../ui/Window"
import { viewport } from "../ui"
import type { Facts } from "./facts"
import { useRooms } from "./list"
import { useOutbox, type Message } from "./outbox"
import { lineOf, unmarked } from "./plain"
import { QUIN } from "./receiver"
import { roomName } from "./rooms"
import { SIGNS, type Sign } from "./Said"
import type { Spot } from "./Say"
import { useSay } from "./pressed"
import { draftOf } from "./ways"

type Asked = { is: "later" | "pass" | "delete"; message: Message }

/** The moments that people mean by "later", as seen from now. */
export function laterOf(now: number): { id: string; at: number; title: string }[] {
  const on = (days: number, hour: number) => {
    const day = new Date(now)
    day.setDate(day.getDate() + days)
    return day.setHours(hour, 0, 0, 0)
  }
  const monday = (8 - new Date(now).getDay()) % 7 || 7
  return [
    { id: "hour", at: now + 3_600_000, title: "In an hour" },
    ...(on(0, 18) - now > 3_600_000 ? [{ id: "evening", at: on(0, 18), title: "This evening" }] : []),
    { id: "tomorrow", at: on(1, 9), title: "Tomorrow morning" },
    ...(monday > 1 ? [{ id: "monday", at: on(monday, 9), title: "On Monday" }] : []),
  ]
}

type Props = { facts: Facts; spot: Spot; closed: boolean; onAnswer: (message: Message) => void; onChange: (id: Id) => void; onThread: ((thread: Id) => void) | undefined; put: (message: Message) => void }

/** The menu of a message, and the windows that follow from it. What this factory cannot do is not in it. */
export function useItems({ facts, spot, closed, onAnswer, onChange, onThread, put }: Props): { items: (message: Message) => MenuItem[]; missed: MenuItem | undefined; over: ReactNode } {
  const { project, me } = facts
  const { bench, memory } = useFactory()
  const owner = useMay("owner")
  const say = useSay()
  const post = useDoingSoon("messages.post", project)
  const again = useDoingSoon("messages.again", project)
  const change = useDoingSoon("messages.change", project)
  const remove = useDoingSoon("messages.remove", project)
  const remind = useDoingSoon("messages.remind", project)
  const forward = useDoingSoon("messages.forward", project)
  const react = useDoingSoon("messages.react", project)
  const outbox = useOutbox(spot.place)
  const [asked, setAsked] = useState<Asked | null>(null)
  const close = () => setAsked(null)

  const missed: MenuItem | undefined =
    post.drawn && !closed && spot.channel !== QUIN
      ? {
          id: "missed",
          label: "Ask Quin what I missed",
          says: "In your own talk with him, which only you read",
          onSelect: () => {
            // It is only written down. Whoever pressed it by mistake has asked nothing yet.
            memory.setDraft(draftOf(project, null), `What did I miss in ${facts.tasks.find(({ id }) => id === spot.thread)?.title ? `“${facts.tasks.find(({ id }) => id === spot.thread)!.title}”` : "this talk"} (${spot.thread ?? spot.channel})?`)
            bench.open("foreman:new", { ws: project, beside: true })
          },
        }
      : undefined

  const items = (message: Message): MenuItem[] => {
    const mine = message.from.id === me?.id
    const inRoom = message.thread === "general" && !closed && spot.thread === null && spot.channel !== QUIN
    const forAgent = (message.turns ?? []).some(({ who }) => who && who.id !== QUIN)
    const off = (doing: { off: string | undefined }) => ({ disabled: !!doing.off, ...(doing.off ? { title: doing.off } : {}) })
    const all: MenuItem[] = []
    if (post.drawn) all.push({ id: "answer", label: "Answer", onSelect: () => onAnswer(message) })
    if (post.drawn && inRoom && onThread) all.push({ id: "thread", label: "Answer in a thread", says: "Beside the talk, so it goes on here", onSelect: () => onThread(message.id) })
    if (post.drawn && !closed && message.from.kind !== "person" && spot.channel !== QUIN)
      all.push({ id: "means", label: "What does this mean?", says: "Quin says it in two sentences", ...off(post), onSelect: () => void outbox.post({ project, to: QUIN, thread: spot.thread ?? spot.channel, quotes: message.id, text: "What does this mean?" }, { to: [QUIN], quotes: { message: message.id, from: message.from, body: message.body.slice(0, 300) } }) })
    if (mine && forAgent && again.drawn) all.push({ id: "quin", label: "Give this to Quin", says: "He takes the wish that is in it", ...off(again), onSelect: async () => void say(await again.send({ project, message: message.id, to: QUIN }, { says: "your message" }), "Quin has it.") })
    if (react.drawn) (Object.keys(SIGNS) as Sign[]).filter((sign) => sign !== "thanks" || viewport() === "phone").forEach((sign, i) => all.push({ id: `sign-${sign}`, label: SIGNS[sign].name, lead: <Icon of={SIGNS[sign].icon} size={14} />, ...(i ? {} : { heading: "A sign", divided: true }), ...off(react), onSelect: async () => void say(await react.send({ project, message: message.id, sign, on: true }, { says: "your sign" }), "") }))
    all.push({ id: "copy", label: "Copy the text", divided: true, onSelect: () => void copy(message.body, "The text") })
    if (remind.drawn) all.push({ id: "later", label: "Later…", says: "It comes back to you at Home", ...off(remind), onSelect: () => setAsked({ is: "later", message }) })
    if (forward.drawn && !closed) all.push({ id: "pass", label: "Pass it on…", ...off(forward), onSelect: () => setAsked({ is: "pass", message }) })
    if (mine && change.drawn) all.push({ id: "change", label: "Change it", divided: true, ...off(change), onSelect: () => onChange(message.id) })
    if (remove.drawn && (mine || (owner && message.from.kind !== "person"))) all.push({ id: "delete", label: "Delete it…", ...(mine && change.drawn ? {} : { divided: true }), ...off(remove), onSelect: () => setAsked({ is: "delete", message }) })
    return all
  }

  const over = asked ? (
    asked.is === "later" ? (
      <Later onClose={close} busy={remind.busy} onPick={async (at, words) => say(await remind.send({ project, message: asked.message.id, when: at }, { says: "when it comes back" }), `It comes back at Home ${words}.`) && close()} message={asked.message} />
    ) : asked.is === "pass" ? (
      <PassOn facts={facts} here={spot.channel} busy={forward.busy} onClose={close} message={asked.message} onSend={async (to, text, name) => say(await forward.send({ project, message: asked.message.id, to, ...(text ? { text } : {}) }, { says: "the message" }), `It stands in ${name} now.`) && close()} />
    ) : (
      <Window
        open
        onClose={close}
        title="Delete this message?"
        foot={
          <Buttons>
            <Button
              busy={remove.busy}
              off={remove.off}
              onPress={async () => {
                const sent = await remove.send({ project, message: asked.message.id }, { says: "that it is deleted" })
                if (!say(sent, "")) return
                if (sent.is === "done") tell(sent.data.says)
                put({ ...asked.message, body: "", removed: Date.now() })
                close()
              }}
            >
              Delete it for everybody
            </Button>
            <Button kind="bare" onPress={close}>
              Leave it
            </Button>
          </Buttons>
        }
      >
        <p className="msg-quotes">
          <b>{asked.message.from.name}</b> <span>{lineOf(unmarked(asked.message.body), 200)}</span>
        </p>
        <p>The text is gone everywhere, and nobody can bring it back. The line that there was a message stays. What somebody did because of it stays too.</p>
      </Window>
    )
  ) : null
  return { items, missed, over }
}

function Later({ message, busy, onPick, onClose }: { message: Message; busy: boolean; onPick: (at: number, words: string) => void; onClose: () => void }) {
  const [now] = useState(Date.now)
  const moments = laterOf(now)
  const [when, setWhen] = useState(moments[0]!.id)
  const one = moments.find(({ id }) => id === when)!
  const words = (at: number) => `${dayLabel(at, now) === "Today" ? "today" : new Date(at).toDateString() === new Date(now + 86_400_000).toDateString() ? "tomorrow" : `on ${new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(at)}`} at ${clock(at)}`
  return (
    <Window
      open
      onClose={onClose}
      title="When should it come back?"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} onPress={() => onPick(one.at, words(one.at))}>
            Bring it back {words(one.at)}
          </Button>
        </Buttons>
      }
    >
      <p className="msg-quotes">
        <b>{message.from.name}</b> <span>{lineOf(unmarked(message.body), 200)}</span>
      </p>
      <Choices label="When" value={when} onChoose={setWhen} of={moments.map(({ id, title, at }) => ({ id, title, says: words(at) }))} />
    </Window>
  )
}

const MOST = 8
function PassOn({ facts, here, message, busy, onSend, onClose }: { facts: Facts; here: Id; message: Message; busy: boolean; onSend: (to: Id, text: string, name: string) => void; onClose: () => void }) {
  const { rooms } = useRooms(facts.project)
  const [find, setFind] = useState("")
  const [to, setTo] = useState<Id | null>(null)
  const [text, setText] = useState("")
  const words = find.trim().toLowerCase()
  const open = rooms.filter((room) => room.id !== here && room.may?.write !== false && !room.archived && roomName(room, facts.me?.id).toLowerCase().includes(words))
  const few = open.slice(0, MOST)
  const room = open.find(({ id }) => id === to)
  return (
    <Window
      open
      onClose={onClose}
      title="Pass it on"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} off={room ? undefined : "Choose first where it should go."} onPress={() => room && onSend(room.id, text.trim(), roomName(room, facts.me?.id))}>
            {room ? `Pass it on to ${roomName(room, facts.me?.id)}` : "Pass it on"}
          </Button>
        </Buttons>
      }
    >
      <p className="msg-quotes">
        <b>{message.from.name}</b> <span>{lineOf(unmarked(message.body), 200)}</span>
      </p>
      <Field label="Where to" value={find} onChange={setFind} example="A room, a colleague or a goal" type="search" first />
      <Choices label="Where to" value={to} onChoose={setTo} of={few.map((each) => ({ id: each.id, title: roomName(each, facts.me?.id), ...(each.about ? { says: lineOf(each.about, 120) } : {}) }))} />
      {open.length > few.length ? <p className="talk-first">{open.length - few.length} more. Write a part of the name.</p> : null}
      <Field label="Your line above it" value={text} onChange={setText} says="You can leave it empty." />
    </Window>
  )
}
