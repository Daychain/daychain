import { useState } from "react"
import { dayLabel, useNow } from "../format"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import type { Begin, Copy } from "./running"

type Props = { copy: Copy; off: string | undefined; onBegin: (begin: Begin) => void }

/** The day as the field has it: "2026-12-29". */
const DAY = /^\d{4}-\d{2}-\d{2}$/
const noon = (day: string): number => new Date(`${day}T12:00:00`).getTime()

/** With what the copy begins: empty or with samples, today or on another day. Only what the factory offers for this product. */
export function State({ copy, off, onBegin }: Props) {
  const now = useNow()
  const [start, setStart] = useState(copy.start ?? copy.starts[0]?.id ?? "")
  const [day, setDay] = useState(copy.day ?? "")
  if (!copy.starts.length && !copy.days) return null
  const other = start !== (copy.start ?? copy.starts[0]?.id ?? "") || day !== (copy.day ?? "")
  const wrong = day !== "" && !DAY.test(day)
  return (
    <section className="try-part">
      <h3>What is in it</h3>
      {copy.starts.length > 1 ? <Segments label="With what it begins" of={copy.starts} value={start} onChoose={setStart} /> : null}
      {copy.days ? (
        <label className="try-day">
          <span>The day in it. Empty: today</span>
          <input type="date" className="field" value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
      ) : null}
      {copy.day && !other ? <p className="try-quiet">In this copy it is {dayLabel(noon(copy.day), now)}.</p> : null}
      {other ? (
        <>
          <Button off={wrong ? "This is not a day" : off} onPress={() => onBegin({ ...(start ? { start } : {}), ...(day ? { day } : {}) })}>
            Start it again like this
          </Button>
          <p className="try-quiet">What you did in the copy until now is gone then.</p>
        </>
      ) : null}
    </section>
  )
}
