import { useState } from "react"
import { copy } from "../actions"
import { pinGoal } from "../goals"
import { Button, Buttons } from "../ui/Button"
import { Window } from "../ui/Window"
import { SAY, howMany } from "../words"
import { asText, type Entry } from "./entries"
import { canAll, doAll } from "./do"
import type { Kept } from "./kept"

/** What can be done with all the lines that somebody chose. Only what each of their factories can do has a button. */
export function Chosen({ of, entries, onAll, onNone }: { of: Kept["of"]; entries: readonly Entry[]; onAll: () => void; onNone: () => void }) {
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(false)
  const word = of === "goals" ? "goal" : "task"
  const many = howMany(entries.length, word)
  const [it, They, does] = entries.length === 1 ? ["it", "It", "does"] : ["them", "They", "do"]
  const are = (count: number, what: string): string => `${howMany(count, word)} ${count === 1 ? "is" : "are"} ${what}`

  const run = async (work: Promise<void>): Promise<void> => {
    setBusy(true)
    await work
    setBusy(false)
    onNone()
  }
  const task = (entry: Entry) => ({ project: entry.project.id, task: entry.id })
  const waits = entries.every(({ state }) => state === "todo" || state === "blocked")
  const open = entries.every(({ state }) => state !== "done" && state !== "canceled")

  return (
    <div className="work-chosen" role="toolbar" aria-label={`With the selected ${of}`}>
      <b role="status">{many}</b>
      {of === "goals" ? (
        <>
          <Button onPress={() => (entries.forEach(({ key }) => pinGoal(key, true)), onNone())} tip={`${They} ${entries.length === 1 ? "stands" : "stand"} first in the column at the left`}>
            Keep in the column
          </Button>
          {open && canAll("goals.cancel", entries) ? <Button onPress={() => setAsked(true)}>Stop {it}…</Button> : null}
        </>
      ) : (
        <>
          {/* Backwards, so that the first of them is the first in the end. */}
          {waits && canAll("tasks.move", entries) ? <Button busy={busy} onPress={() => void run(doAll("tasks.move", [...entries].reverse(), (entry) => ({ ...task(entry), position: 0 }), "the new order", (count) => `${are(count, "done first now")}.`))}>Do {it} first</Button> : null}
          {entries.every(({ state }) => state === "stuck") && canAll("tasks.retry", entries) ? <Button busy={busy} onPress={() => void run(doAll("tasks.retry", entries, (entry) => task(entry), "your wish to try it again", (count) => `${are(count, "tried again")}.`))}>Try {it} again</Button> : null}
          {open && canAll("tasks.cancel", entries) ? <Button onPress={() => setAsked(true)}>Leave {it} out…</Button> : null}
        </>
      )}
      <Button onPress={() => void copy(asText(entries), "The list")}>Copy as text</Button>
      <span className="work-space" />
      <Button kind="link" onPress={onAll}>
        Select all
      </Button>
      <Button kind="link" onPress={onNone}>
        Select none
      </Button>
      <Window
        open={asked}
        onClose={() => setAsked(false)}
        title={of === "goals" ? `Stop ${many}?` : `Leave ${many} out?`}
        foot={
          <Buttons>
            <Button
              kind="main"
              busy={busy}
              onPress={() => {
                setAsked(false)
                void run(
                  of === "goals"
                    ? doAll("goals.cancel", entries, (entry) => ({ project: entry.project.id, goal: entry.id }), "your answer", (count) => `${are(count, "stopped")}.`)
                    : doAll("tasks.cancel", entries, task, "your answer", (count) => `${are(count, "left out")}.`),
                )
              }}
            >
              {of === "goals" ? `Stop ${it}` : `Leave ${it} out`}
            </Button>
            <Button kind="bare" onPress={() => setAsked(false)}>
              {SAY.neverMind}
            </Button>
          </Buttons>
        }
      >
        <ul className="work-names">
          {entries.slice(0, 8).map(({ key, title }) => (
            <li key={key}>{title}</li>
          ))}
          {entries.length > 8 ? <li>and {entries.length - 8} more</li> : null}
        </ul>
        <p>{of === "goals" ? `What is finished in ${it} stays, and the rest is put aside.` : `What was made for ${it} so far is not used.`} {They} {does} not come back by {entries.length === 1 ? "itself" : "themselves"}.</p>
      </Window>
    </div>
  )
}
