// The form of one operation: what it needs, what would happen with exactly that, and one button. What was filled in stays when
// somebody looks at something else and comes back.

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { useCan, offWhileAway, useStatus, wordsOf, type Can } from "../calls"
import { isName, type ChangeName } from "../calls/line"
import { useFactory } from "../here"
import { useSeat } from "../shell/seat"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { useBefore, type Shown } from "./before"
import { operation, type Name } from "./book"
import { useDoing } from "./doing"
import { beginWith, fieldsOf, isEmpty, wrongIn, type Wrong } from "./fields"
import { Inputs } from "./Input"
import { draftOf, setDraft } from "./kept"
import { wayOf } from "./places"
import { Result, Would } from "./Result"
import { askedOf, moreOf, pressOf } from "./sentences"
import { useTrial, type Tried } from "./trial"
import type { Values } from "./things"
import { Long } from "./Words"

type Props = {
  name: Name
  /** What is known already: from the screen it was opened on, or from the last time. It goes before what was left half filled in. */
  filled?: Values
  /** What is in front, such as the project: used where nothing else was said. */
  around: Values
  /** What the form holds now, for the command and the call beside it. */
  onChange: (values: Values, version: string | null) => void
  onOpen: (name: Name, filled?: Values) => void
}

/** Only what this operation takes, without what is empty. */
const fitting = (name: Name, values: Values): Values => {
  const known = operation(name).in.properties ?? {}
  return Object.fromEntries(Object.entries(values).filter(([field, value]) => Object.hasOwn(known, field) && !isEmpty(value)))
}
/** An empty list is something to say in some fields, and nobody could leave it by hand. "Waits for: nothing" is one. */
const EMPTY_MEANS: Partial<Record<Name, string>> = { "tasks.depend": "on", "people.assign": "people" }

export function Form({ name, filled, around, onChange, onOpen }: Props) {
  const factory = useFactory()
  const fields = fieldsOf(name)
  const way = wayOf(name)
  const [values, setValues] = useState<Values>(() => {
    const must = new Set(fields.filter((field) => field.must).map((field) => field.name))
    const near = Object.fromEntries(Object.entries(around).filter(([field]) => must.has(field)))
    return { ...beginWith(name), ...fitting(name, near), ...(filled ? fitting(name, filled) : draftOf(factory, name)) }
  })
  const [pressed, setPressed] = useState(false)
  const [asText, setAsText] = useState(false)
  const form = useRef<HTMLFormElement | null>(null)
  const project = typeof values.project === "string" && values.project ? values.project : undefined
  const known = isName(name)
  const can = useCan(known ? name : "me.get", known && operation(name).in.properties?.project ? project : undefined)
  const away = useStatus().is === "away"
  const before = useBefore(name, values)
  const { name: seat } = useSeat()

  const input = useMemo(() => {
    const means = EMPTY_MEANS[name]
    return { ...(means && values[means] === undefined ? { [means]: [] } : {}), ...values, ...before?.gives }
  }, [name, values, before])
  const wrong = useMemo(() => wrongIn(name, input), [name, input])
  const whole = Object.keys(wrong).length === 0
  const version = before?.version ?? null
  const changes = operation(name).effect === "changes"
  const works = way.is === "form" && known
  const tried = useTrial(works && changes && whole && (can === "yes" || can === "away") ? (name as ChangeName) : null, input, version)
  const { now, busy, run, more, moreWhy, again } = useDoing(name)
  const trial = tried.is === "there" ? tried.trial : null
  // What was said beforehand stands beside what came of it, so it is held while the answer comes.
  const held = useRef<{ trial: typeof trial; input: Values }>({ trial: null, input: {} })

  const change = (next: Values) => {
    setValues(next)
    setDraft(factory, name, next)
  }
  const latest = useRef(onChange)
  latest.current = onChange
  useEffect(() => latest.current(input, version), [input, version])
  useEffect(() => {
    if (now.is === "done") setDraft(factory, name, null)
  }, [now.is, factory, name])

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (busy || !works) return
    if (!whole) {
      setPressed(true)
      // After the faults are drawn, the first of them has the keyboard.
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-wrong] button, [data-wrong] input')?.focus())
      return
    }
    if (stop !== undefined) return
    held.current = { trial, input }
    void run(input, version)
  }
  // The service names the field that it does not take.
  const at = now.is === "no" ? now.why.at : trial?.problem?.at
  const shown: Wrong = { ...(pressed ? wrong : {}), ...(whole && at && at in values ? { [at]: (now.is === "no" ? now.why.detail : trial?.problem?.detail) || "The factory does not take this." } : {}) }

  const stop = reasonOff({ can, away, seat, changes, tried, whole, before: !!before && !before.got.data })

  if (now.is !== "idle") {
    return (
      <div className="every-form" data-scrolls>
        <Result name={name} now={now} trial={changes ? (held.current.trial ?? { would: [], possible: true, checked: true, problem: null, asks: false, costs: null, files: [] }) : null} input={held.current.input} more={more} moreWhy={moreWhy} onAgain={again} onOpen={onOpen} />
      </div>
    )
  }

  const said = moreOf(name).plain
  const hidden = way.is === "command" || way.is === "elsewhere"
  const visible = fields.filter((field) => field.kind.is !== "itself")
  return (
    <form ref={form} className="every-form" noValidate onSubmit={submit}>
      <div className="every-body">
        {said ? <p>{said}</p> : null}
        {way.is === "later" ? <p className="every-note">This does not work yet. {way.waits.join(" ")}</p> : null}
        {hidden ? <p className="every-note">{way.why}</p> : null}
        {way.is === "form" && !known ? <p className="every-note">This app does not know it yet. Update the app.</p> : null}
        {works && can === "no" ? <p className="every-note">{seat} does not offer this here.</p> : null}
        {works && can === "role" ? <p className="every-note">Your role does not allow this. {operation(name).role === "owner" ? "An owner" : "A member or an owner"} of {seat} can do it.</p> : null}
        {before?.got.is === "failed" ? <p className="every-note" role="alert">What this is about could not be read. {wordsOf(before.got.why, seat).what}</p> : null}
        {before?.shown ? <About of={before.shown} /> : null}
        {hidden ? null : way.is === "later" || can === "role" || can === "no" ? (
          <Asks name={name} later={way.is === "later"} />
        ) : asText ? (
          <Text name={name} values={values} onChange={change} />
        ) : (
          <div className="every-fields">
            <Inputs name={name} fields={fields} values={values} now={before?.now} onChange={change} wrong={shown} />
            {visible.length === 0 ? <p className="field-says">It needs nothing more.</p> : null}
          </div>
        )}
        {works && visible.length && can !== "role" && can !== "no" ? (
          <button type="button" className="text-button every-as" onClick={() => setAsText(!asText)}>
            {asText ? "Back to the fields" : "Write it as text"}
          </button>
        ) : null}
      </div>
      {works && (can === "yes" || can === "away") ? (
        <div className="every-press">
          {changes ? <Before tried={tried} factory={seat} /> : null}
          <Buttons aside={askedOf(name) && changes && trial?.asks ? <small>You are asked for your yes first.</small> : null}>
            <Button kind="main" submit busy={busy} off={stop}>
              {trial?.asks ? `${pressOf(name)}…` : pressOf(name)}
            </Button>
          </Buttons>
        </div>
      ) : null}
    </form>
  )
}

/** Why the button cannot be pressed at this moment. Something that is missing is no reason: pressing shows what. */
function reasonOff({ can, away, seat, changes, tried, whole, before }: { can: Can; away: boolean; seat: string; changes: boolean; tried: Tried; whole: boolean; before: boolean }): string | undefined {
  if (away || can === "away") return offWhileAway(seat)
  if (!whole || !changes) return undefined
  if (before) return "What this is about is still being read."
  if (tried.is === "looking" || tried.is === "nothing") return "The factory is looking what would happen."
  if (tried.is === "there" && !tried.trial.possible) return "This is not possible the way it stands here."
  return undefined
}

/** What would happen, before anything does. */
function Before({ tried, factory }: { tried: Tried; factory: string }) {
  if (tried.is === "nothing") return null
  if (tried.is === "looking")
    return (
      <section className="every-would-box" aria-live="polite" aria-busy="true">
        <h3>What would happen</h3>
        <p className="field-says">Looking. Nothing is done yet.</p>
      </section>
    )
  if (tried.is === "failed")
    return (
      <section className="every-would-box" role="alert">
        <h3>What would happen</h3>
        <p>Nobody can say beforehand. {wordsOf(tried.why, factory).what}</p>
      </section>
    )
  const { trial } = tried
  if (!trial.possible) {
    const why = trial.problem ? wordsOf(trial.problem, factory) : null
    return (
      <section className="every-would-box" data-stops role="alert">
        <h3>This is not possible now</h3>
        <p>{why ? `${why.what} ${why.now}`.trim() : "The factory gives no reason."}</p>
      </section>
    )
  }
  return (
    <section className="every-would-box" aria-live="polite">
      <h3>What would happen</h3>
      {trial.would.length ? <Would of={trial.would} /> : <p>The factory does it, and says nothing more about it beforehand.</p>}
      {trial.costs ? <p>{trial.costs}</p> : null}
      {trial.checked ? null : <p className="field-says">The factory could not look closer beforehand. Whether it is possible shows when you do it.</p>}
      {trial.files.length ? (
        <Fold name={trial.files.length === 1 ? "1 file changes" : `${trial.files.length} files change`}>
          {trial.files.map((file) => (
            <div key={file.path} className="every-file-change">
              <p className="mono">{file.path}</p>
              {file.diff ? <pre className="mono">{file.diff}</pre> : null}
            </div>
          ))}
        </Fold>
      ) : null}
    </section>
  )
}

/** What a yes is about: exactly this, and nothing that changed since. */
function About({ of }: { of: Shown }) {
  return (
    <section className="every-shown" aria-label="What this is about">
      {of.title ? <h3>{of.title}</h3> : null}
      {of.says ? <p>{of.says}</p> : null}
      {of.lines.length ? (
        <ul className="every-would">
          {of.lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

/** What something asks for that does not work yet, or not for this person. Nothing can be filled in, because nothing could take it. */
function Asks({ name, later }: { name: Name; later: boolean }) {
  const fields = fieldsOf(name).filter(({ kind }) => kind.is !== "itself")
  if (!fields.length) return <p className="field-says">{later ? "It will need nothing from you." : "It needs nothing more."}</p>
  return (
    <section>
      <h3>{later ? "What it will ask for" : "What it asks for"}</h3>
      <ul className="every-would">
        {fields.map((field) => (
          <li key={field.name}>
            {field.label}
            {field.must ? null : <small> if you like</small>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The whole input as it is sent, for somebody who has it from somewhere else. */
function Text({ name, values, onChange }: { name: Name; values: Values; onChange: (values: Values) => void }) {
  const [text, setText] = useState(() => JSON.stringify(values, null, 2))
  const [bad, setBad] = useState<string | null>(null)
  return (
    <div className="every-field">
      <Long
        label="All fields as text"
        mono
        rows={8}
        value={text}
        wrong={bad !== null}
        onChange={(next = "") => {
          setText(next)
          try {
            const read: unknown = JSON.parse(next || "{}")
            if (typeof read !== "object" || read === null || Array.isArray(read)) return setBad("It has to begin with { and end with }.")
            const wrong = Object.entries(wrongIn(name, read as Values)).find(([, says]) => says)
            setBad(wrong ? `${wrong[0]}: ${wrong[1]}` : null)
            onChange(read as Values)
          } catch {
            setBad("This is not whole yet.")
          }
        }}
      />
      <p className={bad ? "field-wrong" : "field-says"} role={bad ? "alert" : undefined}>
        {bad ?? "The names are those of the command and of the call beside it."}
      </p>
    </div>
  )
}
