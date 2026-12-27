// What the colleagues of one kind are called, and how each of them sounds. A name is only a name, and a voice is only a voice:
// neither changes what somebody may do or how well the work is checked.

import { IconPlus, IconX } from "@tabler/icons-react"
import { useState } from "react"
import type { Input } from "../../../api/operations"
import { After } from "../connect/After"
import { useDo } from "../connect/use"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons, IconButton } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Area } from "./Area"
import { Differs } from "./Differs"
import type { Voice, Worker } from "./read"
import { useFresh, useShape } from "./shape"

type Row = { was: string | null; name: string; is: string }

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()
/** The voice of everybody who has none of their own. The factory keeps it among the names. */
const OTHERS = "others"
/** What the two settings are after the fields were changed. A voice goes along with a name that was changed. `others`: how the rest sounds. */
export function writtenOf(rows: readonly Row[], voices: Readonly<Record<string, Voice>>, others = ""): { names: string[]; voices: Record<string, Voice> } {
  const kept = rows.map((row) => ({ ...row, name: row.name.trim(), is: oneLine(row.is) })).filter(({ name }) => name)
  // Names that nobody has any more keep no voice, or the factory complains about it.
  return {
    names: kept.map(({ name }) => name),
    voices: Object.fromEntries([...kept, { was: OTHERS, name: OTHERS, is: oneLine(others) }].flatMap(({ was, name, is }) => (is ? [[name, { is, sounds: (was !== null && voices[was]?.is === is ? voices[was]!.sounds : []) }]] : []))),
  }
}
/** Two of one name could not be told apart, and nobody could write to the one that is meant. */
export function wrongIn(rows: readonly Row[], others: readonly string[]): string | null {
  const names = rows.map(({ name }) => name.trim()).filter(Boolean)
  if (!names.length) return "At least one name has to stand there."
  const twice = names.find((name, i) => names.findIndex((each) => each.toLowerCase() === name.toLowerCase()) !== i)
  if (twice) return `${twice} stands there twice.`
  if (names.some((name) => name.toLowerCase() === OTHERS)) return "“Others” is no name. The factory means everybody else by it."
  const taken = names.find((name) => others.some((other) => other.toLowerCase() === name.toLowerCase()))
  return taken ? `Somebody else in the team is called ${taken} already.` : null
}

export function Names({ of, team }: { of: Worker; team: readonly string[] }) {
  const { project, told } = useAround()
  const names = useShape("settings.set")
  const voices = useDo("settings.set", project?.id)
  const fresh = useFresh()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [others, setOthers] = useState("")
  const start = (): Row[] => (of.names.length ? of.names : of.seats.map(({ name }) => name)).map((name) => ({ was: name, name, is: of.voices[name]?.is ?? "" }))
  const all = rows ?? start()
  const key = (what: "names" | "voices") => `workers/${of.key}/${what}`
  const may = names.drawn && !told.get(key("names"))?.locked
  const wanted = rows ? writtenOf(rows, of.voices, others) : null
  const sameNames = wanted !== null && JSON.stringify(wanted.names) === JSON.stringify(of.names)
  const sameVoices = wanted !== null && [...wanted.names, OTHERS].every((name) => wanted.voices[name]?.is === of.voices[name]?.is)
  const input = (what: "names" | "voices", value: Input<"settings.set">["value"]): Input<"settings.set"> => ({ ...(project ? { project: project.id } : {}), key: key(what), value })
  const done = (): void => {
    setRows(null)
    names.drop()
    say("Whoever starts from now on is called like this")
  }
  /** The names first, because a voice belongs to one of them. Then the voices, without a second question. */
  const rest = async (): Promise<void> => {
    if (!wanted || sameVoices) return done()
    const end = await voices.send(input("voices", wanted.voices), { says: "how they sound" })
    fresh()
    if (end.is === "done") done()
  }
  const asks = names.now.is === "asks" || voices.now.is === "asks"
  if (!all.length && !may) return null
  const set = (i: number, over: Partial<Row>) => (names.drop(), setRows(all.map((row, j) => (i === j ? { ...row, ...over } : row))))
  return (
    <Section title="What they are called, and how they sound">
      {names.is === "shown" || asks ? null : rows ? (
        <ul className="how-names-edit">
          {rows.map((row, i) => (
            <li key={i}>
              <Field label="Name" value={row.name} onChange={(name) => set(i, { name })} first={i === 0} />
              <Area name={`How ${row.name.trim() || "they"} sound${row.name.trim() ? "s" : ""}`} value={row.is} rows={1} placeholder="Like everybody else" onChange={(is) => set(i, { is })} />
              <IconButton icon={IconX} label={`Take ${row.name || "this line"} out`} off={rows.length < 2 ? "One name has to stay." : undefined} onPress={() => (names.drop(), setRows(rows.filter((_, j) => i !== j)))} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="how-people">
          {all.map(({ name, is }, i) => (
            <li key={name}>
              <AgentFace id={of.seats.find((seat) => seat.name === name)?.id ?? `${of.role}-${i + 1}`} name={name} size="s" quiet />
              <span>
                <b>{name}</b> {is}
              </span>
            </li>
          ))}
          {of.voices[OTHERS] && all.some(({ is }) => !is) ? (
            <li className="how-rest">
              <span>
                <b>{all.every(({ is }) => !is) ? "Everybody" : "Everybody else"}</b> {of.voices[OTHERS].is}
              </span>
            </li>
          ) : null}
        </ul>
      )}
      {rows && names.is !== "shown" && !asks ? (
        <>
          <Button kind="bare" icon={IconPlus} onPress={() => setRows([...rows, { was: null, name: "", is: "" }])}>
            One more name
          </Button>
          <Area name="How everybody else sounds" value={others} rows={2} placeholder="As it came with Daychain" onChange={(is) => (names.drop(), setOthers(is))} />
          <p className="how-says">It only changes how they write. Whoever judges the work always writes plainly. A voice that came with Daychain comes back when you leave its line empty.</p>
          <Buttons>
            <Button
              busy={names.is === "looking" || voices.busy}
              off={wrongIn(rows, team) ?? (sameNames && sameVoices ? "Nothing is different yet." : names.off)}
              onPress={() => void names.look(sameNames ? input("voices", wanted!.voices) : input("names", wanted!.names))}
            >
              Show me what changes
            </Button>
            <Button kind="bare" onPress={() => (names.drop(), setRows(null))}>
              Never mind
            </Button>
          </Buttons>
        </>
      ) : null}
      {names.is === "looking" ? null : <Differs of={names} yes="Call them that" says="the names of colleagues" onNever={names.drop} onDone={() => void (sameNames ? done() : rest())} />}
      <After of={voices} still="The names are changed. How they sound is not." />
      {!rows && may ? (
        <Buttons>
          <Button off={names.off} onPress={() => (setRows(start()), setOthers(of.voices[OTHERS]?.is ?? ""))}>
            Change names and voices…
          </Button>
        </Buttons>
      ) : null}
    </Section>
  )
}
