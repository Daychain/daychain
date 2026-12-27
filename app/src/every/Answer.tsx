// What came back, in a form that a person can read: the words of the factory first, then a list or a few facts, and below a fold
// what only somebody wants who looks closer. Whatever stands in it is text and nothing else.

import { IconChevronRight, IconCopy } from "@tabler/icons-react"
import { type ReactNode } from "react"
import { copy } from "../actions"
import { money } from "../format"
import { IconButton } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { When } from "../ui/When"
import { isTime, type JsonSchema, type Name } from "../../../api/operations"
import { inUnits } from "./Amount"
import { operation } from "./book"
import { isDeep, isMoney, onceIn, partName, schemaOf, timeOf, titleIn, typeIn, whoIn, wordFor } from "./said"
import { at, type Values } from "./things"

const isThing = (value: unknown): value is Values => typeof value === "object" && value !== null && !Array.isArray(value)
const isNothing = (value: unknown): boolean => value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0) || (isThing(value) && Object.keys(value).length === 0)
/** More than this of a text is folded. */
const LONG = 1_200
const BYTES = [{ name: "KB", one: "KB", of: 1024 }, { name: "MB", one: "MB", of: 1024 * 1024 }]
const size = (bytes: number): string => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / BYTES[0]!.of)} KB` : `${Math.round((bytes / BYTES[1]!.of) * 10) / 10} MB`)

function Text({ of, mono = false }: { of: string; mono?: boolean }) {
  const text = <p className={mono ? "every-text mono" : "every-text"}>{of.length > LONG ? `${of.slice(0, 300)} …` : of}</p>
  return of.length > LONG ? (
    <>
      {text}
      <Fold name="All of it">
        <p className={mono ? "every-text mono" : "every-text"}>{of}</p>
      </Fold>
    </>
  ) : (
    text
  )
}

/** One value, by what it is. */
function Value({ name, field, value, schema, deep }: { name: Name; field: string; value: unknown; schema: JsonSchema | null; deep: number }): ReactNode {
  const own = schema ? schemaOf(schema) : null
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number") {
    if ((schema && (isTime(schema) || isTime(own!))) || value > 1_000_000_000_000) return <When at={value} withTime />
    if (isMoney(field, schema)) return money(value)
    if (field === "bytes") return size(value)
    if (/Mb$/.test(field)) return inUnits(value, [{ name: "GB", one: "GB", of: 1024 }, { name: "MB", one: "MB", of: 1 }])
    if (field === "part" || field === "landed" || field === "refusedShare") return `${Math.round(value * 100)}%`
    if (field === "severity" || field === "bad" || field === "difficulty") return wordFor(name, field, String(value))
    return value.toLocaleString("en")
  }
  if (typeof value === "string") return own?.enum ? wordFor(name, field, value) : <Text of={value} mono={field === "diff" || field === "text" && name.startsWith("parts")} />
  const who = whoIn(value)
  if (who) return who
  if (Array.isArray(value)) {
    const items = own?.items ?? null
    if (value.every((each) => typeof each !== "object")) {
      return (
        <ul className="every-plain">
          {value.map((each, i) => (
            <li key={i}>{typeof each === "string" && items && schemaOf(items).enum ? wordFor(name, field, each) : String(each)}</li>
          ))}
        </ul>
      )
    }
    return <Things name={name} items={value} schema={items} deep={deep + 1} />
  }
  if (isThing(value)) return deep > 3 ? <Raw of={value} /> : <Parts name={name} data={value} schema={schema} deep={deep + 1} />
  return null
}

/** The parts of one thing, what matters first. */
function Parts({ name, data, schema, deep, without = [] }: { name: Name; data: Values; schema: JsonSchema | null; deep: number; without?: readonly string[] }) {
  const properties = schema ? (schemaOf(schema).properties ?? {}) : {}
  const all = Object.entries(data).filter(([field, value]) => !without.includes(field) && !isNothing(value))
  const fact = ([field, value]: [string, unknown]): Fact => [partName(field, name), <Value name={name} field={field} value={value} schema={properties[field] ?? null} deep={deep} />]
  const front = all.filter(([field, value]) => !isDeep(name, field, value, properties[field] ?? null))
  const back = all.filter(([field, value]) => isDeep(name, field, value, properties[field] ?? null))
  return (
    <>
      {front.length ? <Facts of={front.map(fact)} /> : null}
      {back.length ? (
        <Fold>
          <Facts of={back.map(fact)} />
        </Fold>
      ) : null}
      {!front.length && !back.length ? <p className="field-says">There is nothing more to it.</p> : null}
    </>
  )
}

/** Several things, each a line that opens. */
function Things({ name, items, schema, deep }: { name: Name; items: readonly unknown[]; schema: JsonSchema | null; deep: number }) {
  const states = schema ? (schemaOf(schema).properties ?? {}) : {}
  return (
    <ul className="every-things">
      {items.map((item, i) => {
        if (!isThing(item)) return <li key={i}>{String(item)}</li>
        const title = titleIn(item)
        const time = timeOf(item)
        const who = whoIn(item.by)
        const state = ["state", "status", "outcome", "verdict"].find((field) => typeof item[field] === "string" && item[field] && states[field] && schemaOf(states[field]!).enum)
        return (
          <li key={typeof item.id === "string" ? `${item.id}-${i}` : i}>
            <details>
              <summary>
                <Icon of={IconChevronRight} size={12} />
                <span className="every-thing">{title}</span>
                {who ? <small className="every-who">{who}</small> : null}
                {state ? <small>{wordFor(name, state, String(item[state]))}</small> : null}
                {time ? (
                  <small>
                    <When at={time} />
                  </small>
                ) : null}
              </summary>
              <div className="every-inside">
                <Parts name={name} data={item} schema={schema} deep={deep} without={Object.keys(item).filter((field) => item[field] === title && title.length < 80)} />
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}

const textOf = (value: unknown): string => JSON.stringify(value, null, 2) ?? ""
/** The answer as it came, for somebody who takes it somewhere else. */
function Raw({ of }: { of: unknown }) {
  return (
    <div className="every-raw">
      <IconButton icon={IconCopy} label="Copy the answer" onPress={() => void copy(textOf(of), "The answer")} />
      <pre className="mono">{textOf(of).slice(0, 20_000)}</pre>
    </div>
  )
}

/** Something that is shown one time: it is not kept, and it can never be read again. */
function Once({ field, value }: { field: string; value: string }) {
  return (
    <div className="every-once">
      <p>
        <b>{field === "code" ? "The code" : field === "link" ? "The link" : field === "secret" ? "The key" : "The sign-in"} is shown only now.</b> Copy it before you close this. Nobody can read it again.
      </p>
      <p className="every-copy">
        <code>{value}</code>
        <IconButton icon={IconCopy} label="Copy it" onPress={() => void copy(value, "It is")} />
      </p>
    </div>
  )
}

/** What an operation answered. `more` brings the next part of a list. */
export function Answer({ name, data, more }: { name: Name; data: unknown; more?: ReactNode }) {
  const schema = operation(name).out as JsonSchema
  if (!isThing(data)) return isNothing(data) ? null : <Value name={name} field="" value={data} schema={schema} deep={0} />
  const once = onceIn(name, data)
  const words = typeof data.words === "string" ? data.words : null
  const items = Array.isArray(data.items) && (schemaOf(schema).properties?.items ? typeIn(schemaOf(schema).properties!.items!) === "array" : false) ? data.items : null
  const rest = Object.fromEntries(Object.entries(data).filter(([field]) => !once.includes(field) && field !== "words" && field !== "mark" && !(items && (field === "items" || field === "next" || field === "more")) && !(field === "ok" && data.ok === true)))
  const safe = once.length ? rest : data
  return (
    <div className="every-answer">
      {once.map((field) => (
        <Once key={field} field={field} value={String(at(data, field))} />
      ))}
      {words ? <Text of={words} /> : null}
      {items ? items.length ? <Things name={name} items={items} schema={schemaOf(schemaOf(schema).properties!.items!).items ?? null} deep={0} /> : <p className="empty-line">There is nothing here.</p> : null}
      {more}
      {Object.values(rest).some((value) => !isNothing(value)) ? <Parts name={name} data={rest} schema={schema} deep={0} /> : null}
      <Fold name="The answer as text">
        <Raw of={safe} />
      </Fold>
    </div>
  )
}
