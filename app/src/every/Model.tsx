// Which model does it. The ones that this project uses already stand there to choose from, each with the program that runs it.
// One that nobody uses here yet is written: no list says which program can run it.

import { useMemo, useState, type ReactNode } from "react"
import { useCan } from "../calls"
import { Choose } from "./Choose"
import { at, type Item, type Source, type Values } from "./things"

type Pick = { program: string; provider: string | null; model: string; effort: string }
const isPick = (value: unknown): value is Pick => typeof at(value, "program") === "string" && typeof at(value, "model") === "string"
const HARD: Record<string, string> = { low: "thinks a little", medium: "thinks a while", high: "thinks hard" }

/** The whole choice is its own id: a model alone does not say which program runs it. */
const keyOf = ({ program, provider, model, effort }: Pick): string => JSON.stringify({ program, provider, model, effort })
const itemOf = (value: unknown): Item | null =>
  isPick(value) ? { id: keyOf(value), title: value.model || "The one that the program chooses", says: [value.program, value.effort && (HARD[value.effort] ?? value.effort)].filter(Boolean).join(" · ") } : null
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
/** Every model that a role of this project uses, once. */
const USED: Source = { list: "routing.get", at: (data) => listOf(at(data, "roles")).flatMap((role) => listOf(at(role, "picks")).map((each) => at(each, "pick"))), item: itemOf }

type Props = { label: string; field: string; many: boolean; value: unknown; onChange: (value: unknown) => void; values: Values; wrong: boolean; says?: string; /** The fields to write one by hand. */ byHand: ReactNode }

export function Model({ label, field, many, value, onChange, values, wrong, says, byHand }: Props) {
  const can = useCan("routing.get")
  const [own, setOwn] = useState(false)
  const ids = useMemo(() => (value === undefined || value === null ? [] : [value].flat().filter(isPick).map(keyOf)), [value])
  if (can === "no" || own)
    return (
      <>
        {byHand}
        {can === "no" ? null : (
          <button type="button" className="text-button" onClick={() => (setOwn(false), onChange(undefined))}>
            Choose one that is used here
          </button>
        )}
      </>
    )
  const read = (next: string | string[] | undefined): Pick[] => (next === undefined ? [] : [next].flat().map((id) => JSON.parse(id) as Pick))
  return (
    <>
      <Choose
        label={label}
        field={field}
        from={[USED]}
        many={many}
        value={many ? (ids.length ? ids : undefined) : ids[0]}
        onChange={(next) => {
          const picks = read(next)
          onChange(many ? (picks.length ? picks : undefined) : picks[0])
        }}
        values={values}
        wrong={wrong}
        says={says}
      />
      <button type="button" className="text-button" onClick={() => setOwn(true)}>
        Write another one
      </button>
    </>
  )
}
