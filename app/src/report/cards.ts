// The six cards of the tour, each beside the thing that it explains. A thing that this window has not, because it is narrow
// or a phone, gets no card: a card never points at nothing.

export type Side = "right" | "below" | "above"
export type Card = { title: string; says: string; side: Side; /** Where it is, the best place first. */ at: readonly string[]; /** What is true on a phone instead. */ phone?: string }

const BAR = ".phone-bar button:nth-of-type"

export const CARDS: readonly Card[] = [
  { title: "Home", says: "What waits for you comes first. Everything else on this page goes on without you.", side: "right", at: [".rail-pages [data-row]", `${BAR}(1)`] },
  { title: "A goal", says: "Each goal has a list of promises. A mark says which ones were tried and hold.", side: "right", at: ['.rail-group[aria-label="Goals"] [role="listitem"] [data-row]', '.rail-group[aria-label="Goals"] .rail-group-head', '.rail-small [aria-label="Goals"]', `${BAR}(2)`] },
  { title: "Messages", says: "Write as you would to people. Quin leads the work and answers here, and everybody reads what stands in a channel.", side: "right", at: ['.rail-group[aria-label="Messages"] .rail-group-head', '.rail-small [aria-label="Messages"]', `${BAR}(3)`] },
  { title: "Find or do anything", says: "One box for every goal, person, setting and action. What you can press somewhere you also find here.", side: "below", at: [".top-find", '.phone-head [aria-label="Find or do anything"]'] },
  { title: "Arrange", says: "Put pages beside each other. Each goal remembers how you left it.", side: "below", at: [".top-arrange"] },
  { title: "The flag", says: "When this app itself is not right, press the flag. You see every word before anything goes out.", phone: "When this app itself is not right, say so: “Report a problem with Daychain” stands under More.", side: "above", at: ['.rail [aria-label="Report a problem"]', `${BAR}(5)`] },
]

type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">

/** The thing of a card, when it is there and can be seen. */
export function thingOf({ at }: Card): Element | null {
  for (const find of at) {
    const found = document.querySelector(find)
    const box = found?.getBoundingClientRect()
    if (box && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight) return found
  }
  return null
}

const GAP = 12
const EDGE = 8

/** Beside the thing, inside the window, and never over the thing itself. */
export function placeOf(thing: Rect, card: { width: number; height: number }, side: Side, room: { width: number; height: number }): { left: number; top: number } {
  const sides: Record<Side, { left: number; top: number }> = {
    right: { left: thing.right + GAP, top: thing.top - GAP },
    below: { left: thing.left, top: thing.bottom + GAP },
    above: { left: thing.left, top: thing.top - GAP - card.height },
  }
  const fits = ({ left, top }: { left: number; top: number }, which: Side): boolean => (which === "right" ? left + card.width <= room.width - EDGE : which === "below" ? top + card.height <= room.height - EDGE : top >= EDGE)
  const best = [side, "below", "above", "right"].find((each) => fits(sides[each as Side], each as Side)) as Side | undefined
  const { left, top } = sides[best ?? side]
  return { left: Math.round(Math.max(EDGE, Math.min(left, room.width - EDGE - card.width))), top: Math.round(Math.max(EDGE, Math.min(top, room.height - EDGE - card.height))) }
}
