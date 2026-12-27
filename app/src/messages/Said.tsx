import { IconArrowBackUp, IconCheck, IconCircleCheck, IconDots, IconEye, IconHeart, IconX } from "@tabler/icons-react"
import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Id } from "@protocol"
import { Proposal } from "../ask/Proposal"
import type { Proposal as Wanted } from "../ask/waiting"
import { Face, type Actor } from "../goal/Who"
import { forOwner, noIds, sizeOf, type Names } from "../goal/words"
import { Button, IconButton } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Icon, type TablerIcon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { When } from "../ui/When"
import { Writing } from "../ui/Writing"
import { Below } from "./Below"
import { Clock } from "./Clock"
import { jobOf, useKnownFacts } from "./facts"
import type { Message, Out } from "./outbox"
import { lineOf, seen, unmarked } from "./plain"
import { listed, QUIN } from "./receiver"
import { OnItsWay, Under } from "./Under"
import { useKnown, Words } from "./Words"

const NO_NAMES: Names = new Map()

export type Sign = "yes" | "no" | "thanks" | "looking" | "done"
export const SIGNS: Record<Sign, { icon: TablerIcon; name: string }> = {
  thanks: { icon: IconHeart, name: "Thanks" },
  yes: { icon: IconCheck, name: "Yes" },
  no: { icon: IconX, name: "No" },
  looking: { icon: IconEye, name: "I look at it" },
  done: { icon: IconCircleCheck, name: "Done" },
}

/** What can be done with a message in this room. The room has the calls, so that a hundred messages do not each have their own. */
export type Acts = {
  /** Two or more people read here. */
  crowd: boolean
  /** Only the people in it read this, so it goes without saying whom a message is for. */
  closed?: boolean
  /** Whose room it is. Her name needs no word behind it there. */
  host?: Id
  onAnswer?: (message: Message) => void
  onSign?: (message: Message, sign: Sign, on: boolean) => void
  onJump: (id: Id) => void
  onThread?: (id: Id) => void
  items: (message: Message) => MenuItem[]
  /** The message whose words are being changed. */
  changing: Id | null
  onChanged: (message: Message, text: string | null) => void
  busy: boolean
}
export const ActsContext = createContext<Acts | null>(null)

/** Somebody's face, for Quin too: he is the one who leads, by whatever name the record has him. */
const faced = (who: Actor): Actor => (who.id === QUIN ? { ...who, id: "foreman-1" } : who)

type Props = { message: Message; follows?: boolean; latest?: boolean }

/** What one person or colleague said, with what became of it below. The words are only ever words, whoever wrote them. */
export const Said = memo(function Said({ message, follows = false, latest = false }: Props) {
  const facts = useKnownFacts()
  const acts = useContext(ActsContext)!
  const go = useKnown(facts.project)
  const { from, quotes, files = [], signs = [], replies, cards = [], steps = [], writing } = message
  const mine = facts.me?.id === from.id
  const state = writing ? "working" : from.kind === "agent" && from.id !== QUIN ? facts.agents.find(({ id }) => id === from.id)?.state : from.kind === "agent" ? "idle" : undefined
  if (message.removed)
    return (
      <p className="msg-gone">
        {from.name} deleted a message <Clock at={message.at} />
      </p>
    )
  const job = from.kind === "agent" && from.id !== acts.host ? jobOf(from.id, facts.agents) : ""
  const items = acts.items(message)
  // A colleague's words lose what only the record calls things. Where they link into the text, the places must stay.
  const parts = from.kind === "person" || message.links?.length ? { says: message.body, more: "" } : forOwner(message.body)
  const words = from.kind === "person" || message.links?.length ? parts.says : noIds(parts.says, NO_NAMES)
  return (
    <article className="msg" data-message={message.id} data-follows={follows || undefined} tabIndex={-1} aria-label={`${from.name}, ${lineOf(unmarked(message.body), 80)}`}>
      {follows ? <Clock at={message.at} /> : <Face who={faced(from)} size="l" state={state} />}
      <div className="msg-words">
        {follows ? null : (
          <header>
            <b>{from.name}</b>
            {job ? <span className="msg-job">{job}</span> : null}
            {from.kind === "agent" ? <span className={job ? "sr-only" : "msg-job"}>agent</span> : null}
            <To ids={from.kind !== "person" && message.answers ? [] : message.to} text={message.body} />
            <Clock at={message.at} />
          </header>
        )}
        {quotes ? (
          <button type="button" className="msg-quotes" onClick={() => acts.onJump(quotes.message)}>
            <b>{quotes.from.name}</b> <span>{quotes.body ? lineOf(unmarked(quotes.body), 200) : "a message that was deleted"}</span>
          </button>
        ) : null}
        {acts.changing === message.id ? (
          <Change message={message} />
        ) : (
          <Body text={words}>
            <Words text={words} links={message.links} names={facts.names} stateOf={facts.stateOf} onKnown={go} />
          </Body>
        )}
        {parts.more ? (
          <Fold name="Details for the team">
            <Words text={noIds(parts.more, NO_NAMES)} names={null} />
          </Fold>
        ) : null}
        {message.edited ? (
          <span className="msg-edited" title={`Changed by ${from.name}`}>
            changed <When at={message.edited} />
          </span>
        ) : null}
        {writing ? <Below>{steps.some(({ done }) => !done) ? "Looks something up" : message.body ? "Still writes" : "Thinks about it"}</Below> : null}
        {files.length ? (
          <ul className="msg-files" aria-label="Came with it">
            {files.map((file) => (
              <li key={file.file} className="chip">
                <span className="truncate">{seen(file.name)}</span>
                <span className="msg-size">{sizeOf(file.bytes)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {cards.map((card) => (
          <Proposal key={card.id} of={card as Wanted} inTalk />
        ))}
        {signs.length ? (
          <ul className="msg-signs" aria-label="Signs">
            {signs.map(({ sign, who }) => {
              const on = who.some(({ id }) => id === facts.me?.id)
              const { icon, name } = SIGNS[sign]
              const whose = `${name}: ${listed(who.map((one) => (one.id === facts.me?.id ? "you" : one.name)))}`
              return (
                <li key={sign}>
                  <button type="button" className="msg-sign" aria-pressed={on} aria-label={whose} title={whose} disabled={!acts.onSign} onClick={() => acts.onSign?.(message, sign, !on)}>
                    <Icon of={icon} size={14} />
                    {who.length}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : null}
        <Under message={message} project={facts.project} mine={mine} latest={latest} />
        {replies?.count && acts.onThread ? (
          <button type="button" className="msg-replies" onClick={() => acts.onThread!(message.id)}>
            {replies.count === 1 ? "1 answer" : `${replies.count} answers`}
            {replies.new ? <b>{replies.new} new</b> : null}
            {replies.last ? <When at={replies.last} /> : null}
          </button>
        ) : null}
      </div>
      <span className="msg-acts">
        {acts.onSign ? <IconButton icon={IconHeart} label="Say thanks" onPress={() => acts.onSign!(message, "thanks", !signs.some(({ sign, who }) => sign === "thanks" && who.some(({ id }) => id === facts.me?.id)))} /> : null}
        {acts.onAnswer ? <IconButton icon={IconArrowBackUp} label={`Answer ${mine ? "this" : from.name}`} onPress={() => acts.onAnswer!(message)} /> : null}
        {items.length ? (
          <MenuButton label={`What you can do with this message of ${mine ? "yours" : from.name}`} items={items} placement="bottom-end">
            <Icon of={IconDots} />
          </MenuButton>
        ) : null}
      </span>
    </article>
  )
})

/** Whom it is for, when neither the words nor the place say so. */
function To({ ids, text }: { ids: readonly Id[]; text: string }) {
  const { me, among } = useKnownFacts()
  const acts = useContext(ActsContext)!
  const names = acts.closed ? [] : ids.filter((id) => id !== acts.host).flatMap((id) => (id === me?.id ? "you" : (among.find((one) => one.id === id)?.name ?? [])))
  const words = text.toLowerCase()
  return names.some((name) => name === "you" || !words.includes(name.toLowerCase())) ? <span>to {listed(names)}</span> : null
}

/** Six lines, then all of it on request. A short text is not even measured. */
function Body({ text, children }: { text: string; children: React.ReactNode }) {
  const long = text.length > 320 || text.split("\n").length > 6
  const box = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState(false)
  const [cut, setCut] = useState(long)
  useLayoutEffect(() => {
    const element = box.current
    if (!long || all || !element) return
    const look = () => setCut(element.scrollHeight > element.clientHeight + 4)
    look()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(look)
    watch.observe(element)
    return () => watch.disconnect()
  }, [long, all, text])
  if (!long) return children
  return (
    <>
      <div ref={box} className="msg-long" data-cut={(!all && cut) || undefined} data-all={all || undefined}>
        {children}
      </div>
      {cut ? (
        <Button kind="link" onPress={() => setAll(!all)}>
          {all ? "Less of it" : "All of it"}
        </Button>
      ) : null}
    </>
  )
}

/** The words of a message of your own, in a field at their place. */
function Change({ message }: { message: Message }) {
  const acts = useContext(ActsContext)!
  const [text, setText] = useState(message.body)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const area = box.current?.querySelector("textarea")
    area?.focus()
    area?.setSelectionRange(area.value.length, area.value.length)
  }, [])
  return (
    <div ref={box} className="msg-change" onKeyDown={(event) => event.key === "Escape" && (event.stopPropagation(), acts.onChanged(message, null))}>
      <Writing
        asks="Your message"
        reader="Whoever had read it gets the new words."
        value={text}
        onChange={setText}
        onSend={() => acts.onChanged(message, text.trim())}
        sending={acts.busy}
        send="Keep the new words"
        act={
          <Button kind="bare" onPress={() => acts.onChanged(message, null)}>
            Leave it as it was
          </Button>
        }
      />
    </div>
  )
}

/** The words that began a goal. They stand first in its talk, and are changed on its page and not here. */
export function Wish({ from, at, text }: { from: Actor; at: number; text: string }) {
  return (
    <article className="msg">
      <Face who={faced(from)} size="l" />
      <div className="msg-words">
        <header>
          <b>{from.name}</b>
          <Clock at={at} />
        </header>
        <Body text={text}>
          <Words text={text} names={null} />
        </Body>
      </div>
    </article>
  )
}

/** What was just sent, at the place where it will stand. */
export function Leaving({ out, follows }: { out: Out; follows: boolean }) {
  const facts = useKnownFacts()
  const me = facts.me ?? { id: "", name: "You" }
  return (
    <article className="msg" data-follows={follows || undefined} data-leaving="">
      {follows ? <Clock at={out.at} /> : <Face who={{ kind: "person", ...me }} size="l" />}
      <div className="msg-words">
        {follows ? null : (
          <header>
            <b>{me.name}</b>
            <To ids={out.to} text={out.text} />
            <Clock at={out.at} />
          </header>
        )}
        {out.quotes ? (
          <p className="msg-quotes">
            <b>{out.quotes.from.name}</b> <span>{lineOf(unmarked(out.quotes.body), 200)}</span>
          </p>
        ) : null}
        <Words text={out.text} names={facts.names} />
        <OnItsWay out={out} />
      </div>
    </article>
  )
}

