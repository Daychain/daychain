import { useState } from "react"
import type { Id } from "@protocol"
import { useCanSoon } from "./soon"
import type { TaskNow } from "./Head"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { tidy } from "../goal/words"
import type { State } from "../states"

/** Two tries of the same task, by their numbers, and what a person calls them. */
export type Two = { one: number; other: number; says: string }

const NTH = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"]
const nth = (i: number): string => NTH[i] ?? `Number ${i + 1}`
const MAKES = new Set(["coder", "senior", "code"])
const ENDS: Record<string, { state: State; says: string }> = {
  running: { state: "working", says: "Being made now" },
  accepted: { state: "done", says: "Handed over" },
  rejected: { state: "wrong", says: "Sent back" },
  infra: { state: "stuck", says: "Broke off, for a reason that has nothing to do with it" },
  stopped: { state: "canceled", says: "Stopped" },
}

type Attempt = NonNullable<TaskNow>["attempts"][number]
/** The tries of whoever makes it, the first one first. What readers and testers did in between are no tries. */
export const triesOf = (attempts: readonly Attempt[]): Attempt[] => attempts.filter((each) => MAKES.has(each.step)).sort((a, b) => a.id - b.id)

/** How often it was made, and why again. Two of them can be laid beside each other. */
export function Tries({ project, task, onCompare }: { project: Id; task: TaskNow; onCompare: (two: Two) => void }) {
  const tries = triesOf(task?.attempts ?? [])
  const can = useCanSoon("attempts.compare", project)
  const [picked, setPicked] = useState<readonly number[]>([])
  if (tries.length < 2) return null
  const done = tries.filter((each) => each.outcome !== "running")
  const two = picked.length === 2 ? [...picked].sort((a, b) => a - b) : done.slice(-2).map((each) => each.id)
  const turn = (id: number) => setPicked((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id].slice(-2)))
  const name = (id: number) => nth(tries.findIndex((each) => each.id === id))
  const compare = can === "yes" && two.length === 2
  return (
    <Section title={`It took ${tries.length} tries`} says={compare && done.length > 2 ? "Tick two to see what is different between them" : undefined}>
      <RowList label="The tries">
        {tries.map((each, i) => {
          const ends = ENDS[each.outcome]!
          // What is wrong with a try was said by whoever read it next.
          const why = each.outcome === "accepted" ? task?.attempts.find((one) => one.id > each.id && one.id < (tries[i + 1]?.id ?? Infinity) && one.outcome === "rejected")?.detail : ""
          return (
            <Row
              key={each.id}
              lead={<StateMark of={why ? "wrong" : ends.state} />}
              title={`${nth(i)} try`}
              says={why ? `Sent back. ${tidy(why, new Map())}` : each.detail ? tidy(each.detail, new Map()) : ends.says}
              end={<When at={each.ended ?? each.started} />}
              act={
                compare && done.length > 2 && each.outcome !== "running" ? (
                  <label className="review-pick">
                    <input type="checkbox" checked={two.includes(each.id)} onChange={() => turn(each.id)} aria-label={`Compare the ${nth(i).toLowerCase()} try`} />
                  </label>
                ) : undefined
              }
            />
          )
        })}
      </RowList>
      {compare ? (
        <div className="buttons">
          <Button onPress={() => onCompare({ one: two[0]!, other: two[1]!, says: `${name(two[0]!)} and ${name(two[1]!).toLowerCase()} try` })}>
            {`What is different between the ${name(two[0]!).toLowerCase()} and the ${name(two[1]!).toLowerCase()}`}
          </Button>
        </div>
      ) : null}
    </Section>
  )
}
