// Choosing a thing of the factory by its name: a goal, a colleague, a person, a place. Nobody types the id of anything. Only
// where the factory cannot list them yet, or the list did not come, the name can be written.

import { IconCheck, IconChevronDown, IconX } from "@tabler/icons-react"
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { useCan, useList, useRead, wordsOf, type ListName, type Problem, type ReadName } from "../calls"
import { isName } from "../calls/line"
import { usePicking } from "../find/Finder"
import { useSeat } from "../shell/seat"
import { Icon } from "../ui/Icon"
import { Popover } from "../ui/Popover"
import { labelOf } from "./names"
import { askFor, itemsIn, type Item, type Source, type Values } from "./things"
import { hasField } from "./fields"

type Found = {
  /** "first": something else has to be chosen before. "never": this factory cannot list them. */
  is: "there" | "loading" | "failed" | "first" | "never"
  items: Item[]
  more: (() => void) | null
  why?: Problem
  first?: string
}
const LOADING: Found = { is: "loading", items: [], more: null }
const NEVER: Found = { is: "never", items: [], more: null }

/** What one list has. It is only asked while somebody looks at it, or to know the name of what is chosen. */
function useSource(source: Source | undefined, field: string, values: Values, words: string, active: boolean): Found | null {
  const list = source?.list && isName(source.list) ? source.list : null
  // A project says only what can be done inside of it, so it is not asked about a list of the whole factory.
  const project = list !== null && hasField(list, "project") && typeof values.project === "string" && values.project ? values.project : undefined
  const can = useCan((list ?? "me.get") as "me.get", project)
  const asked = source && list ? askFor(source as Source & { list: ListName }, field, values) : null
  const open = active && asked && "input" in asked && can !== "no" && can !== "unknown"
  const paged = source !== undefined && source.at === undefined && list !== null && hasField(list, "after")
  // Letters go to the factory only when it has more than it gave: until then all of them are here.
  const [full, setFull] = useState(false)
  const find = full && words && list && hasField(list, "find") ? { find: words } : {}
  const [pages, readMore] = useList((paged ? list : "goals.list") as ListName, (open && paged ? { ...asked.input, ...find } : null) as never)
  const one = useRead((!paged && list ? list : "me.get") as ReadName, (open && !paged ? asked.input : null) as never)
  const got = paged ? pages : one
  const more = paged && got.data !== null && (got.data as { more: boolean }).more
  useEffect(() => {
    if (more) setFull(true)
  }, [more])
  const own = useMemo(() => (source?.own && active ? source.own() : []), [source, active])
  const items = useMemo(() => (source && got.data ? itemsIn(source, got.data) : []), [source, got.data])
  if (!source) return null
  if (source.own) return { is: "there", items: own, more: null }
  if (!list || can === "no") return NEVER
  if (asked && "first" in asked) return { is: "first", items: [], more: null, first: asked.first }
  if (got.is === "failed") return got.why.code === "not-built" ? NEVER : { is: "failed", items: [], more: null, why: got.why }
  if (!got.data) return LOADING
  return { is: "there", items, more: more ? readMore : null }
}

const fits = (item: Item, words: readonly string[]): boolean => {
  const text = `${item.title} ${item.says} ${item.id}`.toLowerCase()
  return words.every((word) => text.includes(word))
}

type Props = {
  /** The label of the field: what the button is called for a screen reader. */
  label: string
  field: string
  from: readonly Source[]
  many: boolean
  value: string | string[] | undefined
  onChange: (value: string | string[] | undefined) => void
  /** What the form holds already: a goal is one of the project that was chosen. */
  values: Values
  wrong: boolean
  says?: string
  /** When there is only one, it is that one. */
  alone?: boolean
}

export function Choose({ label, field, from, many, value, onChange, values, wrong, says, alone = false }: Props) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const late = useDeferredValue(text.trim())
  const button = useRef<HTMLButtonElement | null>(null)
  const { name } = useSeat()
  const chosen = useMemo(() => (value === undefined ? [] : [value].flat()), [value])
  const active = open || chosen.length > 0 || alone
  // Never more than four lists in one choice, and always as many hooks.
  const found = [useSource(from[0], field, values, late, active), useSource(from[1], field, values, late, active), useSource(from[2], field, values, late, active), useSource(from[3], field, values, late, active)].filter((each) => each !== null)
  const words = late.toLowerCase().split(/\s+/).filter(Boolean)
  const groups = found.map((each, i) => ({ ...each, title: from.length > 1 ? (from[i]!.group ?? "") : "", items: each.items.filter((item) => fits(item, words)) }))
  const rows = groups.flatMap((group) => group.items)
  const known = new Map(found.flatMap((each) => each.items.map((item) => [item.id, item])))
  // Never the id: that says nothing to a person. Only where the id is the name itself.
  const titleOf = (id: string): string => known.get(id)?.title ?? (from.some((each) => each.named) ? id : found.some((each) => each.is === "loading") ? "Looking for its name" : "One whose name did not come")

  const pick = (index: number) => {
    const item = rows[index]
    if (!item) return
    if (!many) {
      onChange(item.id)
      close()
    } else onChange(chosen.includes(item.id) ? chosen.filter((id) => id !== item.id) : [...chosen, item.id])
  }
  const close = () => {
    setOpen(false)
    setText("")
    button.current?.focus()
  }
  const picking = usePicking(rows.length, late, pick)

  const only = alone && chosen.length === 0 && found.length === 1 && found[0]!.is === "there" && found[0]!.items.length === 1 && !found[0]!.more ? found[0]!.items[0]!.id : null
  useEffect(() => {
    if (only) onChange(many ? [only] : only)
    // Once, when the list is there. What the person does later is theirs.
  }, [only])

  const never = found.length > 0 && found.every((each) => each.is === "never")
  if (never) {
    return (
      <>
        <input
          className="field"
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-invalid={wrong || undefined}
          aria-describedby={says}
          value={chosen.join(", ")}
          onChange={(event) => onChange(many ? event.target.value.split(/\s*,\s*/) : event.target.value || undefined)}
        />
        <p className="field-says">{many ? "The factory cannot list these yet. Write their names, with commas between them." : "The factory cannot list these yet. Write its name."}</p>
      </>
    )
  }

  return (
    <>
      {many && chosen.length ? (
        <ul className="every-chosen" aria-label={`${label}, chosen`}>
          {chosen.map((id) => (
            <li key={id}>
              <button type="button" className="every-chip" aria-pressed="true" aria-label={`Take away ${titleOf(id)}`} onClick={() => onChange(chosen.filter((each) => each !== id))}>
                <span className="truncate">{titleOf(id)}</span>
                <Icon of={IconX} size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button
        ref={button}
        type="button"
        className="field every-choose"
        aria-label={many ? label : `${label}: ${chosen.length ? titleOf(chosen[0]!) : "nothing chosen"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-describedby={says}
        data-wrong={wrong || undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="truncate" data-empty={(many || !chosen.length) || undefined}>{many ? (chosen.length ? "Choose more" : "Choose") : chosen.length ? titleOf(chosen[0]!) : "Choose"}</span>
        <Icon of={IconChevronDown} size={14} />
      </button>
      <Popover anchor={button} open={open} onClose={() => (setOpen(false), setText(""))} className="every-options" role="dialog" label={label}>
        <div style={{ width: button.current ? `calc(${button.current.offsetWidth}px - 2 * var(--s-3))` : undefined }} className="every-options-inside" onKeyDown={(event) => void picking.keys(event)}>
          <input
            className="field"
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            aria-label={`Find: ${label}`}
            aria-expanded="true"
            aria-controls={picking.id}
            aria-activedescendant={picking.current}
            placeholder="Type to find"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div id={picking.id} ref={picking.list} role="listbox" aria-label={label} aria-multiselectable={many || undefined} className="every-options-list">
            {groups.map((group, i) => {
              const before = groups.slice(0, i).reduce((sum, each) => sum + each.items.length, 0)
              return (
                <div key={i} role="group" aria-label={group.title || label}>
                  {group.title && (group.items.length || group.is !== "there") ? <p className="finder-group">{group.title}</p> : null}
                  {group.items.map((item, j) => (
                    <div key={item.id} {...picking.option(before + j)} data-chosen={chosen.includes(item.id) || undefined}>
                      <span className="every-option">
                        <span className="truncate">{item.title}</span>
                        {item.says ? <small className="truncate">{item.says}</small> : null}
                      </span>
                      {chosen.includes(item.id) ? <Icon of={IconCheck} size={14} /> : null}
                    </div>
                  ))}
                  <Why group={group} factory={name} found={words.length > 0} />
                </div>
              )
            })}
          </div>
        </div>
      </Popover>
    </>
  )
}

/** What a list says instead of things. A list that did not come is never an empty one. */
function Why({ group, factory, found }: { group: Found; factory: string; found: boolean }) {
  if (group.is === "loading") return <p className="empty-line" role="status">Looking.</p>
  if (group.is === "failed") return <p className="empty-line" role="alert">These could not be read. {wordsOf(group.why!, factory).what}</p>
  if (group.is === "first") return <p className="empty-line">First choose: {labelOf("", group.first!).toLowerCase()}.</p>
  if (group.is === "never") return <p className="empty-line">The factory cannot list these yet.</p>
  if (group.more) return <button type="button" className="text-button every-more" onClick={group.more}>Show more</button>
  return group.items.length ? null : <p className="empty-line">{found ? "Nothing is called that." : "There is nothing here."}</p>
}
