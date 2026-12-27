// The list of everything the factory can do: what somebody marked and did lately first, then all of it by subject. The arrows
// move in it while the keyboard stays in the field, and beside it stands what the one under the arrow is.

import { IconBolt, IconEye, IconSearch, IconStar, IconStarFilled, IconX } from "@tabler/icons-react"
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { usePicking } from "../find/Finder"
import { useFactory } from "../here"
import { hint } from "../keys"
import { useStore } from "../store"
import { IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { When } from "../ui/When"
import { About } from "./About"
import { bySubject, entries, entryOf, findEntries, type Entry, type Name } from "./book"
import { keptOf, mark, type Done } from "./kept"
import { useAllStands, type Stands } from "./stands"

/** How many of the last ones stand in front. */
const LATELY = 5
export const ENDED: Record<Done["ended"], string> = { done: "Done", waits: "Waits for a yes", works: "Goes on", no: "Was not done", lost: "Not known" }

/** What a row says that does not work here now. */
const NOT_NOW: Partial<Record<Stands, string>> = { later: "Later", not: "Not here", newer: "Newer than this app" }

type Line = { key: string; entry: Entry; done?: Done }
type Part = { title: string; lines: Line[] }

export type ListProps = {
  words: string
  onWords: (words: string) => void
  onOpen: (name: Name, beside: boolean, done?: Done) => void
  /** Leaves the box. Without it this is a page. */
  onClose?: () => void
  /** Back to the box for everything: Backspace where nothing is written. */
  onLeave?: () => void
}

export function List({ words, onWords, onOpen, onClose, onLeave }: ListProps) {
  const factory = useFactory()
  const kept = useStore(keptOf(factory), (it) => it)
  const late = useDeferredValue(words)
  const stands = useAllStands()
  const field = useRef<HTMLInputElement | null>(null)
  const parts = useMemo((): Part[] => {
    const marked = new Set(kept.marked)
    if (late.trim()) {
      const found = findEntries(late, new Set([...marked, ...kept.done.map((each) => each.name)]))
      return [{ title: `Operations, ${found.length}`, lines: found.map((entry) => ({ key: entry.name, entry })) }]
    }
    return [
      { title: "Favourites", lines: entries.filter((each) => marked.has(each.name)).map((entry) => ({ key: `marked/${entry.name}`, entry })) },
      { title: "Done lately", lines: kept.done.slice(0, LATELY).map((done) => ({ key: `done/${done.id}`, entry: entryOf(done.name), done })) },
      ...bySubject().map(({ title, entries: inside }) => ({ title, lines: inside.map((entry) => ({ key: entry.name, entry })) })),
    ].filter((part) => part.lines.length)
  }, [late, kept])
  const lines = parts.flatMap((part) => part.lines)
  const [at, setAt] = useState(0)
  const picking = usePicking(lines.length, late, (index, beside) => {
    const line = lines[index]
    if (line) onOpen(line.entry.name, beside, line.done)
  })
  const now = Number(picking.current?.slice(picking.current.lastIndexOf("-") + 1) ?? 0)
  // What stands beside the list follows a moment later, so that the arrows run on over a long list.
  useEffect(() => {
    const timer = setTimeout(() => setAt(now), 40)
    return () => clearTimeout(timer)
  }, [now])
  const beside = lines[at] ?? lines[0]
  let index = 0
  return (
    <>
      <div className="every-head">
        <Icon of={IconSearch} />
        <span className="every-sign" aria-hidden="true">
          &gt;
        </span>
        <input
          ref={field}
          data-first
          className="finder-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={picking.id}
          aria-activedescendant={picking.current}
          aria-label="Find an operation"
          placeholder="What do you want to do?"
          autoFocus={!!onClose}
          autoComplete="off"
          spellCheck={false}
          value={words}
          onChange={(event) => onWords(event.target.value.replace(/^>\s*/, ""))}
          onKeyDown={(event) => {
            if (event.key === "Backspace" && !words && onLeave) return event.preventDefault(), onLeave()
            picking.keys(event)
          }}
        />
        {onClose ? (
          <button type="button" className="finder-close" aria-label="Close" onClick={onClose}>
            <kbd className="kbd">Esc</kbd>
            <Icon of={IconX} />
          </button>
        ) : null}
      </div>
      <div className="every-halves">
        <div className="every-list">
          <div ref={picking.list} id={picking.id} role="listbox" aria-label="Operations">
            {parts.map((part, i) => (
              <div key={part.title} role="group" aria-labelledby={`${picking.id}-group-${i}`}>
                <p id={`${picking.id}-group-${i}`} className="finder-group" role="presentation">
                  {part.title}
                </p>
                {part.lines.map(({ key, entry, done }) => (
                  <div key={key} {...picking.option(index++)} data-later={!!NOT_NOW[stands(entry.name)] || undefined}>
                    <Icon of={entry.changes ? IconBolt : IconEye} className="found-icon" />
                    <span className="found-name truncate">{entry.says}</span>
                    {done ? (
                      <small className="every-ended">
                        {ENDED[done.ended]}, <When at={done.at} />
                      </small>
                    ) : (
                      <code>{entry.command}</code>
                    )}
                    {NOT_NOW[stands(entry.name)] ? <small>{NOT_NOW[stands(entry.name)]}</small> : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {lines.length ? null : (
            <p className="empty-line">
              Nothing the factory does is called that. <button type="button" className="text-button" onClick={() => (onWords(""), field.current?.focus())}>Show everything</button>
            </p>
          )}
        </div>
        {beside ? (
          <aside className="every-side" aria-label="About it">
            <Star name={beside.entry.name} />
            <About name={beside.entry.name} values={beside.done?.input} onOpen={(name) => onOpen(name, false)} />
          </aside>
        ) : null}
      </div>
      <p className="every-foot">
        <span aria-hidden="true">
          <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> choose
        </span>
        <span aria-hidden="true">
          <kbd className="kbd">↩</kbd> open
        </span>
        <span aria-hidden="true">
          <kbd className="kbd">{hint("box.open")?.replace("K", "↩") ?? "Ctrl+↩"}</kbd> open beside
        </span>
        <span className="every-count" role="status">
          {late.trim() ? "" : entries.some((each) => stands(each.name) === "unknown") ? `${entries.length} operations` : `${entries.length} operations, ${entries.filter((each) => stands(each.name) === "here").length} work here today`}
        </span>
      </p>
    </>
  )
}

/** Marks something, so that it stands at the top. */
export function Star({ name }: { name: Name }) {
  const factory = useFactory()
  const on = useStore(keptOf(factory), (it) => it.marked.includes(name))
  return (
    <span className="every-star" data-on={on || undefined}>
      <IconButton icon={on ? IconStarFilled : IconStar} label={on ? "Take it off your favourites" : "Keep it as a favourite"} pressed={on} onPress={() => mark(factory, name, !on)} />
    </span>
  )
}
