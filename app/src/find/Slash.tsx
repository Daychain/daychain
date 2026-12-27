import { useEffect, useImperativeHandle, useState } from "react"
import { contextOf } from "../actions"
import { useFactory } from "../here"
import type { FindsProps } from "../ui/Writing"
import { FoundRows, pickEntry, useFound, usePicking } from "./Finder"
import { openFound } from "./open"

/**
 * The list of the box for everything, above the field a person writes in: a slash as the first letter opens it. It has the
 * same entries in the same order. While nothing fits it is not there, so a message can begin with a slash.
 */
export function Slash({ query, field, onDone, ref }: FindsProps) {
  const factory = useFactory()
  const [context] = useState(() => contextOf(factory))
  const found = useFound(query, context)
  const picking = usePicking(found.entries.length, query, (index, beside) => {
    const entry = found.entries[index]
    if (!entry) return
    onDone()
    pickEntry(entry, beside, openFound)
  })
  useImperativeHandle(ref, () => ({ keys: picking.keys }))
  // The field keeps the focus, and says which entry the keys are on.
  const { current, id } = picking
  useEffect(() => {
    const element = field.current
    if (!element || !current) return
    element.setAttribute("aria-controls", id)
    element.setAttribute("aria-activedescendant", current)
    return () => {
      element.removeAttribute("aria-controls")
      element.removeAttribute("aria-activedescendant")
    }
  }, [field, id, current])
  if (!found.entries.length) return null
  return (
    <div className="slash">
      <div ref={picking.list} id={picking.id} className="finder-list" role="listbox" aria-label="Find or do anything">
        <FoundRows found={found} option={picking.option} />
      </div>
      <p className="slash-foot">{found.says || "Escape leaves the slash as text."}</p>
    </div>
  )
}
