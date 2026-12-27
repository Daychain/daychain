// Keeping a request, and using one: its blanks are filled in, and the words go into the field for a wish. Nothing is sent.

import { useState } from "react"
import { useCalls, wordsOf, type Said } from "../calls"
import { useName } from "../ask/name"
import { After } from "../connect/After"
import { useAll, useDo } from "../connect/use"
import { useFactory } from "../here"
import { useAround } from "../settings/around"
import { Wrong } from "../start/Shape"
import { own } from "../store"
import { say } from "../ui"
import { beginWish } from "../wish/begin"
import { copy } from "../actions"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { Area } from "./Area"
import type { Form } from "./asked"
import { asRead } from "./Requests"
import { plain } from "./way"

/** A person writes a blank as [day]. The factory keeps it as {{day}}, and takes only simple names. */
export const asKept = (text: string): string =>
  text.replace(/\[([^\][\n]{1,60})\]/g, (whole, name: string) => {
    const simple = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
    return simple ? `{{${simple}}}` : whole
  })

export function KeepRequest({ of, onClose }: { of: Extract<Form, { is: "request" }>; onClose: () => void }) {
  const { project } = useAround()
  const save = useDo("library.save", project?.id)
  const remove = useDo("library.remove", project?.id)
  const [title, setTitle] = useState(of.title)
  const [text, setText] = useState(asRead(of.text))
  const [sure, setSure] = useState(false)
  const blanks = [...new Set([...asKept(text).matchAll(/\{\{(.+?)\}\}/g)].map(([, name]) => plain(name!)))]
  const send = (): void => void save.send({ title: title.trim(), text: asKept(text.trim()), ...(of.id ? { id: of.id } : {}) }, { says: "a request you keep" }).then((end) => end.is === "done" && (say("It is kept"), onClose()))
  return (
    <Window
      open
      onClose={onClose}
      title={of.id ? "Change a request" : "Keep a request"}
      foot={
        <Buttons
          aside={
            of.id && remove.drawn ? (
              <Button kind="bare" busy={remove.busy} off={remove.off} onPress={() => (sure ? void remove.send({ id: of.id! }, { says: "taking a request away" }).then((end) => end.is === "done" && (say("It is taken away"), onClose())) : setSure(true))}>
                {sure ? "Yes, take it away" : "Take it away…"}
              </Button>
            ) : undefined
          }
        >
          <Button kind="main" busy={save.busy} off={!title.trim() ? "It needs a name." : !text.trim() ? "Something has to stand there." : save.off} onPress={send}>
            Keep it
          </Button>
          <Button kind="bare" onPress={onClose}>
            Never mind
          </Button>
        </Buttons>
      }
    >
      <div className="how-form">
        <Field label="What is it called?" value={title} onChange={setTitle} example="Weekly report" first />
        <Area name="The words" value={text} onChange={setText} rows={5} placeholder="Tell me what was finished for [project] since [day]." says={blanks.length ? `You are asked for: ${blanks.join(", ")}.` : "What is different each time stands in square brackets, for example [day]."} />
        <After of={save} still="It is not kept yet." />
        <After of={remove} still="It is still there." />
      </div>
    </Window>
  )
}

export function UseRequest({ id, onClose }: { id: string; onClose: () => void }) {
  const { project } = useAround()
  const calls = useCalls()
  const factory = useFactory()
  const name = useName()
  const { list } = useAll("library.list", {}, project?.id)
  const it = list.data?.items.find((each) => each.id === id)
  const [filled, setFilled] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<Said | null>(null)
  if (!it) return null
  const missing = it.blanks.filter((blank) => !filled[blank]?.trim())
  const words = it.text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, blank: string) => filled[blank]?.trim() || `[${blank}]`)
  // What somebody wrote there and did not send yet is worth more than this.
  const taken = !!own(factory.memory.drafts.get(), "wish/home")?.trim()
  /** The factory fills them in, because it alone knows every kind of blank. */
  const use = async (then: (text: string) => void): Promise<void> => {
    setBusy(true)
    setWhy(null)
    const answer = await calls.ask("library.use", { id, blanks: it.blanks.map((blank) => `${blank}=${filled[blank]!.trim()}`) })
    setBusy(false)
    if (answer.got !== "data") return setWhy(answer.got === "problem" ? wordsOf(answer.problem, name) : { what: "The factory does not answer.", now: "What you filled in is still here. Try it again in a moment." })
    onClose()
    then(answer.data.text)
  }
  const off = missing.length ? `Still to fill in: ${missing.map(plain).join(", ")}.` : undefined
  return (
    <Window
      open
      onClose={onClose}
      title={it.title}
      foot={
        <Buttons
          aside={
            <Button kind="bare" off={off ?? (busy ? "One moment." : undefined)} onPress={() => void use((text) => void copy(text, "The words"))}>
              Copy the words
            </Button>
          }
        >
          <Button kind="main" busy={busy} off={off ?? (taken ? "Something that you began stands in the field already. Send it or empty it first." : undefined)} onPress={() => void use(beginWish)}>
            Put it into the field
          </Button>
          <Button kind="bare" onPress={onClose}>
            Never mind
          </Button>
        </Buttons>
      }
    >
      <div className="how-form">
        {it.blanks.map((blank, i) => (
          <Field key={blank} label={plain(blank)} value={filled[blank] ?? ""} onChange={(value) => setFilled({ ...filled, [blank]: value })} first={i === 0} />
        ))}
        <blockquote className="how-yours">
          <p>{words}</p>
        </blockquote>
        <p className="how-says">It goes into the field where you say what you want. Nothing is sent before you press there.</p>
        {why ? <Wrong {...why} /> : null}
      </div>
    </Window>
  )
}
