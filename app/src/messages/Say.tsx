import { IconChevronDown, IconX } from "@tabler/icons-react"
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useName } from "../ask/name"
import { useNow } from "../format"
import { Slash } from "../find/Slash"
import { usePick, useTabDraft } from "../remember"
import { viewport } from "../ui"
import { Button, IconButton } from "../ui/Button"
import { AgentFace, PersonFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import type { Mentioned } from "../ui/Mentions"
import { Writing } from "../ui/Writing"
import type { Facts } from "./facts"
import { useOutbox, type Message } from "./outbox"
import { lineOf } from "./plain"
import { listed, PEOPLE, QUIN, receiver, type Someone } from "./receiver"
import { Below } from "./Below"
import "../styles/messages.css"

type Last = { who: string | null; at: number } | null
const isLast = (value: unknown): value is Last => value === null || (typeof value === "object" && "who" in value && "at" in value && typeof value.at === "number")

export type Spot = {
  /** Under which name the unsent text is kept, and what is on its way. */
  place: string
  /** The room. */
  channel: Id
  /** The task, the goal or the message whose thread this is. Null: the room itself. */
  thread: Id | null
}

type Props = {
  facts: Facts
  spot: Spot
  /** Two or more people read here. */
  crowd: boolean
  /** Whose room it is: a colleague, or Quin. */
  host?: Id
  /** Only the people in it read this, and nobody else can be called. */
  closed?: boolean
  /** Who answered last in this thread, or works on its task. */
  threadBy?: Id | null
  /** What the next message answers. */
  answers?: Message | null
  onAnswered?: () => void
  /** When another person wrote here last. */
  othersAt?: number
  /** Right after it was sent. */
  onSent?: (message: Promise<Message | null | undefined>) => void
  /** More buttons beside the field: "Take over". */
  act?: ReactNode
  /** Up, in a field with nothing in it: back into what was said. */
  onUp?: () => void
  autoFocus?: boolean
}

export const faceOf = (one: Someone, size: "s" | "m" = "s"): ReactNode => (one.kind === "person" ? <PersonFace name={one.name} size={size} quiet /> : <AgentFace id={one.id} name={one.name} size={size} quiet />)

/** The field to write in. It always says who reads it, and that changes while somebody types a name. */
export function Say({ facts, spot, crowd, host, closed = false, threadBy, answers = null, onAnswered, othersAt = 0, onSent, act, onUp, autoFocus }: Props) {
  const { project, among, agents } = facts
  const [text, setText] = useTabDraft(spot.place)
  const latest = useRef(text)
  latest.current = text
  const [last, setLast] = usePick<Last>(`${spot.place}/whom`, null, isLast)
  const [picked, setPicked] = useState<string | null>(null)
  const [away, setAway] = useState<readonly string[]>([])
  const posting = useDoingSoon("messages.post", project)
  const { why, post, heard } = useOutbox(spot.place)
  const factory = useName()
  const now = useNow()
  const field = useRef<HTMLDivElement>(null)
  // What was typed already goes on at its end.
  useEffect(() => {
    const area = field.current?.querySelector("textarea")
    if (area && area === document.activeElement) area.setSelectionRange(area.value.length, area.value.length)
  }, [])
  useEffect(() => {
    if (answers) field.current?.querySelector("textarea")?.focus()
  }, [answers])
  if (!posting.drawn) return null

  const here = closed ? among.filter(({ kind }) => kind === "person") : among
  const whom = receiver({ text, among: here, crowd, ...(host ? { host } : {}), closed, picked, away, answers: answers?.from.id ?? null, thread: threadBy ?? null, last: last && { ...last, since: othersAt > last.at }, now })
  const who = whom.is === "agents" ? whom.who : []
  const first = who[0]
  const busy = (one: Someone) => agents.find(({ id }) => id === one.id)?.state === "working"

  const send = () => {
    const words = text.trim()
    if (!words || whom.is === "which" || whom.is === "many") return
    setText("")
    setPicked(null)
    setAway([])
    setLast({ who: first?.id ?? null, at: Date.now() })
    onAnswered?.()
    // In her own room she needs no place beside her name. Everybody else is told where the talk is.
    const own = !!first && spot.thread === null && (first.id === spot.channel || (host === QUIN && first.id === QUIN))
    const sent = post(
      {
        project,
        to: first?.id ?? spot.channel,
        ...(own || (!first && spot.thread === null) ? {} : { thread: spot.thread ?? spot.channel }),
        ...(who.length > 1 ? { also: who.slice(1).map(({ id }) => id) } : {}),
        ...(answers ? { quotes: answers.id } : {}),
        text: words,
      },
      { to: who.map(({ id }) => id), ...(answers ? { quotes: { message: answers.id, from: answers.from, body: answers.body.slice(0, 300) } } : {}) },
    )
    onSent?.(sent)
    void sent.then((message) => {
      // It did not arrive. The words come back, before whatever was typed since.
      if (message === null) setText(latest.current.trim() ? `${words}\n\n${latest.current}` : words)
    })
  }

  /** Presses the name in the field away: for this message somebody else is asked, or nobody. */
  const pressAway = () => {
    setPicked(null)
    setAway([...away, ...who.map(({ id }) => id)])
    field.current?.querySelector("textarea")?.focus()
  }
  const canPressAway = !!first && (whom.is === "agents" && whom.by !== "quin") && first.id !== host
  const keys = (event: KeyboardEvent) => {
    if (!(event.target instanceof HTMLTextAreaElement) || event.nativeEvent.isComposing) return
    if (event.key === "Backspace" && !event.target.value && canPressAway) {
      event.preventDefault()
      pressAway()
    } else if (event.key === "ArrowUp" && !event.target.value && onUp) {
      event.preventDefault()
      onUp()
    } else if (event.key === "Escape" && answers) {
      event.stopPropagation()
      onAnswered?.()
    }
  }
  const choose = (id: string) => {
    setPicked(id)
    setAway(away.filter((one) => one !== id))
    requestAnimationFrame(() => field.current?.querySelector("textarea")?.focus())
  }
  const items = (): MenuItem[] => {
    const at = (one: Someone) => (busy(one) ? "at work" : undefined)
    const team = here.filter(({ kind }) => kind === "agent").sort((a, b) => Number(b.id === QUIN) - Number(a.id === QUIN) || Number(busy(b)) - Number(busy(a)))
    return [
      ...team.map((one) => ({ id: one.id, label: one.name, says: one.says, hint: at(one), lead: faceOf(one, "m"), checked: who.some(({ id }) => id === one.id), onSelect: () => choose(one.id) })),
      ...(crowd ? [{ id: PEOPLE, label: "People here", says: "Nobody answers by itself", divided: true, checked: whom.is === "people", onSelect: () => choose(PEOPLE) }] : []),
    ]
  }
  const mention = (words: string): Mentioned[] => {
    const plain = words.toLowerCase()
    const score = (name: string) => (name.toLowerCase().startsWith(plain) ? 0 : name.toLowerCase().includes(plain) ? 1 : 2)
    // Quin, whoever is at work, the people, and then everybody who is free.
    const near = (one: Someone) => (one.id === QUIN ? 0 : busy(one) ? 1 : one.kind === "person" ? 2 : 3)
    return here
      .filter(({ name }) => score(name) < 2)
      .sort((a, b) => score(a.name) - score(b.name) || near(a) - near(b))
      .map((one) => ({ id: one.id, name: one.name, says: one.says, lead: faceOf(one) }))
  }

  const names = listed(who.map(({ name }) => name))
  const reads =
    whom.is === "agents"
      ? facts.mute
        ? `${names} ${who.length > 1 ? "answer" : "answers"} when a model is connected.`
        : who.length > 1
        ? `${names} each answer once.`
        : first!.id === QUIN
          ? "Quin answers."
          : busy(first!)
            ? `${names} reads it at the next step.`
            : `${names} answers.`
      : closed
        ? "Only the people in this talk read it."
        : crowd
          ? whom.is === "people" && whom.named.length
            ? `For people here. It calls ${listed(whom.named.map(({ name }) => name))}.`
            : "For people here. Quin answers when you name him."
          : "It stays here. Nobody answers it."
  const off = posting.off ?? (whom.is === "which" ? `Choose first which ${whom.name} reads it.` : whom.is === "many" ? "Three colleagues at most read one message." : undefined)
  return (
    <div ref={field} className="say" onKeyDownCapture={keys}>
      {why ? (
        <p className="goal-outcome" role="alert" data-bad="">
          {why.says} Your words are back in the field.
        </p>
      ) : null}
      {facts.mute && !closed ? <Below>No model is connected, so nobody can answer yet. {factory} keeps what you write.</Below> : null}
      {answers ? (
        <div className="say-answers">
          <span>
            <b>{answers.from.name}</b> {lineOf(answers.body, 160)}
          </span>
          <IconButton icon={IconX} label="Do not answer this" onPress={onAnswered} />
        </div>
      ) : null}
      {whom.is === "which" ? (
        // A line of its own: beside the send button there is no room for it on a phone.
        <div className="say-which" role="group" aria-label={`Which ${whom.name}`}>
          <span>Two are called {whom.name}. Who should read it?</span>
          {whom.of.map((one) => (
            <Button key={one.id} onPress={() => choose(one.id)}>
              {one.name}, {one.says ?? one.kind}
            </Button>
          ))}
        </div>
      ) : null}
      <Writing
        asks={first ? `Say something to ${names}` : closed ? `Write to ${listed(here.map(({ name }) => name)) || "them"}` : "Write something"}
        reader={host && host !== QUIN ? `${reads} Everybody in this project can read this.` : reads}
        value={text}
        onChange={(next) => {
          if (why) heard()
          // With the last letter goes what was chosen for it.
          if (!next && text) setAway([])
          setText(next)
        }}
        onSend={send}
        mention={mention}
        finds={Slash}
        off={off}
        act={
          <>
            {act}
            {whom.is === "which" || closed || host === QUIN ? null : (
              <span className="say-whom">
                <MenuButton label={first ? `${names} reads it. Choose somebody else` : "Choose who should answer"} items={items} placement="top-end" className="button button-ghost">
                  {first && who.length === 1 ? faceOf(first) : null}
                  <span>{first ? names : crowd ? "People here" : "Nobody"}</span>
                  <Icon of={IconChevronDown} size={14} />
                </MenuButton>
                {canPressAway ? <IconButton icon={IconX} label={`Not to ${names}`} onPress={pressAway} /> : null}
              </span>
            )}
          </>
        }
        // On a phone the keyboard would take the half of the talk that somebody came to read.
        autoFocus={autoFocus && viewport() !== "phone"}
      />
    </div>
  )
}
