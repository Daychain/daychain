// One field of a form, by what it is for. A field with fields of its own draws those the same way, inside of it.

import { IconChevronDown, IconPlus } from "@tabler/icons-react"
import { useId, useMemo, useState, type ReactNode } from "react"
import type { Name } from "../../../api/operations"
import { useRead } from "../calls"
import { Button } from "../ui/Button"
import { Choices, Segments, Switch } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { Field as Line } from "../ui/Field"
import { exactTime, money } from "../format"
import { Icon } from "../ui/Icon"
import { Count, inUnits, Money } from "./Amount"
import { isKnown, operation } from "./book"
import { Chips } from "./Chips"
import { Choose } from "./Choose"
import { fieldsOf, isEmpty, put, type Field, type Wrong } from "./fields"
import { FileField } from "./FileField"
import { Model } from "./Model"
import { Clock, Days, Moment, Schedule } from "./Moment"
import { at, type Values } from "./things"
import { Lines, Long, Pairs } from "./Words"

export type InputProps = {
  name: Name
  field: Field
  value: unknown
  onChange: (value: unknown) => void
  /** What the form around it holds: a goal is chosen among those of the project. */
  values: Values
  /** It changes something that is there: to say nothing leaves it as it is. */
  today?: boolean
  /** Where it stands in the input: "spec.title". */
  path: string
  /** What is not right, by path. Empty until somebody pressed the button. */
  wrong: Wrong
}

/** The fields of a form or of a part of one, the rare ones folded away. */
export function Inputs({ name, fields, values, outer = {}, now = {}, onChange, path = "", wrong }: { name: Name; fields: readonly Field[]; values: Values; /** What is around this part. */ outer?: Values; /** How it is today, for a form that changes it. */ now?: Values; onChange: (values: Values) => void; path?: string; wrong: Wrong }) {
  const shown = fields.filter(({ kind }) => kind.is !== "itself")
  const all = useMemo(() => ({ ...outer, ...values }), [outer, values])
  const draw = (field: Field) => {
    const own = path ? `${path}.${field.name}` : field.name
    const change = (value: unknown) => onChange(put(values, field.name, value))
    const input = <Input key={field.name} name={name} field={field} value={values[field.name]} onChange={change} values={all} path={own} wrong={wrong} today={Object.hasOwn(now, field.name)} />
    if (!Object.hasOwn(now, field.name)) return input
    // The frame stays when the first letter is typed: another one would be a new field, and the place of the cursor is gone.
    return (
      <div key={field.name} className="every-with">
        {input}
        {values[field.name] === undefined ? <AsNow field={field} value={now[field.name]} onTake={() => change(now[field.name])} /> : null}
      </div>
    )
  }
  const must = shown.filter((field) => field.must)
  const rarely = (field: Field) => field.rare && !Object.hasOwn(now, field.name)
  const usual = shown.filter((field) => !field.must && !rarely(field))
  const rare = shown.filter(rarely)
  // A folded field that holds something, or is wrong, is not hidden from the one who has to look at it. The fold is only made
  // anew when it has to open by itself: a person who types in it keeps the place.
  const calls = rare.some((field) => wrong[path ? `${path}.${field.name}` : field.name]) ? "wrong" : rare.some((field) => !isEmpty(values[field.name])) ? "filled" : ""
  const [fold, setFold] = useState({ calls, shown: calls !== "", time: 0 })
  if (calls !== fold.calls) setFold({ calls, shown: fold.shown || calls !== "", time: calls && !fold.shown ? fold.time + 1 : fold.time })
  return (
    <>
      {must.map(draw)}
      {must.length && usual.length ? <p className="every-free">If you like</p> : null}
      {usual.map(draw)}
      {rare.length ? (
        <Fold key={fold.time} open={fold.shown} onTurn={(shown) => setFold((before) => ({ ...before, shown }))} name={rare.length === 1 ? "1 more field" : `${rare.length} more fields`}>
          <div className="every-fields">{rare.map(draw)}</div>
        </Fold>
      ) : null}
    </>
  )
}

/** How a field is today, in words. Null: it is too much for a line. */
function inWords({ kind, none }: Field, value: unknown): string | null {
  if (value === null) return none ?? "Nothing"
  if (value === "" || (Array.isArray(value) && !value.length)) return "Nothing"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (kind.is === "money" && typeof value === "number") return money(value)
  if (kind.is === "number" && typeof value === "number") return inUnits(value, kind.units)
  if (kind.is === "moment" && typeof value === "number") return exactTime(value)
  if (kind.is === "one" || kind.is === "some") return [value].flat().map((each) => kind.of.find(({ id }) => id === String(each))?.name ?? String(each)).join(", ")
  const text = typeof value === "string" || typeof value === "number" ? String(value) : Array.isArray(value) && value.every((each) => typeof each === "string") ? value.join(", ") : null
  return text !== null && text.length <= 160 ? text : null
}
/** What is written can be begun with as it is. What is chosen is chosen anew. */
const WRITTEN = new Set(["line", "text", "lines", "pairs", "group", "groups", "thing", "some", "setting"])

function AsNow({ field, value, onTake }: { field: Field; value: unknown; onTake: () => void }) {
  const text = inWords(field, value)
  return (
    <p className="every-today">
      <span>{text === null ? "This is what it changes." : <>Now: {text}</>}</span>
      {WRITTEN.has(field.kind.is) && value !== null && text !== "Nothing" ? (
        <button type="button" className="text-button" onClick={onTake}>
          Begin with it
        </button>
      ) : null}
    </p>
  )
}

const long = (of: readonly { name: string }[]): boolean => of.length > 4 || of.reduce((sum, each) => sum + each.name.length, 0) > 44
/** Yes and no where neither is what happens when nobody says anything. */
const THREE = new Set(["on", "shared"])

/** What stands for "nobody said anything": everything when something is looked up, and in a change what is there today. */
const openWord = (name: Name, changes: boolean): string => (operation(name).effect === "reads" ? "Any" : changes ? "Leave it as it is" : "Leave it open")

export function Input(props: InputProps) {
  const { name, field, value, onChange, values, path, wrong, today = false } = props
  const { kind, label, help, none } = field
  const id = useId()
  const fault = wrong[path]
  const says = fault ? `${id}-wrong` : help ? `${id}-says` : undefined
  const bad = fault !== undefined
  const common = { label, wrong: bad, says }

  // Its label, the sentence and the fault are its own already.
  if (kind.is === "line" && none === null) return <Line label={label} value={typeof value === "string" ? value : ""} onChange={(text) => onChange(text || undefined)} example={kind.example} says={help || undefined} wrong={fault || undefined} />

  let inside: ReactNode = null
  switch (kind.is) {
    case "itself":
      return null
    case "secret":
      return <p className="every-note">{label}: this is never typed here. A key or a password goes into the window of the vault, which no page can read.</p>
    case "line":
      inside = <input className="field" type="text" autoComplete="off" spellCheck={false} aria-label={label} aria-invalid={bad || undefined} aria-describedby={says} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value || undefined)} />
      break
    case "text":
      inside = <Long {...common} value={typeof value === "string" ? value : undefined} onChange={onChange} />
      break
    case "lines":
      inside = <Lines {...common} value={Array.isArray(value) ? value.map(String) : undefined} onChange={onChange} />
      break
    case "pairs":
      inside = <Pairs label={label} of={kind.of} value={value as Values | undefined} onChange={onChange} />
      break
    case "thing": {
      const read = (id: string): unknown => (kind.number && /^\d+$/.test(id) ? Number(id) : id)
      const given = value === undefined || value === null ? undefined : Array.isArray(value) ? value.map(String) : String(value)
      const alone = field.must && !kind.many && (field.name === "project" || field.name === "place")
      inside = <Choose {...common} field={field.name} from={kind.from} many={kind.many} value={given} values={values} alone={alone} onChange={(next) => onChange(next === undefined ? undefined : Array.isArray(next) ? (next.length ? next.map(read) : undefined) : read(next))} />
      break
    }
    case "one": {
      const chosen = value === undefined || value === null ? null : String(value)
      const choose = (next: string) => onChange(next === "" ? undefined : kind.number ? Number(next) : next)
      const free = field.must || none !== null ? [] : [{ id: "", name: openWord(name, today) }]
      if (kind.of.some((each) => each.says)) inside = <Choices label={label} of={[...kind.of.map(({ id, name: title, says }) => ({ id, title, says })), ...free.map(({ id, name: title }) => ({ id, title }))]} value={chosen ?? (field.must ? null : "")} onChoose={choose} />
      else if (long(kind.of))
        inside = (
          <span className="every-select">
            <select className="field" aria-label={label} aria-invalid={bad || undefined} aria-describedby={says} data-empty={chosen === null || undefined} value={chosen ?? ""} onChange={(event) => choose(event.target.value)}>
              <option value="">{field.must ? "Choose" : openWord(name, today)}</option>
              {kind.of.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </select>
            <Icon of={IconChevronDown} size={14} />
          </span>
        )
      else inside = <Segments label={label} of={[...free, ...kind.of]} value={chosen ?? (field.must ? "-" : "")} onChoose={choose} />
      break
    }
    case "some": {
      const chosen = Array.isArray(value) ? value.map(String) : []
      inside = (
        <Chips
          label={label}
          of={kind.of}
          chosen={chosen}
          onPress={(id) => {
            const next = chosen.includes(id) ? chosen.filter((each) => each !== id) : [...chosen, id]
            onChange(next.length ? next : undefined)
          }}
        />
      )
      break
    }
    case "yes": {
      if (field.must || THREE.has(field.name)) {
        const of = [{ id: "yes", name: "Yes" }, { id: "no", name: "No" }]
        inside = <Segments label={label} of={field.must ? of : [{ id: "", name: openWord(name, today) }, ...of]} value={value === undefined ? (field.must ? "-" : "") : value ? "yes" : "no"} onChoose={(next) => onChange(next === "" ? undefined : next === "yes")} />
        break
      }
      const usual = field.schema.default === true
      const on = typeof value === "boolean" ? value : usual
      return (
        <div className="every-switch">
          <span>
            <span className="field-name">{label}</span>
            {help ? <span className="field-says">{help}</span> : null}
          </span>
          <Switch label={label} on={on} onTurn={(next) => onChange(next === usual ? undefined : next)} />
        </div>
      )
    }
    case "moment":
      inside = <Moment {...common} field={field.name} ahead={kind.ahead} value={typeof value === "number" ? value : undefined} onChange={onChange} />
      break
    case "clock":
      inside = <Clock {...common} value={typeof value === "string" ? value : undefined} onChange={onChange} />
      break
    case "days":
      inside = <Days label={label} value={Array.isArray(value) ? value.filter((each) => typeof each === "number") : undefined} onChange={onChange} />
      break
    case "schedule":
      inside = <Schedule {...common} value={typeof value === "string" ? value : undefined} onChange={onChange} />
      break
    case "money":
      inside = <Money {...common} field={field.name} value={typeof value === "number" ? value : undefined} onChange={onChange} />
      break
    case "number":
      inside = <Count {...common} field={field.name} units={kind.units} presets={kind.presets} value={typeof value === "number" ? value : undefined} onChange={onChange} />
      break
    case "file":
      inside = <FileField label={label} of={kind.for} many={kind.many} value={value as string | string[] | undefined} onChange={onChange} />
      break
    case "setting":
      inside = <SettingValue {...common} settingKey={values.key} project={values.project} value={value} onChange={onChange} />
      break
    case "model":
      inside = (
        <Model
          {...common}
          field={field.name}
          many={kind.many}
          value={value}
          onChange={onChange}
          values={values}
          byHand={kind.many ? <Groups {...props} fields={kind.fields} /> : <Part {...props} fields={kind.fields} />}
        />
      )
      break
    case "group":
      inside = value === null ? null : <Part {...props} fields={kind.fields} />
      break
    case "groups":
      inside = <Groups {...props} fields={kind.fields} />
      break
    case "call":
      inside = <Given {...props} />
  }
  // Below the last of its fields nobody would know that it is about all of them.
  const above = kind.is === "group" || kind.is === "groups"
  const said = help ? (
    <p id={`${id}-says`} className="field-says">
      {help}
    </p>
  ) : null
  return (
    <div className="every-field" role="group" aria-label={label} data-wrong={bad || undefined}>
      <span className="field-name" aria-hidden="true">
        {label}
      </span>
      {above ? said : null}
      {none === null ? null : (
        <Chips label={`${label}, or none`} of={[{ id: "none", name: none }]} chosen={value === null ? ["none"] : []} onPress={() => onChange(value === null ? undefined : null)} />
      )}
      {value === null ? null : inside}
      {fault ? (
        <p id={`${id}-wrong`} className="field-wrong" role="alert">
          {fault}
        </p>
      ) : above ? null : (
        said
      )}
    </div>
  )
}

type PartProps = InputProps & { fields: readonly Field[] }

/** A field with fields of its own. */
function Part({ name, fields, value, onChange, values, path, wrong }: PartProps) {
  const own = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Values) : {}
  return (
    <div className="every-part">
      <Inputs name={name} fields={fields} values={own} outer={values} onChange={(next) => onChange(Object.keys(next).length ? next : undefined)} path={path} wrong={wrong} />
    </div>
  )
}

/** Several of them, one below the other. */
function Groups({ name, fields, field, value, onChange, values, path, wrong }: PartProps) {
  const rows = Array.isArray(value) ? (value as Values[]) : []
  // As many as it needs stand there from the beginning: something is split into two at least.
  const least = field.must || rows.length ? (field.schema.minItems ?? (field.must ? 1 : 0)) : 0
  const shown = [...rows, ...Array.from({ length: Math.max(0, least - rows.length) }, () => ({}))]
  return (
    <div className="every-groups">
      {shown.map((row, i) => (
        <div key={i} className="every-part" role="group" aria-label={`${field.label}, ${i + 1}`}>
          <Inputs name={name} fields={fields} values={row} outer={values} onChange={(next) => onChange(shown.map((each, j) => (i === j ? next : each)))} path={`${path}.${i}`} wrong={wrong} />
          {shown.length > least || !field.must ? (
            <button type="button" className="text-button" onClick={() => onChange(shown.length > 1 ? shown.filter((_, j) => i !== j) : undefined)}>
              Take this one away
            </button>
          ) : null}
        </div>
      ))}
      <span>
        <Button kind="bare" icon={IconPlus} onPress={() => onChange([...shown, {}])}>
          {shown.length ? "Add one more" : "Add one"}
        </Button>
      </span>
    </div>
  )
}

/** What another operation needs, inside of a form that does several. */
function Given({ value, onChange, values, path, wrong }: InputProps) {
  const call = values.call
  if (typeof call !== "string" || !isKnown(call)) return <p className="field-says">First choose what.</p>
  const own = typeof value === "object" && value !== null ? (value as Values) : {}
  return (
    <div className="every-part">
      <Inputs name={call} fields={fieldsOf(call)} values={own} onChange={onChange} path={path} wrong={wrong} />
      {fieldsOf(call).length ? null : <p className="field-says">It needs nothing more.</p>}
    </div>
  )
}

/** The new value of a setting looks like the one it has: a switch, a number, a word, or a few lines. */
function SettingValue({ label, wrong, says, settingKey, project, value, onChange }: { label: string; wrong: boolean; says?: string; settingKey: unknown; project: unknown; value: unknown; onChange: (value: unknown) => void }) {
  const chosen = typeof settingKey === "string" && settingKey ? settingKey : null
  const read = useRead("settings.get", chosen === null ? null : { key: chosen, ...(typeof project === "string" && project ? { project } : {}) })
  const now = at(read.data, "setting.value")
  if (chosen === null) return <p className="field-says">First choose the setting.</p>
  if (typeof now === "boolean") return <Segments label={label} of={[{ id: "yes", name: "On" }, { id: "no", name: "Off" }]} value={value === undefined ? "" : value ? "yes" : "no"} onChoose={(next) => onChange(next === "yes")} />
  if (typeof now === "number") return <Count label={label} field="value" value={typeof value === "number" ? value : undefined} onChange={onChange} wrong={wrong} says={says} units={[]} presets={[]} />
  if (Array.isArray(now) && now.every((each) => typeof each === "string")) return <Lines label={label} wrong={wrong} says={says} value={Array.isArray(value) ? value.map(String) : undefined} onChange={onChange} />
  if (typeof now === "object" && now !== null) return <Json label={label} wrong={wrong} says={says} value={value} onChange={onChange} />
  return <input className="field" type="text" autoComplete="off" spellCheck={false} aria-label={label} aria-invalid={wrong || undefined} aria-describedby={says} value={typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)} onChange={(event) => onChange(event.target.value === "" ? undefined : read.is === "failed" ? wordOrValue(event.target.value) : event.target.value)} />
}
/** Where nobody knows what a setting holds: a number is a number, and everything else a word. */
const wordOrValue = (text: string): unknown => (/^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text === "true" ? true : text === "false" ? false : text)

function Json({ label, wrong, says, value, onChange }: { label: string; wrong: boolean; says?: string; value: unknown; onChange: (value: unknown) => void }) {
  const text = typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value, null, 2)
  return (
    <Long
      label={label}
      wrong={wrong}
      says={says}
      mono
      value={text}
      onChange={(next) => {
        if (next === undefined) return onChange(undefined)
        try {
          onChange(JSON.parse(next))
        } catch {
          onChange(next)
        }
      }}
    />
  )
}
