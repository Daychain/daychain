// "Is this what you mean?": the points of a goal before any work, by who does them, with what was assumed and what will not
// be there. Every line is a field. You change, add and take away, then agree.
//
// A factory that takes a changed list gets it with the yes. One that does not takes a yes only to the list that it wrote
// itself: there a list with changes goes back with a note, and the button says so. Nobody agrees to something that he did
// not read.

import { useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import type { Id } from "@protocol"
import { Head } from "../ask/Head"
import { useName } from "../ask/name"
import { NeedsYes } from "../ask/NeedsYes"
import { hasSecret } from "../ask/OwnWords"
import { changesIn, draftNow, isChanged, isDraft, NOTE_MOST, noteOf, type Draft, type Point } from "../ask/points"
import type { Ways } from "../ask/ways"
import { ASK, whileAway } from "../ask/words"
import { useStatus, type Ask, type Said } from "../calls"
import { useFactory } from "../here"
import { usePick } from "../remember"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { StateMark } from "../ui/StateMark"
import { SAY } from "../words"
import { useBefore } from "./before"
import { LINE_MOST, listOf, useDirect } from "./direct"
import { Line } from "./Line"
import { News, saidSince } from "./News"
import { agreementOf, type Written } from "./read"
import "../styles/ask.css"
import "../styles/agree.css"

export type Place = {
  project: Id
  goal: { id: Id; title: string }
  /** The factory or the project, where questions of several stand together. */
  place?: string
  /** It stands in the goal itself, so the goal is not named again. */
  inGoal?: boolean
  ways?: Ways
}

type Props = Place & {
  list: Written
  /** The text of the question about it: what was assumed, what will not be there, and who does what. Null: nobody asked in words. */
  asked: string | null
  busy: boolean
  /** Why nobody can agree now, or not this person. */
  hold?: string
  may: boolean
  news: Said | null
  /** The yes that has to be proven first. */
  asks?: Ask | null
  /** What else can be done with it, beside the buttons. */
  aside?: ReactNode
  /** The card, for who keeps its place when it is answered. */
  card?: RefObject<HTMLElement | null>
  onYes: () => Promise<boolean>
  onBack: (note: string) => Promise<boolean>
}

/** The list with the person's words, from when the factory has it until its news about it is here. `from` is the list that was read. */
type Mine = { from: string; digest: string; points: Point[]; agreed: boolean }

/** A goal made of a question that a person asked keeps its own mark, which read as ?”? behind it. */
const titleOf = (title: string): string => `Is this what you mean by “${title.replace(/[.?!…]+$/, "")}”?`
/** What was assumed and what will not be there are fields as well. Their keys begin so, and no point is called like that. */
const ASSUMED = "assumed: "
const ABSENT = "absent: "
const isPoint = ({ key }: Point): boolean => !key.startsWith(ASSUMED) && !key.startsWith(ABSENT)

export function Agree({ project, goal, list, asked, place, inGoal, ways, busy: sending, hold, may, news: heard, asks, aside, card: given, onYes, onBack }: Props) {
  const factory = useFactory()
  const name = useName()
  const away = useStatus().is === "away"
  const [kept, setDraft] = usePick<Draft | null>(`agreeing/${project}/${goal.id}`, null, isDraft)
  const [taken, setTaken] = useState<{ point: Point; at: number } | null>(null)
  const [sent, setSent] = useState<Mine | null>(null)
  const own = useRef<HTMLElement | null>(null)
  const card = given ?? own

  const { assertions, digest } = list
  const agreement = useMemo(() => agreementOf(list, asked), [list, asked])
  const lines = useMemo(
    () => [...agreement.parts.flatMap((part) => part.lines), ...agreement.assumed.map((title, i) => ({ id: `${ASSUMED}${i}`, title })), ...agreement.absent.map((title, i) => ({ id: `${ABSENT}${i}`, title }))],
    [agreement],
  )
  const direct = useDirect(project, goal.id, list)
  const { since, missing, keep } = useBefore(project, goal.id, list, [...agreement.assumed, ...agreement.absent])
  const busy = sending || direct.busy
  // What the factory has by now is shown, and not once more the list from before with a button to agree with it.
  const mine = sent && (sent.from === digest || (sent.agreed && sent.digest === digest)) ? sent : null
  const still = !may || busy || !!hold || mine !== null

  // While it is not known which list is the one to agree with, nothing of an older one is put into it.
  const draft = draftNow(lines, digest, hold ? null : kept)
  const { points: all, more, carried } = mine ? { points: mine.points, more: "", carried: false } : draft
  const put = (next: Partial<Draft>): void => setDraft({ of: digest, points: all, more, ...next })
  // What stands in the field below and was not added yet is meant as well. Nothing that was typed is left behind.
  const meant: Point[] = more.trim() ? [...all, { key: "more", was: null, text: more }] : all
  const changes = changesIn(lines, meant)
  const changed = isChanged(changes)
  const note = noteOf(changes)
  // What was assumed is no point, so a word about it always needs somebody who writes the list again.
  const straight = direct.drawn && lines.every(({ id, title }) => isPoint({ key: id, was: title, text: title }) || meant.find(({ key }) => key === id)?.text === title)

  const change = (point: Point, text: string): void => put({ points: all.map((each) => (each === point ? { ...each, text } : each)) })
  const takeAway = (point: Point): void => {
    const at = all.indexOf(point)
    setTaken({ point, at })
    put({ points: all.filter((each) => each !== point) })
    say("The point was taken away", false)
    const before = all.slice(0, at).filter(isPoint).length
    // The button that was pressed is gone, so the focus goes to the point that took its place.
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const left = card.current?.querySelectorAll<HTMLElement>(".agree-list textarea")
      ;(left?.[Math.min(before, left.length - 1)] ?? card.current?.querySelector<HTMLElement>(".agree-add input"))?.focus()
    })
  }
  const add = (words: string, left = more): void => {
    if (words.trim()) put({ points: [...all, { key: `own-${Date.now()}-${all.length}`, was: null, text: words.trim() }], more: left })
  }
  const sayYes = async (made: Mine): Promise<void> => {
    if (!(await direct.agree(made.digest))) return
    setSent({ ...made, agreed: true })
    keep(null)
  }
  const press = async (): Promise<void> => {
    if (mine) return sayYes(mine)
    if (!changed) {
      if (await onYes()) (setDraft(null), keep(null))
      return
    }
    if (straight) {
      const made = await direct.propose(listOf(assertions, meant.filter(isPoint)))
      if (made === null) return
      const next = { from: digest, digest: made, points: meant, agreed: false }
      setSent(next)
      setDraft(null)
      setTaken(null)
      return sayYes(next)
    }
    if (await onBack(note)) {
      setDraft(null)
      keep([...changes.changed.map(({ to }) => to), ...changes.added])
    }
  }

  const points = meant.filter(isPoint)
  const off = hold
    ? hold
    : away
      ? whileAway(name).replace("What you chose", "What you changed")
      : !points.some(({ text }) => text.trim())
        ? "Every point was taken away. Leave at least one."
        : changed && hasSecret(note)
          ? SAY.looksLikeKey
          : changed && !straight && note.length > NOTE_MOST
            ? "This is too much for one go. Send some of it now, and the rest with the next list."
            : changed && straight && points.some(({ text }) => text.trim().length > LINE_MOST)
              ? "One point is too long for one line. Make two of it."
              : undefined
  const at = { factory, project, goal: goal.id }
  // Only that it changed says less than what is different in it, which News knows.
  const knows = mine === null && (missing !== null || (since !== null && saidSince(since) !== ""))
  const news = direct.news ?? (heard?.now || !knows || hold ? heard : null)
  const proof = asks ?? direct.asks

  const numbers = new Map(all.filter(isPoint).map((point, i) => [point.key, i + 1]))
  const row = (point: Point, called: string, number?: number): ReactNode => (
    <Line
      key={point.key}
      name={called}
      at={number}
      text={point.text}
      off={still}
      news={point.was === null ? "Added by you" : point.text !== point.was ? "Changed by you" : since?.fresh.has(point.key) ? "New" : since?.was.has(point.key) ? "Reads differently now" : undefined}
      was={point.was !== null && point.text !== point.was ? point.was : since?.was.get(point.key)}
      onChange={(text) => change(point, text)}
      onAway={number === undefined ? undefined : () => takeAway(point)}
      onTalk={may && ways?.talk ? () => ways.talk!(at, `About ${number === undefined ? "" : `point ${number}, `}“${point.text}”: `) : undefined}
    />
  )
  const rowsOf = (keys: ReadonlySet<string>): ReactNode => all.filter(({ key }) => keys.has(key)).map((point) => row(point, `Point ${numbers.get(point.key)}`, numbers.get(point.key)))
  const added = all.filter((point) => isPoint(point) && point.was === null)
  const grouped = agreement.parts.some(({ who }) => who !== null)
  const open = (title: string, prefix: string, called: string): ReactNode => {
    const those = all.filter(({ key }) => key.startsWith(prefix))
    return those.length ? (
      <section className="agree-part">
        <h4>{title}</h4>
        <ul>{those.map((point, i) => row(point, `${called} ${i + 1}`))}</ul>
      </section>
    ) : null
  }

  return (
    <article ref={card} className="ask" tabIndex={-1} aria-label={titleOf(goal.title)} aria-busy={busy || undefined}>
      {inGoal ? null : <Head mark="waiting" place={place} goal={goal} onGoal={ways?.goal ? () => ways.goal!(at) : undefined} />}
      <h3>{titleOf(goal.title)}</h3>
      <p className="ask-why">It decides what gets built.{may && !mine ? " Change what is not right." : ""}</p>
      {news ? (
        <p className="ask-news" role="alert">
          <b>{news.what}</b> {news.now}
        </p>
      ) : carried ? (
        <p className="ask-news" role="status">
          <b>This list was written again.</b> What you added to the one before stands in it. Read the rest once more.
        </p>
      ) : hold || mine ? null : (
        <News since={since} missing={missing} may={!still} onPutIn={(words) => add(words)} />
      )}
      <div className="agree-list">
        {agreement.parts.map(({ who, lines: those }) => {
          const keys = new Set(those.map(({ id }) => id))
          // A group whose every point was taken away has no name any more.
          if (!all.some(({ key }) => keys.has(key))) return null
          return (
            <section key={who ?? ""} className="agree-part" aria-label={who ?? undefined}>
              {who ? <h4>{who}</h4> : null}
              <ol>
                {rowsOf(keys)}
                {grouped ? null : rowsOf(new Set(added.map(({ key }) => key)))}
              </ol>
            </section>
          )
        })}
        {added.length && (grouped || !agreement.parts.length) ? (
          <section className="agree-part" aria-label="What you added">
            <h4>What you added</h4>
            <ol>{rowsOf(new Set(added.map(({ key }) => key)))}</ol>
          </section>
        ) : null}
      </div>
      {taken && changed && !still ? (
        <p className="agree-gone">
          <span>“{taken.point.text}” was taken away.</span>
          <Button
            onPress={() => {
              put({ points: [...all.slice(0, taken.at), taken.point, ...all.slice(taken.at)] })
              setTaken(null)
            }}
          >
            Put it back
          </Button>
        </p>
      ) : null}
      {may && !mine ? (
        <div className="agree-add">
          <Field label="Add a point in your own words" example="Add a point in your own words" bare value={more} off={still && !hold ? true : undefined} onChange={(text) => put({ more: text })} onEnter={() => add(more, "")} />
          <Button onPress={() => add(more, "")}>Add</Button>
        </div>
      ) : null}
      {agreement.more ? <p className="ask-goes">And {agreement.more} more, which stand in the goal.</p> : null}
      {open(ASK.openPoints, ASSUMED, "Read like this,")}
      {open("This will not be there", ABSENT, "Not there,")}
      {agreement.left.length ? (
        <section className="agree-part">
          <h4>This is not promised</h4>
          <ul className="agree-left">
            {agreement.left.map(({ title, why }) => (
              <li key={title}>
                <b>{title}</b>
                {why ? <span>{why}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {mine?.agreed ? (
        <p className="agree-yes" role="status">
          <StateMark of="done" quiet />
          <span>
            <b>You agreed with this list.</b> The work starts now.
          </span>
        </p>
      ) : may ? (
        <Buttons
          aside={
            <>
              {ways?.talk ? (
                <Button kind="bare" onPress={() => ways.talk!(at, `About “${goal.title}”: `)}>
                  {ASK.foreman}
                </Button>
              ) : null}
              {aside}
            </>
          }
        >
          <Button kind="answer" off={off} busy={busy} onPress={() => void press()}>
            {!changed || mine ? ASK.agree : straight ? "Agree with my changes and start" : "Send it back with my changes"}
          </Button>
          {changed && !busy && !mine ? (
            <Button kind="bare" onPress={() => (setDraft(null), setTaken(null))}>
              Undo my changes
            </Button>
          ) : null}
        </Buttons>
      ) : null}
      {proof ? <NeedsYes ask={proof} /> : mine ? mine.agreed ? null : <p className="ask-goes">Your words stand in the list. Only your yes did not arrive yet.</p> : <p className="ask-goes">{off ?? (!changed ? ASK.before : straight ? "Your words go into the list as you wrote them. Nothing was made before this." : `The foreman writes the list again with your changes, and you read it once more. ${ASK.before}`)}</p>}
      {assertions.some(({ behaviour }) => behaviour) ? (
        <Fold name="How each point is tried">
          <ul className="agree-how">
            {agreement.parts.flatMap((part) => part.lines).map(({ id, title, behaviour, given: prepared }) => (
              <li key={id}>
                <b>{title}</b>
                {prepared ? <span className="agree-prepared">Prepared first: {prepared}</span> : null}
                <span>{behaviour}</span>
              </li>
            ))}
          </ul>
        </Fold>
      ) : null}
    </article>
  )
}
