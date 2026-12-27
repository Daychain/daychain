// How much: dollars, minutes, days, memory. The usual ones are one press, and any other can be written, in the unit people use.

import { useState } from "react"
import { Chips } from "./Chips"
import type { Unit } from "./fields"

const DOLLARS: Record<string, readonly number[]> = { dayUsd: [10, 25, 50, 100], usdPerDay: [5, 10, 25, 50], usdPerRun: [1, 2, 5, 10] }
const COMMON: readonly number[] = [5, 10, 25, 50]
/** A number from what somebody typed, with a point or a comma. Undefined: it is none yet. */
const numberIn = (text: string): number | undefined => {
  const plain = text.trim().replace(",", ".")
  const value = Number(plain)
  return plain && Number.isFinite(value) ? value : undefined
}

type Props = { label: string; field: string; value: number | undefined; onChange: (value: number | undefined) => void; wrong: boolean; says?: string }

/** A field for a number that keeps what was typed, so that "1." can become "1.5". */
function Written({ label, value, onChange, wrong, says, before, wide }: Omit<Props, "field"> & { before?: string; wide?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text !== null && numberIn(text) === value ? text : value === undefined ? (text ?? "") : String(value)
  return (
    <span className="every-number" data-wide={wide || undefined}>
      {before ? <span aria-hidden="true">{before}</span> : null}
      <input
        className="field"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={wrong || undefined}
        aria-describedby={says}
        value={shown}
        onChange={(event) => {
          setText(event.target.value)
          onChange(numberIn(event.target.value))
        }}
        onBlur={() => setText(null)}
      />
    </span>
  )
}

export function Money({ label, field, value, onChange, wrong, says }: Props) {
  const usual = DOLLARS[field] ?? COMMON
  return (
    <div className="every-beside">
      <Written label={`${label}, in dollars`} value={value} onChange={onChange} wrong={wrong} says={says} before="$" />
      <Chips label={`${label}, usual amounts`} of={usual.map((each) => ({ id: String(each), name: `$${each}` }))} chosen={value === undefined ? [] : [String(value)]} onPress={(id) => onChange(Number(id) === value ? undefined : Number(id))} />
    </div>
  )
}

/** The largest unit in which it is a round number. */
export const unitOf = (value: number | undefined, units: readonly Unit[]): Unit => [...units].sort((a, b) => b.of - a.of).find((unit) => value !== undefined && value % unit.of === 0) ?? units[0]!
export const inUnits = (value: number, units: readonly Unit[]): string => {
  if (!units.length) return String(value)
  const unit = unitOf(value, units)
  const count = Math.round((value / unit.of) * 100) / 100
  return `${count} ${count === 1 ? unit.one : unit.name}`
}

export function Count({ label, field, value, onChange, wrong, says, units, presets }: Props & { units: readonly Unit[]; presets: readonly number[] }) {
  const [picked, setPicked] = useState<Unit | null>(null)
  const unit = units.length ? (picked ?? unitOf(value, units)) : null
  const change = (count: number | undefined, by = unit) => onChange(count === undefined ? undefined : Math.round(count * (by?.of ?? 1) * 1000) / 1000)
  return (
    <div className="every-beside">
      <Written label={unit ? `${label}, in ${unit.name}` : label} value={value === undefined ? undefined : value / (unit?.of ?? 1)} onChange={(count) => change(count)} wrong={wrong} says={says} />
      {unit && units.length === 1 ? <span className="every-unit">{unit.name}</span> : null}
      {unit && units.length > 1 ? (
        <Chips
          label={`${label}, in what`}
          of={units.map(({ name }) => ({ id: name, name }))}
          chosen={[unit.name]}
          onPress={(id) => {
            const next = units.find(({ name }) => name === id)!
            setPicked(next)
            if (value !== undefined) change(value / unit.of, next)
          }}
        />
      ) : null}
      {presets.length ? <Chips label={`${label}, usual ones`} of={presets.map((each) => ({ id: String(each), name: field === "runsPerDay" ? String(each) : inUnits(each, units) }))} chosen={value === undefined ? [] : [String(value)]} onPress={(id) => (setPicked(null), onChange(Number(id) === value ? undefined : Number(id)))} /> : null}
    </div>
  )
}
