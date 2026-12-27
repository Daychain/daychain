// "What should be different?" Words become a rule, a skill for one kind of work, or the way everybody speaks. What that
// changes is shown first. Nothing about the files of the factory has to be known for it.

import { useState } from "react"
import type { Input } from "../../../api/operations"
import { useDoingSoon } from "../change/soon"
import { useTabDraft } from "../remember"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices, type Choice } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { useFactory } from "../here"
import { openSheet, showPart } from "./asked"
import { Added, Differs } from "./Differs"
import { EVERYWHERE, noteOf, lengthOf } from "./notes"
import { useKept } from "./kept"
import { useShape } from "./shape"
import { fileName } from "./way"

type Holds = "always" | "kind" | "voice"

export function Different() {
  const { project } = useAround()
  const [words, setWords] = useTabDraft("how/different")
  const [open, setOpen] = useState(false)
  const box = useKept<HTMLDivElement>(open)
  // One that nobody can press is not drawn, and with none of them the whole part is not.
  const rule = useDoingSoon("memory.write", project?.id)
  const skill = useDoingSoon("parts.create", project?.id)
  const voice = useDoingSoon("settings.set", project?.id)
  if (!project || !(rule.drawn || skill.drawn || voice.drawn)) return null
  const said = words.trim()
  return (
    <Section title="What should be different?">
      <div ref={box}>
        {open && said ? (
          <Card key={said} words={said} may={{ always: rule.drawn, kind: skill.drawn, voice: voice.drawn }} onNever={() => setOpen(false)} onDone={() => (setOpen(false), setWords(""))} />
        ) : (
          <form
            className="how-say"
            onSubmit={(event) => {
              event.preventDefault()
              if (said) setOpen(true)
              else event.currentTarget.querySelector("input")?.focus()
            }}
          >
            <Field label="What should be different?" bare value={words} onChange={setWords} example="Say it in your own words: “Always show prices with tax”" says={lengthOf(words)} />
            <Button submit>Show me</Button>
          </form>
        )}
      </div>
    </Section>
  )
}

/** What the words will be. Each of the three is looked at by the factory before it is offered. */
function Card({ words, may, onNever, onDone }: { words: string; may: Record<Holds, boolean>; onNever: () => void; onDone: () => void }) {
  const factory = useFactory()
  const { project } = useAround()
  const input = { project: project!.id }
  const rule = useShape("memory.write"), skill = useShape("parts.create"), voice = useShape("settings.set")
  const of = { always: rule, kind: skill, voice }
  const [holds, setHolds] = useState<Holds | null>(null)
  const [when, setWhen] = useState("")
  const [name, setName] = useState("")
  const choose = (next: Holds): void => {
    if (next === holds) return
    Object.values(of).forEach(({ drop }) => drop())
    setHolds(next)
    if (next === "always") void rule.look({ ...input, kind: "decision", ...noteOf(words), scope: [EVERYWHERE], evidence: [] })
    if (next === "voice") void voice.look({ ...input, key: "manner", value: words })
  }
  const file = fileName(name)
  const asSkill: Input<"parts.create"> = { ...input, kind: "skill", name: file, about: when.trim(), says: words }
  const choices: Choice<Holds>[] = [
    { id: "always" as const, title: "Always", says: "A rule for all work. It goes along with every task." },
    {
      id: "kind" as const,
      title: "Only for one kind of work",
      says: "A page of advice. A colleague opens it when the work is about that.",
      inside:
        skill.is === "shown" || skill.now.is === "asks" ? null : (
          <div className="how-kind">
            <Field label="When does it hold?" value={when} onChange={(next) => (skill.drop(), setWhen(next))} example="When you write a mail to a customer" first />
            <Field label="What shall it be called?" value={name} onChange={(next) => (skill.drop(), setName(next))} example="Short mails" onEnter={() => when.trim() && file && void skill.look(asSkill)} />
            <Buttons>
              <Button busy={skill.is === "looking"} off={!when.trim() ? "Say when it holds." : !file ? "It needs a name, with letters from a to z." : skill.off} onPress={() => void skill.look(asSkill)}>
                Show me what changes
              </Button>
            </Buttons>
          </div>
        ),
    },
    { id: "voice" as const, title: "How everybody speaks", says: "The tone of all of them, in what they write to you and to each other." },
  ].filter(({ id }) => may[id])
  const took = (what: string): void => {
    say(what)
    onDone()
  }
  return (
    <div className="how-box">
      <p className="how-rule">“{words}”</p>
      <Choices label="When does it hold?" of={choices} value={holds} onChoose={(id) => choose(id as Holds)} off={Object.values(of).some(({ busy }) => busy)} />
      {holds === "always" ? (
        <Differs
          of={rule}
          yes="Use it"
          says="your rule"
          onNever={onNever}
          onDone={() => (took("It holds from the next task on"), showPart(factory, "rules"))}
          instead={
            <>
              <Added>Rule: {words}</Added>
              <p>Everybody who plans, tests and makes something is told with the next task. It gives nobody more rights. Those who judge the work do not hear it, so that nobody can talk them round.</p>
            </>
          }
        />
      ) : null}
      {holds === "kind" && skill.is !== "looking" ? <Differs of={skill} yes="Use it" says="your rule" onNever={onNever} above={<Added>{`${when.trim().replace(/[.:\s]+$/, "")}: ${words}`}</Added>} onDone={() => (took("It holds from the next task on"), showPart(factory, "rules"), openSheet({ is: "skill", key: file }))} /> : null}
      {holds === "voice" ? <Differs of={voice} yes="Use it" says="how everybody speaks" onNever={onNever} onDone={() => (took("They write like this from now on"), showPart(factory, "team"))} /> : null}
      {holds && of[holds].is === "shown" ? null : (
        <Buttons>
          <Button kind="bare" onPress={onNever}>
            Never mind
          </Button>
        </Buttons>
      )}
    </div>
  )
}
