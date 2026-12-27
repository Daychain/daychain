// One quiet card at the foot of the column, where nothing else stands: after an update that there is something new, and on a
// new device that somebody shows you around. Without free room there is no card, because it never covers work.

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { NEWS } from "./versions"
import { beginTour, seen, showNews, type Due } from "./state"
import "../styles/report.css"

const GAP = 12
const LOOK_EVERY = 1_000

type Room = { left: number; width: number; bottom: number }

/** The free end of the column, when a card of this height fits into it. */
function roomFor(height: number): Room | null {
  // The first pages lie over the whole app, the column too. Nothing stands on them.
  if (document.querySelector(".start-over")) return null
  const column = document.querySelector(".rail:not(.rail-small) .rail-scroll")
  const box = column?.getBoundingClientRect()
  if (!column || !box) return null
  const end = Math.max(box.top, ...[...column.children].map((child) => child.getBoundingClientRect().bottom))
  return box.bottom - end >= height + 2 * GAP ? { left: box.left, width: box.width, bottom: window.innerHeight - box.bottom } : null
}

export function Quiet({ due }: { due: Exclude<Due, null> }) {
  const card = useRef<HTMLElement | null>(null)
  const [room, setRoom] = useState<Room | null>(null)
  useLayoutEffect(() => {
    const look = (): void => {
      const next = roomFor(card.current?.offsetHeight ?? 0)
      setRoom((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next))
    }
    look()
    const timer = setInterval(look, LOOK_EVERY)
    window.addEventListener("resize", look)
    return () => {
      clearInterval(timer)
      window.removeEventListener("resize", look)
    }
  }, [])
  // Where the card finds no room, one passing line says it, once.
  const told = useRef(false)
  useEffect(() => {
    if (room || due !== "news") return
    const timer = setTimeout(() => {
      if (told.current) return
      told.current = true
      say("Daychain is new here. “What is new” stands under Help")
      seen(due)
    }, 6_000)
    return () => clearTimeout(timer)
  }, [room, due])

  return (
    <aside ref={card} className="quiet-card" aria-label={due === "news" ? "Something is new" : "New here"} style={room ? { left: room.left, width: room.width, bottom: room.bottom } : { visibility: "hidden" }}>
      <p>
        <b>{due === "news" ? `New in Daychain ${NEWS[0]!.version}` : "New here?"}</b> {due === "news" ? "What changed, in four lines." : "Short cards say what stands where. It takes a minute."}
      </p>
      <div className="tour-acts">
        <Button kind="bare" onPress={() => seen(due)}>
          Not now
        </Button>
        <Button onPress={due === "news" ? showNews : beginTour}>{due === "news" ? "Look" : "Show me around"}</Button>
      </div>
    </aside>
  )
}
