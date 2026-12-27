import { useMemo, useRef, useState, type FocusEvent } from "react"
import { holdLayout, type Layout } from "../derive"

/**
 * Lists never reorder under the pointer or the keyboard focus. Spread `bind` on the
 * list element and pass the fresh layout: while the list is pointed at or a row has
 * the keyboard focus, the layout it returns keeps every row in place.
 *
 * A click leaves the focus on the clicked row as well. That is not someone reading the
 * list with the keyboard, so it does not hold: the list would never catch up again.
 *
 * `counts` is how many rows each group really has right now. Headers show that, so a
 * held list never states a number that is no longer true.
 */
export function useHeld<G extends string>(fresh: Layout<G>) {
  const [pointed, setPointed] = useState(false)
  const [focused, setFocused] = useState(false)
  const held = useRef(fresh)
  held.current = pointed || focused ? holdLayout(held.current, fresh) : fresh
  const counts = useMemo(() => new Map(fresh.map((group) => [group.group, group.ids.length])), [fresh])
  const bind = {
    onPointerEnter: () => setPointed(true),
    onPointerLeave: () => setPointed(false),
    onFocus: (event: FocusEvent<HTMLElement>) => setFocused(event.target.matches(":focus-visible")),
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
    },
  }
  return { layout: held.current, counts, bind }
}
