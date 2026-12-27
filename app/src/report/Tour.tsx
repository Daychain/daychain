// "Show me around": six cards beside the things they explain. The page under them can be used. Whoever has enough leaves, and
// goes on from the same card another time.

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { settleFocus } from "../focus"
import { useStore } from "../store"
import { say, toggleRail, ui, viewport } from "../ui"
import { Button } from "../ui/Button"
import { CARDS, placeOf, thingOf } from "./cards"
import { endTour, goTo, hide, over } from "./state"
import "../styles/report.css"

/** What it points at can move, or come a moment later. */
const LOOK_EVERY = 300

type Place = { card: { left: number; top: number }; ring: { left: number; top: number; width: number; height: number } }

export function Tour() {
  const at = useStore(over, (state) => state.card)
  const box = useRef<HTMLDivElement | null>(null)
  const [there, setThere] = useState(() => CARDS.filter(thingOf))
  const [place, setPlace] = useState<Place | null>(null)

  useEffect(() => {
    // Most of it stands in the column.
    if (viewport() === "wide" && !ui.get().railOpen) toggleRail()
  }, [])

  const found = CARDS[at]
  // The card where it was left can be about something that this window has not.
  const card = found && there.includes(found) ? found : (there.find((each) => CARDS.indexOf(each) > at) ?? there.at(-1))
  const step = card ? there.indexOf(card) : 0
  const next = there[step + 1]

  useLayoutEffect(() => {
    const look = (): void => {
      setThere((before) => {
        const now = CARDS.filter(thingOf)
        return now.length === before.length && now.every((each, i) => each === before[i]) ? before : now
      })
      const thing = card && thingOf(card)?.getBoundingClientRect()
      const own = box.current?.getBoundingClientRect()
      if (!card || !thing || !own) return
      const next: Place = { card: placeOf(thing, own, card.side, { width: window.innerWidth, height: window.innerHeight }), ring: { left: thing.left - 3, top: thing.top - 3, width: thing.width + 6, height: thing.height + 6 } }
      setPlace((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next))
    }
    look()
    const timer = setInterval(look, LOOK_EVERY)
    window.addEventListener("resize", look)
    return () => {
      clearInterval(timer)
      window.removeEventListener("resize", look)
    }
  }, [card])

  useEffect(() => void box.current?.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true }), [card])
  useEffect(() => () => settleFocus(), [])

  const leave = (): void => {
    if (card) goTo(CARDS.indexOf(card))
    hide()
    say("“Show me around” goes on from here. You find it in the box at the top, and under Help")
  }
  if (!card) return null
  return (
    <>
      {place ? <span className="tour-ring" style={place.ring} aria-hidden="true" /> : null}
      <div
        ref={box}
        className="tour-card"
        role="dialog"
        aria-label={`Around the app: ${card.title}`}
        aria-describedby="tour-says"
        style={place ? place.card : { left: 0, top: 0, opacity: 0 }}
        onKeyDown={(event) => event.key === "Escape" && (event.stopPropagation(), leave())}
      >
        <p className="report-quiet">
          {step + 1} of {there.length}
        </p>
        <h2>{card.title}</h2>
        <p id="tour-says">{(viewport() === "phone" && card.phone) || card.says}</p>
        <div className="tour-acts">
          <Button kind="bare" onPress={leave}>
            Enough
          </Button>
          {step ? <Button kind="bare" onPress={() => goTo(CARDS.indexOf(there[step - 1]!))}>Back</Button> : null}
          <Button key={card.title} kind="main" first onPress={() => (next ? goTo(CARDS.indexOf(next)) : endTour())}>
            {next ? "Next" : "Done"}
          </Button>
        </div>
      </div>
    </>
  )
}
