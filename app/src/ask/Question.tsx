import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { Role } from "@protocol"
import { useRead, useStatus, type Said } from "../calls"
import { RANK } from "../factory"
import { useFactory } from "../here"
import { usePick, useTabDraft } from "../remember"
import { Button, Buttons } from "../ui/Button"
import { Choices, type Choice } from "../ui/Choices"
import { Facts, Fold } from "../ui/Facts"
import { Tag } from "../ui/Tag"
import { When } from "../ui/When"
import { SAY } from "../words"
import { useName } from "./name"
import { useAbout } from "./about"
import { Agree } from "../agree/Agree"
import { isListOf, listIn } from "../agree/read"
import { Answered } from "./Answered"
import { advisedIn, formOf, takesNote, takesOwnWords, whyYours, type Question as Asked } from "./classes"
import { isOnItsWay, keyOf, settledElsewhere, useGiven, type Reply } from "./given"
import { Head } from "./Head"
import { TAKES_KEYS, useQuestionKeys } from "./keys"
import { hasSecret, OwnWords } from "./OwnWords"
import { Later, saysAside } from "./Later"
import { NeedsYes } from "./NeedsYes"
import { Sends } from "./Sends"
import { useNow } from "./now"
import type { Ways } from "./ways"
import { answerWith, ASK, meanwhile, waitsFor, whileAway } from "./words"
import "../styles/ask.css"

type Props = {
  /** The question, as a list or a goal gave it. It is kept fresh from here on. */
  of: Asked
  /** The factory or the project, where questions of several stand together. */
  place?: string
  /** It stands in the goal that it is about, so the goal is not named again. */
  inGoal?: boolean
  ways?: Ways
  /** 1 to 4 and Enter answer it. Leave it out for a question that stands beside another one in full. */
  keys?: boolean
  /** Goes to its answers when it comes, for who just pressed "Next question". */
  focus?: boolean
  next?: { left: number; go: () => void }
}

/** No option has this name: what an agent gives has no space in front. */
const OWN = " own"

type Pick = { seen: string; option: string }
const NO_PICK: Pick = { seen: "", option: "" }
const isPick = (value: unknown): value is Pick => typeof (value as Pick | null)?.seen === "string" && typeof (value as Pick).option === "string"

/**
 * A question that waits for a person, in full, and then what became of the answer. The same everywhere in the app. Its
 * words come from agents and are only ever text.
 */
export function Question({ of, place, inGoal = false, ways, keys = true, focus = false, next }: Props) {
  const factory = useFactory()
  const name = useName()
  const away = useStatus().is === "away"
  const me = useRead("me.get", {})
  const now = useNow(of)
  const about = useAbout(of)
  const { given, send } = useGiven(factory, of)

  // What is on screen changes only here, so it can be said that it did.
  const [shown, setShown] = useState(of)
  const [news, setNews] = useState<Said | null>(null)
  const past = useRef(new Set<string>())
  const show = (question: Asked, tried: boolean): void => {
    past.current.add(shown.seen)
    past.current.delete(question.seen)
    setShown(question)
    setNews({ what: ASK.changed, now: tried ? ASK.changedSays : "" })
  }
  const fresh = now.question ?? of
  if (!given && !fresh.answered && fresh.seen !== shown.seen && !past.current.has(fresh.seen)) show(fresh, false)

  const { gone } = now
  useEffect(() => {
    if (gone && !given) void settledElsewhere(factory, shown)
  }, [gone, given, factory, shown])

  const id = keyOf(of)
  const [pick, setPick] = usePick<Pick>(`question:${id}`, NO_PICK, isPick)
  const [words, setWords] = useTabDraft(`answer:${id}`)
  const saved = given?.is === "saved" && given.by === null
  useEffect(() => {
    if (saved) setWords("")
  }, [saved, setWords])

  const card = useRef<HTMLElement | null>(null)
  const height = useRef(0)
  useLayoutEffect(() => {
    if (card.current) height.current = card.current.offsetHeight
  })
  useEffect(() => {
    // To an answer, or else to the card, but never to a button: an Enter too many would press it before anybody read a word.
    if (focus) (card.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? card.current?.querySelector<HTMLElement>('[role="radio"]') ?? card.current)?.focus()
  }, [focus])

  const form = formOf(shown)
  // The card says the same as the body and says it whole, so only one of them is shown.
  const body = shown.card ? "" : shown.body
  const advised = useMemo(() => advisedIn(shown), [shown])
  const free = takesOwnWords(shown)
  const { options } = shown
  const chosen = pick.seen === shown.seen ? pick.option : options.length ? advised : OWN
  const option = options.find((each) => each.id === chosen)
  const isOwn = chosen === OWN && free
  const busy = isOnItsWay(given)
  const may = !me.data || RANK[me.data.person.role as Role] >= RANK[shown.needs]

  const text = words.trim()
  const off = away ? whileAway(name) : hasSecret(words) && (isOwn || (option && takesNote(shown, option))) ? SAY.looksLikeKey : isOwn && !text ? ASK.writeFirst : !isOwn && !option ? ASK.chooseFirst : undefined
  /** True when it was taken. */
  const answer = async (reply: Reply): Promise<boolean> => {
    if (busy || !may) return false
    setNews(null)
    const back = await send(reply)
    if (back?.is === "changed") show(back.now, true)
    else if (back) setNews(back.why)
    return back === null
  }
  const press = (): void => {
    if (off !== undefined || form === "agree" || form === "unknown") return
    void answer({ option: option?.id ?? null, text: isOwn || (option && takesNote(shown, option)) ? text : "" })
  }
  const choose = (next: string): void => {
    if (!busy) setPick({ seen: shown.seen, option: next })
  }
  const choosing = (form === "choose" || form === "work") && may
  useQuestionKeys(card, keys && choosing && !given, { count: options.length, choose: (at) => choose(options[at]!.id), send: press })

  // As long as it is on its way it looks like the question: what it says is not true yet.
  if (given && !busy) return <Answered given={given} about={about} now={now.question} place={place} inGoal={inGoal} ways={ways} height={height.current} next={next} />

  if (form === "agree") {
    // The question names the points, and the goal says each of them in full. Both are about the same list, or nobody can agree.
    const full = about.agreed
    const fits = !!full && isListOf(full, shown.body)
    const named = listIn(shown.body, shown.seen)
    return (
      <Agree
        card={card}
        project={shown.project}
        goal={about.goal ?? { id: shown.about!.id, title: shown.title.replace("Is this what you want: ", "").replace(/\?$/, "") }}
        list={fits ? full : named}
        asked={shown.body}
        place={place}
        inGoal={inGoal}
        ways={ways}
        busy={busy}
        hold={!may ? waitsFor(shown.waitsOn) : !about.known ? "One moment." : full && !fits ? "The list was written again just now. One moment." : undefined}
        may={may}
        news={news}
        asks={given?.ask}
        aside={may && saysAside(shown) ? <Later of={shown} /> : null}
        onYes={() => answer({ option: "yes", text: "" })}
        onBack={(text) => answer({ option: "no", text })}
      />
    )
  }

  const { goal } = about
  const at = goal && { factory, project: shown.project, goal: goal.id }
  const why = whyYours(shown, may)
  const own = (label: string, autoFocus: boolean): ReactNode => <OwnWords label={label} value={words} onChange={setWords} onEnter={press} autoFocus={autoFocus} />
  const list: Choice<string>[] = options.map((each) => ({
    id: each.id,
    title: each.label,
    says: each.leadsTo || undefined,
    tag: each.id === advised ? <Tag>{SAY.advised}</Tag> : undefined,
    inside: may && takesNote(shown, each) ? own(ASK.whatDifferent, false) : undefined,
  }))
  if (free && options.length && may) list.push({ id: OWN, title: SAY.somethingElse, inside: own(ASK.own, !words) })
  const talk = at && ways?.talk && may ? () => ways.talk!(at, `About “${shown.title}”: `) : null
  const made = shown.kind === "approval" && shown.about?.kind === "task" && ways?.change ? { factory, project: shown.project, task: shown.about.id } : null
  const aside =
    talk || made || (may && saysAside(shown)) ? (
      <>
        {made ? (
          <Button kind="bare" onPress={() => ways!.change!(made)}>
            {ASK.change}
          </Button>
        ) : null}
        {talk ? (
          <Button kind="bare" onPress={talk}>
            {ASK.foreman}
          </Button>
        ) : null}
        <Later of={shown} />
      </>
    ) : null
  const goes = form === "unknown" ? "" : !may ? waitsFor(shown.waitsOn) : away ? whileAway(name) : meanwhile(shown, about.tasks, about.going)

  return (
    <article ref={card} className="ask" tabIndex={-1} aria-label={shown.title} aria-busy={busy || undefined} {...(choosing && keys ? { [TAKES_KEYS]: "" } : {})}>
      {inGoal && shown.about ? null : <Head mark="waiting" says={shown.about ? undefined : "About the whole project"} place={place} goal={inGoal ? null : goal} onGoal={at && ways?.goal ? () => ways.goal!(at) : undefined} />}
      <h3>{shown.title}</h3>
      {/* The line above can be short of the whole question. Nobody decides on a text that was cut. */}
      {shown.question && shown.question !== shown.title && !shown.card ? <p className="ask-text">{shown.question}</p> : null}
      {why ? <p className="ask-why">{why}</p> : null}
      {news ? (
        <p className="ask-news" role="alert">
          <b>{news.what}</b> {news.now}
        </p>
      ) : null}
      {form === "unknown" ? (
        <>
          {shown.card ? <Sends of={shown.card} /> : null}
          {body ? <p className="ask-text">{body}</p> : null}
          <p className="ask-goes">
            <b>{ASK.update}</b> {ASK.updateSays}
          </p>
        </>
      ) : (
        <>
          {shown.card ? <Sends of={shown.card} /> : null}
          {!advised && body ? <p className="ask-text">{body}</p> : null}
          {list.length ? <Choices label={shown.title} of={list} value={may ? chosen : ""} onChoose={choose} keys={options.length} off={!may || busy} /> : may ? own(ASK.own, false) : null}
          {may ? (
            <Buttons aside={aside}>
              <Button kind="answer" onPress={press} off={off} busy={busy}>
                {isOwn ? ASK.ownAnswer : answerWith(option?.label ?? null)}
              </Button>
            </Buttons>
          ) : null}
        </>
      )}
      {given?.ask ? <NeedsYes ask={given.ask} /> : goes ? <p className="ask-goes">{goes}</p> : null}
      <Fold key={shown.seen}>
        {advised && body ? <p className="ask-text">{body}</p> : null}
        <Facts of={[["Asked", <When at={shown.opened} withTime />], ["Who can answer", shown.waitsOn], ["Number", shown.id], ...(shown.about ? [["About", `${shown.about.kind} ${shown.about.id}`] as const] : [])]} />
      </Fold>
    </article>
  )
}
