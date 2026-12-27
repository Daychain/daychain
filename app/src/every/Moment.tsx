// When: a moment, an hour of the day, days of the week, and how often something happens. The usual ones are one press, and any
// other can be set.

import { useState } from "react"
import { exactTime } from "../format"
import { Segments } from "../ui/Choices"
import { Chips } from "./Chips"
import { DAYS, fromField, presetsFor, readCron, toField, writeCron, type Often } from "./moments"

type MomentProps = { label: string; field: string; ahead: boolean; value: number | undefined; onChange: (value: number | undefined) => void; wrong: boolean; says?: string }

export function Moment({ label, field, ahead, value, onChange, wrong, says }: MomentProps) {
  const presets = presetsFor(field, ahead)
  // Which one was pressed, because "Now" is another moment a second later.
  const [pressed, setPressed] = useState<string | null>(null)
  const [own, setOwn] = useState(false)
  const chosen = value === undefined ? null : (pressed ?? presets.find((each) => each.at(Date.now()) === value)?.name ?? "own")
  return (
    <>
      <Chips
        label={label}
        of={[...presets.map(({ name }) => ({ id: name, name })), { id: "own", name: "Another moment" }]}
        chosen={own ? ["own"] : chosen ? [chosen] : []}
        onPress={(id) => {
          if (id === "own") return setOwn(true)
          setOwn(false)
          setPressed(id === pressed && value !== undefined ? null : id)
          onChange(id === pressed && value !== undefined ? undefined : presets.find(({ name }) => name === id)!.at(Date.now()))
        }}
      />
      {own || chosen === "own" ? (
        <input
          className="field every-moment"
          type="datetime-local"
          aria-label={`${label}, day and time`}
          aria-invalid={wrong || undefined}
          aria-describedby={says}
          value={value === undefined ? "" : toField(value)}
          onChange={(event) => {
            setPressed(null)
            onChange(fromField(event.target.value))
          }}
        />
      ) : value !== undefined ? (
        <p className="field-says">{exactTime(value)}</p>
      ) : null}
    </>
  )
}

/** An hour of the day. */
export function Clock({ label, value, onChange, wrong, says }: { label: string; value: string | undefined; onChange: (value: string | undefined) => void; wrong: boolean; says?: string }) {
  return <input className="field every-clock" type="time" aria-label={label} aria-invalid={wrong || undefined} aria-describedby={says} value={value ?? ""} onChange={(event) => onChange(event.target.value || undefined)} />
}

const WEEK = DAYS.map((name, i) => ({ id: String(i + 1), name: name.slice(0, 3), says: name }))
export function Days({ label, value = [], onChange }: { label: string; value: number[] | undefined; onChange: (value: number[] | undefined) => void }) {
  return (
    <Chips
      label={label}
      of={WEEK}
      chosen={value.map(String)}
      onPress={(id) => {
        const next = value.includes(Number(id)) ? value.filter((each) => each !== Number(id)) : [...value, Number(id)].sort((a, b) => a - b)
        onChange(next.length ? next : undefined)
      }}
    />
  )
}

const OFTEN: readonly { id: Often; name: string }[] = [{ id: "day", name: "Every day" }, { id: "work", name: "On work days" }, { id: "week", name: "Once a week" }, { id: "hour", name: "Every hour" }, { id: "own", name: "Another way" }]
const START = "0 8 * * *"

/** How often something happens by itself. */
export function Schedule({ label, value, onChange, wrong, says }: { label: string; value: string | undefined; onChange: (value: string | undefined) => void; wrong: boolean; says?: string }) {
  const [own, setOwn] = useState(false)
  const now = readCron(value ?? START)
  const often = own ? "own" : now.often
  const change = (next: Partial<typeof now>) => onChange(writeCron({ ...now, ...next }))
  return (
    <>
      <Segments
        label={label}
        of={OFTEN}
        value={value === undefined && !own ? ("" as Often) : often}
        onChoose={(id) => {
          setOwn(id === "own")
          change({ often: id })
        }}
      />
      {value === undefined && !own ? null : often === "own" ? (
        <>
          <input className="field mono" type="text" aria-label={`${label}, as a line of five parts`} aria-invalid={wrong || undefined} aria-describedby={says} spellCheck={false} value={value ?? ""} onChange={(event) => onChange(event.target.value || undefined)} />
          <p className="field-says">Minute, hour, day, month, day of the week. A star means every one.</p>
        </>
      ) : (
        <div className="every-beside">
          {often === "week" ? <Chips label={`${label}, on which day`} of={WEEK} chosen={[String(now.day)]} onPress={(id) => change({ day: Number(id) })} /> : null}
          {often === "hour" ? null : (
            <label className="every-at">
              <span>At</span>
              <Clock label={`${label}, at what time`} value={now.time} onChange={(time) => time && change({ time })} wrong={wrong} />
            </label>
          )}
        </div>
      )}
    </>
  )
}
