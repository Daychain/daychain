// The picture in large, to look at and to cover. What is not the app's own is covered already. A press uncovers a line or
// covers it again, and a frame that is drawn covers what is in it.

import { useState, type KeyboardEvent, type PointerEvent } from "react"
import { Button, Buttons } from "../ui/Button"
import { within, type Box, type Look } from "./look"
import { barOf, isCovered, type Covers } from "./paint"
import { coveredIn, Shot } from "./Shot"

const STEP = 24
/** Shorter than this was a press and not a frame. */
const SMALL = 6

const meets = (a: Box, b: Box): boolean => {
  const { w, h } = within(a, b)
  return w > 0 && h > 0
}
const between = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
const STAYS = "This stays covered. Somebody typed it there, it looks like a key, or it is a picture."

type Props = { look: Look; covers: Covers; page: string; onChange: (covers: Covers) => void }

export function Cover({ look, covers, page, onChange }: Props) {
  const [frame, setFrame] = useState<Box | null>(null)
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null)
  const [past, setPast] = useState<Covers[]>([])
  const [says, setSays] = useState("")

  const all: Box = { x: 0, y: 0, w: look.wide, h: look.high }
  const go = (next: Covers, what: string): void => {
    setPast([...past, covers])
    setSays(what)
    onChange(next)
  }
  const cover = (box: Box): void => go({ ...covers, over: [...covers.over, within(box, all)] }, "Covered.")
  /** The lines in a frame, or under a press. A bar is low, so a press counts for the whole height of its line. */
  const linesIn = (box: Box): number[] => look.marks.flatMap((mark, i) => (mark.is === "words" && !mark.safe && meets(mark.at.h > 24 ? barOf(mark) : within(mark.at, mark.clip), box) ? [i] : []))
  function uncover(box: Box): void {
    const mine = covers.over.findLastIndex((each) => meets(each, box))
    if (mine >= 0) return go({ ...covers, over: covers.over.filter((_, i) => i !== mine) }, "Your cover is gone.")
    const lines = linesIn(box)
    const can = lines.filter((i) => isCovered(look.marks[i]!, i, { ...covers, shown: new Set() }) && !(look.marks[i] as { never?: boolean }).never)
    if (!can.length) return setSays(lines.length || look.marks.some((mark) => mark.is === "picture" && meets(within(mark.at, mark.clip), box)) ? STAYS : "Nothing is covered there. Draw a frame over what nobody shall see.")
    const shown = new Set(covers.shown)
    const back = can.every((i) => shown.has(i))
    for (const i of can) back ? shown.delete(i) : shown.add(i)
    go({ ...covers, shown }, back ? "Covered again." : "Uncovered. It can be read in the picture now.")
  }

  const at = (event: PointerEvent<HTMLElement>): { x: number; y: number } => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    return { x: ((event.clientX - left) / width) * look.wide, y: ((event.clientY - top) / height) * look.high }
  }
  const release = (event: PointerEvent<HTMLElement>): void => {
    if (!from) return
    const to = at(event)
    const box = between(from, to)
    setFrom(null)
    setFrame(null)
    if (box.w > SMALL && box.h > SMALL) cover(box)
    else uncover({ x: to.x - 1, y: to.y - 1, w: 2, h: 2 })
  }
  const press = (event: KeyboardEvent): void => {
    const now = frame ?? { x: look.wide / 2 - 80, y: look.high / 2 - 24, w: 160, h: 48 }
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0]
    if (x || y) {
      const next = event.shiftKey ? { ...now, w: Math.max(STEP, now.w + x! * STEP), h: Math.max(STEP, now.h + y! * STEP) } : { ...now, x: now.x + x! * STEP, y: now.y + y! * STEP }
      setFrame({ ...next, x: Math.min(Math.max(0, next.x), look.wide - STEP), y: Math.min(Math.max(0, next.y), look.high - STEP) })
    } else if (event.key === "Enter") cover(now)
    else if (event.key.toLowerCase() === "u") uncover(now)
    else return
    event.preventDefault()
  }

  const place = frame && { left: `${(frame.x / look.wide) * 100}%`, top: `${(frame.y / look.high) * 100}%`, width: `${(frame.w / look.wide) * 100}%`, height: `${(frame.h / look.high) * 100}%` }
  const covered = coveredIn(look, covers)
  const mine = [covers.shown.size ? `uncovered ${covers.shown.size}` : "", covers.over.length ? `covered ${covers.over.length} ${covers.over.length === 1 ? "place" : "places"} yourself` : ""].filter(Boolean).join(" and ")
  return (
    <div className="report-cover">
      <p id="report-how">Names, texts and pictures of yours are covered already. Draw a frame over what else nobody shall see. A press on a covered line shows it, and one more covers it again.</p>
      <div className="report-large">
        <div
          className="report-draws"
          role="application"
          aria-label="The picture. The arrow keys move a frame, and with Shift they make it larger. Enter covers what is in it, and U uncovers it."
          tabIndex={0}
          data-first=""
          onKeyDown={press}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            setFrom(at(event))
          }}
          onPointerMove={(event) => from && setFrame(between(from, at(event)))}
          onPointerUp={release}
          onPointerCancel={() => (setFrom(null), setFrame(null))}
        >
          <Shot look={look} covers={covers} page={page} />
          {place ? <span className="report-frame" style={place} /> : null}
        </div>
      </div>
      <p className="report-quiet" role="status">
        {says ? `${says} ` : ""}
        {covered} {covered === 1 ? "line is" : "lines are"} covered.{mine ? ` You ${mine}.` : ""} What is covered is not in the file at all.
      </p>
      <Buttons>
        <Button off={past.length ? undefined : "You have not changed anything yet."} onPress={() => (onChange(past.at(-1)!), setPast(past.slice(0, -1)), setSays("Taken back."))}>
          Take back the last one
        </Button>
        <Button onPress={() => cover(all)}>Cover everything</Button>
      </Buttons>
    </div>
  )
}
