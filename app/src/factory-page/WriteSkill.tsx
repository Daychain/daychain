// Writing a skill, or changing one of one's own. What it is about and when it helps comes first, because agents see only that
// until they open it.

import { useState } from "react"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Fold } from "../ui/Facts"
import { Window } from "../ui/Window"
import { Area } from "./Area"
import type { Form } from "./asked"
import { openSheet } from "./asked"
import { Differs } from "./Differs"
import { textOf, usePart } from "./part"
import { useSkills } from "./read"
import { Seats } from "./Seats"
import { useShape } from "./shape"
import { fileName, plain } from "./way"

type Props = { of: Extract<Form, { is: "skill" }>; onClose: () => void }

/** The same file with other words in it. What stands at its top besides `description` stays as it was. */
export function rewritten(file: string, when: string, says: string): string {
  const top = /^---\n([\s\S]*?)\n---\n?/.exec(file)?.[1] ?? ""
  // The description can go over several lines, each of which begins with a space.
  const others = top.replace(/^description:.*(?:\n[ \t]+.*)*\n?/m, "").trimEnd()
  return `---\n${others ? `${others}\n` : ""}description: ${JSON.stringify(when.replace(/\s+/g, " ").trim())}\n---\n${says.trim()}\n`
}

export function WriteSkill({ of, onClose }: Props) {
  const { project } = useAround()
  const [title, setTitle] = useState(of.title)
  const [when, setWhen] = useState(of.when)
  const [says, setSays] = useState(of.says)
  const [roles, setRoles] = useState<readonly string[]>([])
  const skills = useSkills()
  const create = useShape("parts.create")
  const change = useShape("parts.change")
  const part = usePart("skill", of.key ?? "")
  const name = of.key ?? fileName(title)
  const input = { ...(project ? { project: project.id } : {}), kind: "skill" as const, name }
  const shape = of.key ? change : create
  const same = of.key && when.trim() === of.when.trim() && says.trim() === of.says.trim()
  const off = !name ? "It needs a name, with letters from a to z."
    : !of.key && skills.some(({ key }) => key === name) ? "There is one with this name already."
    : !when.trim() ? "Say when it helps. Until somebody opens it, that is all they see."
    : !says.trim() ? "It has to say something."
    : same ? "Nothing is different yet."
    : of.key && !part?.data ? "Its text is not here yet."
    : shape.off
  const look = (): void => {
    if (!of.key) return void create.look({ ...input, about: when.trim(), says: says.trim(), ...(roles.length ? { roles: [...roles] } : {}) })
    // The version goes along, so that a change by somebody else in between is noticed and not written over.
    if (part?.data) void change.look({ ...input, text: rewritten(textOf(part.data), when, says) }, part.data.version)
  }
  const edit = <T,>(set: (value: T) => void) => (value: T): void => (shape.is === "idle" ? undefined : shape.drop(), set(value))
  const done = (): void => {
    say(of.key ? "Changed. It counts from the next task on" : "The team knows it from the next task on")
    onClose()
    openSheet({ is: "skill", key: name })
  }
  const shows = shape.is === "shown" || shape.now.is === "asks"
  return (
    <Window
      open
      onClose={onClose}
      title={of.key ? `Change “${plain(of.key)}”` : "Write a skill"}
      foot={
        shows ? undefined : (
          <Buttons>
            <Button kind="main" busy={shape.is === "looking"} off={off} onPress={look}>
              Show me what changes
            </Button>
            <Button kind="bare" onPress={onClose}>
              Never mind
            </Button>
          </Buttons>
        )
      }
    >
      <div className="how-form">
        {shows ? (
          <Differs<"parts.create" | "parts.change"> of={shape as typeof create} yes={of.key ? "Change it" : "Teach it"} says="a skill" onNever={shape.drop} onDone={done} />
        ) : (
          <>
            {of.key ? null : <Field label="What is it called?" value={title} onChange={edit(setTitle)} example="Mails to customers" first />}
            <Area name="When does it help?" value={when} onChange={edit(setWhen)} rows={2} placeholder="How we write to customers. Use it when you write a mail." says="Until somebody opens it, this is all they see of it." />
            <Area name="What does it say?" value={says} onChange={edit(setSays)} rows={8} placeholder="How it is done here, step by step, as you would tell somebody new." says="No keys and no passwords. Everybody on the project can read it." />
            {of.key ? null : (
              <Fold name="Who gets it">
                <p>Everybody who makes something, when you say nothing here. Those who judge the work get it only when you name them, and that needs your yes.</p>
                <Seats chosen={roles} onChange={edit(setRoles)} />
              </Fold>
            )}
            {shape.is === "looking" ? null : <Differs<"parts.create" | "parts.change"> of={shape as typeof create} yes="" says="" onNever={shape.drop} onDone={done} />}
          </>
        )}
      </div>
    </Window>
  )
}
