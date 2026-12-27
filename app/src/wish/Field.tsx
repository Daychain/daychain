// The field for a wish, on Home and at the first start. The words become a goal at once. A question gets an answer in its place,
// and something that is on its way already is offered to that goal.
//
// The words stay in the field until the factory has them, and on this device until then: also when the window closes while
// they are on their way. The next window looks whether they became a goal, so nobody sends them twice.

import { IconX } from "@tabler/icons-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { fateOf, useCalls, useCan, useChange, useRead, useStatus, wordsOf } from "../calls"
import { FactoryContext, useFactory } from "../here"
import type { Goal } from "../home/order"
import { standing } from "../rooms"
import { usePick, useTabDraft } from "../remember"
import { own, useStore } from "../store"
import { say } from "../ui"
import { Button, IconButton } from "../ui/Button"
import { MenuButton } from "../ui/Menu"
import type { Mentioned } from "../ui/Mentions"
import { StateMark } from "../ui/StateMark"
import { Writing } from "../ui/Writing"
import { SAY } from "../words"
import { Answer, isTalk, type Talk } from "./Answer"
import { begun } from "./begin"
import { openGoal, sayThere } from "./open"
import { useTarget, type Target } from "./target"
import { alreadyIn, isQuestion, titleOf } from "./words"
import "../styles/wish.css"

type Props = {
  /** Where the field stands. What is typed there is kept for that place. */
  place: string
  /** The one that is meant by "say what you want", wherever that is pressed. */
  main?: boolean
}

type Sent = { at: number; project: string } | null
const isSent = (value: unknown): value is Sent => value === null || (!!value && typeof value === "object" && typeof (value as { at?: unknown }).at === "number" && typeof (value as { project?: unknown }).project === "string")

const LIVE = ["draft", "contract", "planned", "running", "validating", "paused"] as const
/** The clocks of two computers are never quite the same. */
const CLOCKS_MS = 10 * 60_000
/** An answer about how things stand is old after a day. */
const A_DAY = 86_400_000

export function WishField(props: Props) {
  const target = useTarget()
  const front = useFactory()
  const { now } = target
  const to = now?.factory
  const key = `wish/${props.place}`
  // Writing can begin before anybody answered. The words are kept with the factory in front, and go along to the one they are for.
  useEffect(() => {
    if (!to || to === front) return
    const begun = own(front.memory.drafts.get(), key)
    if (!begun?.trim() || own(to.memory.drafts.get(), key)?.trim()) return
    to.memory.setDraft(key, begun)
    front.memory.setDraft(key, "")
  }, [to, front, key])
  if (!now) return <Waiting {...props} known={target.known} />
  return (
    <FactoryContext.Provider value={now.factory}>
      <Ready key={now.factory.id} {...props} to={now} all={target.all} choose={target.choose} />
    </FactoryContext.Provider>
  )
}

function Waiting({ place, known }: Props & { known: boolean }) {
  const [words, setWords] = useTabDraft(`wish/${place}`)
  return (
    <div className="wish-field">
      <Writing asks={ASKS} reader="" value={words} onChange={setWords} onSend={() => {}} off={known ? "There is no project yet that could take it. What you write stays here." : "One moment. The factory has not answered yet."} send="Send to Quin" />
    </div>
  )
}

const ASKS = "What do you want to make better?"

function Ready({ place, main = false, to, all, choose }: Props & { to: Target; all: readonly Target[]; choose: (id: string) => void }) {
  const factory = useFactory()
  const calls = useCalls()
  const { memory } = factory
  const project = to.project.id
  const { name } = to
  const key = `wish/${place}`
  const [words, setWords] = useTabDraft(key)
  const [sent, setSent] = usePick<Sent>(`${key}/sent`, null, isSent)
  const [talk, setTalk] = usePick<Talk | null>(`${key}/talk`, null, isTalk)
  const box = useRef<HTMLDivElement | null>(null)

  const create = useChange("goals.create")
  const begin = useChange("chats.create")
  const speak = useChange("chats.send")
  const busy = create.busy || begin.busy || speak.busy
  const can = useCan("goals.create", project)
  const mayAsk = useCan("chats.create", project) === "yes"
  const away = useStatus().is === "away"
  const text = words.trim()

  /** The words are where they should be: takes them out of the field, unless somebody went on writing meanwhile. */
  const arrived = useCallback(
    (given: string) => {
      if ((own(memory.drafts.get(), key) ?? "").trim() === given) memory.setDraft(key, "")
      memory.setPick(`${key}/sent`, null)
      memory.flush()
    },
    [memory, key],
  )

  const wish = async (given: string): Promise<boolean> => {
    const still = standing()
    setSent({ at: Date.now(), project })
    // Now and not in a moment: the window can close right after this.
    memory.flush()
    const end = await create.send({ project, title: titleOf(given), text: given }, { says: "your wish" })
    const stayed = still()
    if (end.is === "done") {
      arrived(given)
      say("It is a goal now", false)
      if (stayed) openGoal(factory, project, end.data.id)
      else setThere(end.data)
    } else if (end.is === "no") memory.setPick(`${key}/sent`, null)
    return end.is === "done"
  }

  const ask = async (given: string): Promise<void> => {
    let chat = talk?.project === project ? talk.chat : null
    if (!chat) {
      const made = await begin.send({ project }, { says: "your question" })
      if (made.is !== "done") return
      chat = made.data.id
    }
    const end = await speak.send({ chat, text: given }, { says: "your question" })
    if (end.is !== "done") return
    setTalk({ chat, project, reply: end.data.reply.id, words: given, at: end.data.asked.at })
    arrived(given)
  }

  const give = (): void => {
    create.again()
    begin.again()
    speak.again()
    void (isQuestion(text) && mayAsk ? ask(text) : wish(text))
  }

  // ── A window that closed while the words were on their way ─────────────────
  const looking = sent && text && !create.busy ? sent : null
  const newest = useRead("goals.list", looking ? { project: looking.project, limit: 20 } : null)
  const became = looking ? (newest.data?.items.find((goal) => goal.text.trim() === text && goal.created > looking.at - CLOCKS_MS) ?? null) : null
  const [there, setThere] = useState<Goal | null>(null)
  useEffect(() => {
    if (!became) return
    setThere(became)
    arrived(became.text.trim())
  }, [became, arrived])

  // ── What it could be about ─────────────────────────────────────────────────
  const live = useRead("goals.list", text.length > 8 || words.includes("@") ? { project, state: [...LIVE], limit: 200 } : null)
  const team = useRead("agents.list", words.includes("@") ? { project, limit: 200 } : null)
  const near = !busy && !isQuestion(text) ? alreadyIn(text, live.data?.items ?? []) : null
  const mention = (part: string): Mentioned[] => {
    const like = part.toLowerCase()
    const goals = (live.data?.items ?? []).map(({ id, title }) => ({ id, name: title, says: "goal" }))
    const people = (team.data?.items ?? []).map(({ id, name }) => ({ id, name, says: "in the team" }))
    return [...people, ...goals].filter((each) => each.name.toLowerCase().includes(like))
  }

  // ── "Say what you want", pressed somewhere else ────────────────────────────
  const wanted = useStore(begun, (all) => (main ? all : null))
  useEffect(() => {
    if (!wanted) return
    if (wanted.words && !(own(memory.drafts.get(), key) ?? "").trim()) memory.setDraft(key, wanted.words)
    begun.set(null)
    requestAnimationFrame(() => {
      const area = box.current?.querySelector("textarea")
      area?.focus()
      area?.setSelectionRange(area.value.length, area.value.length)
    })
  }, [wanted, memory, key])

  const move = (next: string): void => {
    const other = all.find(({ id }) => id === next)
    // What is typed belongs to whoever is signed in at that factory, so it goes along and does not stay behind.
    if (other && other.factory !== factory && words) {
      other.factory.memory.setDraft(key, words)
      memory.setDraft(key, "")
    }
    choose(next)
  }

  const fate = useStore(calls.fates, (list) => list.findLast((each) => each.name === "goals.create" || each.name === "chats.send") ?? null)
  const failed = [create.now, begin.now, speak.now].find((now) => now.is === "no")
  const off = can === "role" ? "You can read here. A member or an owner can say what they want." : can === "no" ? "This project cannot take a wish yet. What you write stays here." : away ? `${name} does not answer. What you write stays here, and can be sent when it is back.` : fate?.is === "looking" ? "First we find out whether it arrived." : undefined
  const told = failed?.is === "no" && failed.why.code !== "away" ? wordsOf(failed.why, name) : null

  return (
    <div className="wish-field" ref={box}>
      {talk && talk.project === project && Date.now() - talk.at < A_DAY ? (
        <Answer
          talk={talk}
          place={to}
          onGoal={(given) => {
            void wish(given).then((made) => made && setTalk(null))
          }}
          onClose={() => setTalk(null)}
        />
      ) : null}
      {there ? (
        <p className="wish-line" role="status">
          <StateMark of="done" quiet />
          <span>Your wish arrived. It is a goal now: “{there.title}”.</span>
          <Button onPress={() => openGoal(factory, project, there.id)}>Open the goal</Button>
          <IconButton icon={IconX} label={SAY.close} onPress={() => setThere(null)} />
        </p>
      ) : told ? (
        <p className="wish-line" role="alert">
          <StateMark of="stuck" quiet />
          <span>
            {told.what} {told.now || "Your words are still here."}
          </span>
        </p>
      ) : fate && (fate.is !== "arrived" || text) ? (
        <p className="wish-line" role="status">
          <StateMark of={fate.is === "arrived" ? "done" : fate.is === "looking" ? "in_progress" : "stuck"} quiet />
          <span>
            {fateOf(fate).what} {fateOf(fate).now}
          </span>
          {fate.is === "looking" ? null : <IconButton icon={IconX} label={SAY.close} onPress={() => calls.readFate(fate.key)} />}
        </p>
      ) : near && !off ? (
        <p className="wish-line">
          <StateMark of="in_progress" quiet />
          <span>“{near.title}” is on its way already.</span>
          <Button
            onPress={() => {
              sayThere(factory, project, near.id, text)
              arrived(text)
            }}
          >
            Say it there
          </Button>
        </p>
      ) : null}
      <Writing
        asks={ASKS}
        reader={
          <>
            Quin reads this, for{" "}
            {all.length > 1 ? (
              <MenuButton label={`For which project: ${to.says}`} title="Choose another project" className="text-button" placement="top-start" items={all.map((each) => ({ id: each.id, label: each.says, checked: each.id === to.id, onSelect: () => move(each.id) }))}>
                {to.says}
              </MenuButton>
            ) : (
              to.says
            )}
          </>
        }
        value={words}
        onChange={setWords}
        onSend={give}
        mention={mention}
        off={off}
        sending={busy}
        send="Send to Quin"
      />
    </div>
  )
}
