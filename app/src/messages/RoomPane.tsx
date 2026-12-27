import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useNow } from "../format"
import { NotRead } from "../goal/Reading"
import { useFactory } from "../here"
import { usePick } from "../remember"
import { viewport } from "../ui"
import { Button } from "../ui/Button"
import { Loading } from "../ui/Loading"
import type { MenuItem } from "../ui/Menu"
import { LastHeard } from "../ui/Trouble"
import { Below } from "./Below"
import { Exchange } from "./Exchange"
import { FactsContext, type Facts } from "./facts"
import { useItems } from "./items"
import { QuietDay, Steps, ThreadLine } from "./Lined"
import { useOutbox, type Message, type Out } from "./outbox"
import { useSaid, type Shown, type Which } from "./read"
import { rowsOf, type Row } from "./rows"
import { ActsContext, Leaving, Said, type Acts } from "./Said"
import { useSay } from "./pressed"
import { Say, type Spot } from "./Say"
import { TalkPane } from "./TalkPane"
import "../styles/messages.css"

/** `unless`: it is left out when somebody said just that in the room itself, as with the wish that began a goal. */
export type Extra = { key: string; at: number; extra: ReactNode; unless?: string }

type Props = {
  facts: Facts
  spot: Spot
  /** Two or more people read here. */
  crowd: boolean
  host?: Id
  closed?: boolean
  /** Something in it is not read yet, so it opens there. */
  unread: number
  /** Nobody writes in it: only to read, or it is closed. */
  silent?: boolean
  /** Who works on the task of this thread, until somebody answered in it. */
  works?: Id | null
  /** Exchanges in full in place of one line each. */
  full?: boolean
  /** Days on which nobody wrote become one line. */
  quiet?: boolean
  /** Nothing was said yet and nothing is read: a new talk. */
  none?: boolean
  /** The message to open at, from a link. */
  at?: Id | null
  extras?: readonly Extra[]
  /** What `toTalk` finds the field by. */
  talk?: string
  head?: ReactNode
  above?: ReactNode
  below?: ReactNode
  /** What stands there while nobody has said anything. */
  empty: ReactNode
  onThread?: (thread: Id) => void
  onSent?: (message: Message) => void
  act?: ReactNode
  autoFocus?: boolean
}

/**
 * What was shown of a room, so that somebody who comes back finds the older parts that were read already. It lies with the
 * answers of the factory, which are forgotten when somebody signs out: the next person here may not read the same rooms.
 */
const SHOWN = "room-shown/"
const KEEP = 12

const shownAt = (place: string, full = false): string => `${SHOWN}${place}/${full ? 1 : 0}`
/** A talk that began with this message is there at once, so whoever goes on writing does not wait for it to be read. */
export const beginWith = (factory: ReturnType<typeof useFactory>, place: string, message: Message): void => void factory.cache.set(shownAt(place), { items: [message], older: null, newer: null, firstNew: null } satisfies Shown)

/** A room or a thread: what was said in it, and the field. Every place where somebody talks with the team is one of these. */
export function RoomPane(props: Props) {
  const [at, setAt] = useState<Id | null>(props.at ?? null)
  // Another message to open at is another beginning: nothing of the part before is kept.
  return (
    <FactsContext value={props.facts}>
      <Inside key={`${props.spot.place}/${at ?? ""}/${props.full ? 1 : 0}`} {...props} at={at} onAt={setAt} />
    </FactsContext>
  )
}

type OutRow = { key: string; at: number; is: "out"; out: Out; follows: boolean }
type Any = (Row<ReactNode> & { bare?: boolean }) | OutRow

function Inside({ facts, spot, crowd, host, closed, unread, silent, works, full = false, quiet = true, none = false, at = null, extras, talk, head, above, below, empty, onThread, onSent, act, autoFocus, onAt }: Props & { onAt: (id: Id) => void }) {
  const { project, me } = facts
  const factory = useFactory()
  const { memory } = factory
  const { place, channel, thread } = spot
  const cache = shownAt(place, full)
  const which: Which = thread ? { thread } : { channel }
  const [begin] = useState(() => at ?? (unread > 0 ? ("new" as const) : null))
  const reading = useSaid(project, none ? null : which, begin, full, begin === null ? (factory.cache.get(cache) as Shown | undefined) : undefined)
  const { shown } = reading
  const outbox = useOutbox(place)
  const now = useNow()
  const say = useSay()

  useEffect(() => {
    if (!shown.items.length) return
    factory.cache.delete(cache)
    factory.cache.set(cache, shown)
    const all = [...factory.cache.keys()].filter((key) => key.startsWith(SHOWN))
    if (all.length > KEEP) factory.cache.delete(all[0]!)
  }, [factory, cache, shown])

  // What this window sent is there at once, and leaves the outbox when the room has it.
  const ids = useMemo(() => new Set(shown.items.map(({ id }) => id)), [shown.items])
  const { mine: out, arrived } = outbox
  useEffect(() => arrived(ids), [ids, out])
  const messages = useMemo(() => {
    const extra = shown.newer ? [] : out.flatMap(({ message }) => (message && !ids.has(message.id) && (thread !== null || message.thread === "general" || message.thread === message.id || message.thread === channel) ? [message] : []))
    return extra.length ? [...shown.items, ...extra] : shown.items
  }, [shown, ids, out, thread, channel])

  const rows = useMemo((): Any[] => {
    const all: Any[] = rowsOf<ReactNode>({ messages, threads: thread ? [] : reading.threads, tasks: facts.tasks, extras: (extras ?? []).filter(({ unless }) => !unless || !messages.some(({ body }) => body.trim() === unless)).map(({ key, at, extra }) => ({ key, at, extra })), firstNew: shown.firstNew, full, quiet, more: !!shown.older, now })
    let last = messages.at(-1)
    for (const each of out) {
      if (each.is === "there" || shown.newer) continue
      all.push({ key: each.key, at: each.at, is: "out", out: each, follows: !!last && !!me && last.from.id === me.id && !last.exchange && last.to.join() === each.to.join() && !each.quotes && each.at - last.at < 300_000 })
      last = undefined
    }
    return all
  }, [messages, reading.threads, thread, facts.tasks, extras, shown.firstNew, shown.older, shown.newer, full, quiet, out, me, Math.floor(now / 3_600_000)])

  // ── Read up to here ──
  const read = useDoingSoon("messages.read", project)
  const upTo = useRef(0)
  const timer = useRef(0)
  const wants = useRef<Message | null>(null)
  const { send: markRead, drawn: canRead } = read
  const onSeen = useCallback(
    (key: string) => {
      if (!canRead || silent) return
      const at = rows.findIndex((row) => row.key === key)
      const seen = rows.slice(0, at + 1).findLast((row) => row.is === "said")
      if (seen?.is !== "said" || seen.message.at <= upTo.current) return
      // Only when something new is among them: a room where all is read needs no word about it.
      if (!messages.some((message) => message.new && message.at > upTo.current && message.at <= seen.message.at)) return
      wants.current = seen.message
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        const last = wants.current
        if (!last) return
        upTo.current = last.at
        void markRead({ project, channel, message: last.id }, { says: "how far you have read" })
      }, 600)
    },
    [rows, messages, canRead, silent, markRead, project, channel],
  )
  useEffect(() => () => clearTimeout(timer.current), [])

  // ── What can be done with a message ──
  const [answers, setAnswers] = useState<Message | null>(null)
  const [changing, setChanging] = useState<Id | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const change = useDoingSoon("messages.change", project)
  const react = useDoingSoon("messages.react", project)
  const { items, missed, over } = useItems({ facts, spot, closed: !!closed, onAnswer: setAnswers, onChange: setChanging, onThread, put: reading.put })
  const jumpTo = (id: Id) => {
    const there = box.current?.querySelector<HTMLElement>(`[data-message="${CSS.escape(id)}"]`)
    if (!there) return onAt(id)
    there.scrollIntoView({ block: "center" })
    there.focus({ preventScroll: true })
  }
  const canWrite = useDoingSoon("messages.post", project).drawn && !silent
  const latestActs = useRef({ jumpTo, items, change, react, say, me })
  latestActs.current = { jumpTo, items, change, react, say, me }
  // The same as long as nothing in it changes, so that a letter in the field does not draw every message again.
  const acts = useMemo(
    (): Acts => ({
      crowd,
      closed: !!closed,
      ...(host ? { host } : {}),
      ...(canWrite ? { onAnswer: setAnswers } : {}),
      ...(react.drawn && !silent
        ? {
            onSign: (message, sign, on) => {
              const { me, react, say } = latestActs.current
              const signs = (message.signs ?? []).map((each) => ({ ...each, who: each.who.filter((who) => each.sign !== sign || who.id !== me?.id) }))
              const mine = { kind: "person" as const, id: me?.id ?? "", name: me?.name ?? "You", for: null, through: "app" as const }
              if (on && !signs.some((each) => each.sign === sign)) signs.push({ sign, who: [] })
              // It shows at once. When it did not arrive, it goes back to what it was.
              reading.put({ ...message, signs: signs.map((each) => (on && each.sign === sign ? { ...each, who: [...each.who, mine] } : each)).filter((each) => each.who.length) } as Message)
              void react.send({ project, message: message.id, sign, on }, { says: "your sign" }).then((sent) => say(sent, "") || reading.put(message))
            },
          }
        : {}),
      onJump: (id) => latestActs.current.jumpTo(id),
      ...(onThread ? { onThread } : {}),
      items: (message) => latestActs.current.items(message),
      changing,
      onChanged: async (message, text) => {
        const { change, say } = latestActs.current
        if (text === null || text === message.body || !text) return setChanging(null)
        const sent = await change.send({ project, message: message.id, text }, { says: "the new words" })
        if (!say(sent, "")) return
        if (sent.is === "done") reading.put(sent.data)
        setChanging(null)
      },
      busy: change.busy,
    }),
    [crowd, closed, host, canWrite, react.drawn, silent, changing, change.busy, project, onThread, reading.put],
  )

  // ── The keyboard in the talk ──
  const field = () => box.current?.querySelector<HTMLTextAreaElement>(".goal-foot textarea")
  const toMessage = (from: Element | null, by: 1 | -1): boolean => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[data-message]") ?? [])]
    const at = from ? all.indexOf(from as HTMLElement) : by < 0 ? all.length : -1
    const next = all[at + by]
    next?.focus()
    next?.scrollIntoView({ block: "nearest" })
    return !!next
  }
  const keys = (event: KeyboardEvent) => {
    const on = (event.target as HTMLElement).closest<HTMLElement>("[data-message]")
    if (!on || (event.target as HTMLElement).closest("textarea, .menu, .popover")) return
    if (event.key === "ArrowUp") toMessage(on, -1)
    else if (event.key === "ArrowDown") toMessage(on, 1) || field()?.focus()
    else if (event.key === "Home") toMessage(null, 1)
    else if (event.key === "End") toMessage(null, -1)
    else if (event.key === "Escape") field()?.focus()
    else if (event.key === "Enter" && event.target === on) on.querySelector<HTMLElement>('.msg-acts [aria-haspopup="menu"]')?.click()
    else return
    event.preventDefault()
  }

  // On a phone the field becomes one line when it loses the focus. Then the talk moves down between the touch and the release, and the
  // press goes beside the button. So a button in the talk leaves the focus where it is.
  const hold = (event: MouseEvent) => {
    if (viewport() === "phone" && document.activeElement === field() && (event.target as HTMLElement).closest("button")) event.preventDefault()
  }

  if (reading.is === "failed") return <Alone head={head}><NotRead why={reading.why!} what="What was said here" works="The other rooms, and the goals and everything in them." until="What you typed is kept." /></Alone>
  if (reading.is === "loading") return <Alone head={head}><Loading shape="talk" what="What was said here" /></Alone>

  const lastSaid = messages.findLast((message) => message.kind !== ("notice" as never) && !message.exchange)
  const othersAt = messages.findLast((message) => message.from.kind === "person" && message.from.id !== me?.id && !message.exchange)?.at ?? 0
  const answered = thread ? messages.findLast((message) => message.from.id !== me?.id && !message.exchange && message.kind === "word")?.from : undefined
  const fresh = messages.filter((message) => message.new).length
  const draw = (row: Any): ReactNode => {
    if (row.is === "out") return <Leaving out={row.out} follows={row.follows} />
    const line = row.first ? <NewLine count={fresh} onAsk={closed || host === "quin" ? undefined : missed} /> : null
    return (
      <>
        {line}
        {row.is === "said" ? <Said message={row.message} follows={row.follows} latest={row.message === lastSaid} /> : null}
        {row.is === "steps" ? <Steps of={row.of} more={!!shown.older && row === rows[0]} /> : null}
        {row.is === "talk" ? <Exchange talk={row.talk} project={project} at={row.at} open={full} /> : null}
        {row.is === "thread" ? <ThreadLine row={row} onOpen={() => onThread?.(row.thread.id)} /> : null}
        {row.is === "quiet" ? <QuietDay row={row}>{() => row.rows.map((each) => <div key={each.key}>{draw(each)}</div>)}</QuietDay> : null}
        {row.is === "extra" ? row.extra : null}
      </>
    )
  }
  return (
    <ActsContext value={acts}>
      <div className="room" ref={box} onKeyDown={keys} onMouseDown={hold}>
        <At place={place} rows={rows} first={at ?? shown.firstNew} memory={memory} jump={begin !== null}>
          <TalkPane<Any>
            place={place}
            {...(talk ? { talk } : {})}
            head={head}
            said={rows}
            row={draw}
            {...(reading.readOlder ? { older: reading.readOlder } : {})}
            {...(reading.readNewer ? { newer: reading.readNewer, latest: reading.toLatest } : {})}
            counts={(row) => row.is === "said" && row.message.from.id !== me?.id}
            onSeen={onSeen}
            above={
              <>
                {above}
                {reading.is === "old" ? <LastHeard at={reading.at!} /> : null}
                {!rows.length ? <div className="room-empty">{empty}</div> : null}
              </>
            }
            below={below}
            {...(canWrite
              ? {
                  foot: (jump: () => void) => (
                    <>
                      <SecondPerson facts={facts} crowd={crowd && !closed} />
                      <Say
                        facts={facts}
                        spot={spot}
                        crowd={crowd}
                        {...(host ? { host } : {})}
                        closed={!!closed}
                        threadBy={answered?.id ?? works ?? null}
                        answers={answers}
                        onAnswered={() => setAnswers(null)}
                        othersAt={othersAt}
                        onSent={(sent) => {
                          requestAnimationFrame(jump)
                          void sent.then((message) => message && onSent?.(message))
                        }}
                        act={act}
                        onUp={() => toMessage(null, -1)}
                        {...(autoFocus ? { autoFocus } : {})}
                      />
                    </>
                  ),
                }
              : {})}
          />
        </At>
        {over}
      </div>
    </ActsContext>
  )
}

/** The place where it opens is set before anything is drawn: at the first message you have not read, with a little of what came before. */
function At({ place, rows, first, memory, jump, children }: { place: string; rows: readonly Any[]; first: Id | null; memory: ReturnType<typeof useFactory>["memory"]; jump: boolean; children: ReactNode }) {
  useState(() => {
    const row = jump && first ? rows.find((row) => row.key === first) : undefined
    if (row) {
      memory.setPlace(place, { top: 0, at: row.at, off: 96 })
      memory.tails.delete(place)
    } else if (jump) memory.setPlace(place, null)
    else {
      // Somebody who comes back to a part that is not here any more comes to the latest instead.
      const was = memory.place(place)?.at
      if (was !== undefined && rows.length && was < rows[0]!.at) memory.setPlace(place, null)
    }
  })
  return children
}

function Alone({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="goal-pane">
      {head}
      <div className="goal-body">
        <div className="page">{children}</div>
      </div>
    </div>
  )
}

/** Above the first message you have not read. It stays there until you leave, however much you read. */
function NewLine({ count, onAsk }: { count: number; onAsk: MenuItem | undefined }) {
  // What was read since does not count down before your eyes.
  const [first] = useState(count)
  return (
    <div className="msg-new" role="separator" aria-label="New from here">
      <span>New</span>
      {first >= 8 && onAsk ? (
        <Button kind="link" onPress={onAsk.onSelect}>
          {onAsk.label}
        </Button>
      ) : null}
    </div>
  )
}

/** Once, when somebody who was alone with the team no longer is: from then on nobody answers by itself. */
function SecondPerson({ facts, crowd }: { facts: Facts; crowd: boolean }) {
  const [was, setWas] = usePick<"alone" | "told" | "">(`${facts.project}/crowd`, "")
  const isCrowd = facts.people.length > 0
  useEffect(() => {
    if (facts.known && !isCrowd && was !== "alone") setWas("alone")
  }, [isCrowd, was, facts.known, setWas])
  if (!crowd || !isCrowd || was !== "alone") return null
  return (
    <Below
      act={
        <Button kind="link" onPress={() => setWas("told")}>
          All right
        </Button>
      }
    >
      {facts.people.at(-1)!.name} reads here too now. From here on nobody answers by itself: name Quin or a colleague.
    </Below>
  )
}
