// What a colleague is told, to be read as it is, and what somebody here adds to it. The words of Daychain stay as they are, so
// that they still get better with every update.

import { useState } from "react"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Markdown } from "../ui/Markdown"
import { Section } from "../ui/Page"
import { Area } from "./Area"
import { Differs } from "./Differs"
import { textOf, usePart } from "./part"
import { apart, type Worker } from "./read"
import { useShape } from "./shape"

const NO_TASKS = (): boolean => false
/** So much of a text stands open. */
const FEW_LINES = 6, FEW_LETTERS = 700

/** A long text, of which the beginning shows until somebody wants all of it. */
export function Text({ of, label }: { of: string; label: string }) {
  const [all, setAll] = useState(false)
  const long = of.trim().split("\n").filter(Boolean).length > FEW_LINES || of.length > FEW_LETTERS
  return (
    <div className="how-text">
      <div className="how-words" data-cut={(long && !all) || undefined} role="group" aria-label={label}>
        <Markdown text={of} hasTask={NO_TASKS} />
      </div>
      {long ? (
        <Button kind="link" pressed={all} onPress={() => setAll(!all)}>
          {all ? "Less" : "Read all of it"}
        </Button>
      ) : null}
    </div>
  )
}

export function Told({ of }: { of: Worker }) {
  const { project, told } = useAround()
  const key = `workers/${of.key}/instructions`
  const it = told.get(key)
  const part = usePart("worker", of.key)
  const file = part?.data
  const shape = useShape("settings.set")
  const reset = useShape("settings.reset")
  const [words, setWords] = useState<string | null>(null)
  if (typeof it?.value !== "string") return null
  const { theirs, yours } = apart(it.value, file?.from === "factory" ? textOf(file) : null)
  const input = project ? { project: project.id } : {}
  const may = shape.drawn && !it.locked && shape.now.is !== "asks"
  // The two texts come as one. Only the file says where the words of somebody here begin, and without it they would be written over.
  const mixed = !file && (it.from === "factory" || it.from === "project")
  const writes = words !== null && shape.is !== "shown" && shape.now.is !== "asks"
  return (
    <Section title="What they are told">
      {theirs ? <Text of={theirs} label={`What the ${of.title.toLowerCase()} is told`} /> : null}
      {mixed && part?.is !== "loading" ? <p className="how-says">Which of these words were added here cannot be seen now. So nobody can change them until it can.</p> : null}
      {yours && !writes ? (
        <blockquote className="how-yours">
          <p className="how-quiet">{theirs ? "And added here:" : "Said here:"}</p>
          <Text of={yours} label="What was added here" />
        </blockquote>
      ) : null}
      {writes ? (
        <>
          <Area name={theirs ? "What you say to them as well" : "What you say to them"} value={words} onChange={setWords} says="It is added to what Daychain tells them. It cannot switch off a check, and gives them no more rights." placeholder="For example: Say in one sentence what you did, before you say how." first />
          <Buttons>
            <Button busy={shape.is === "looking"} off={!words.trim() ? "Something has to stand there." : words.trim() === yours ? "That is what they are told now." : shape.off} onPress={() => void shape.look({ ...input, key, value: words.trim() })}>
              Show me what changes
            </Button>
            <Button kind="bare" onPress={() => (shape.drop(), setWords(null))}>
              Never mind
            </Button>
          </Buttons>
        </>
      ) : null}
      {shape.is === "looking" ? null : <Differs of={shape} yes="Tell them" says="what a colleague is told" onNever={shape.drop} onDone={() => (setWords(null), say("Whoever starts from now on is told that too"))} />}
      <Differs of={reset} yes="Take it out" says="taking out what was added" onNever={reset.drop} onDone={() => say("They are told what Daychain says, and nothing else")} />
      {words === null && may && !mixed && reset.is === "idle" && reset.now.is !== "asks" ? (
        <Buttons>
          <Button onPress={() => setWords(yours)}>{yours ? "Change what was added…" : "Say something more to them…"}</Button>
          {yours && theirs && reset.drawn ? (
            <Button kind="bare" off={reset.off} onPress={() => void reset.look({ ...input, key })}>
              Take it out again…
            </Button>
          ) : null}
        </Buttons>
      ) : null}
    </Section>
  )
}
