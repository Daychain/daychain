// Taking on another colleague: what for, what they are told, and which step they do from then on.

import { useMemo, useState } from "react"
import { useCan, useRead } from "../calls"
import { isThere } from "../connect/use"
import { useAround } from "../settings/around"
import { modelOf } from "../settings/shows"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { Area } from "./Area"
import { openSheet } from "./asked"
import { Differs } from "./Differs"
import { OneOf } from "./OneOf"
import { useStages, useWorkers } from "./read"
import { useShape } from "./shape"
import { fileName, seatOf, stageName } from "./way"

export function Hire({ onClose }: { onClose: () => void }) {
  const { project } = useAround()
  const shape = useShape("parts.create")
  const workers = useWorkers()
  // Two of the steps the factory does itself, so nobody can be put there.
  const stages = useStages().filter(({ stage }) => seatOf(stage) !== null)
  const can = useCan("routing.get", project?.id)
  const routing = useRead("routing.get", isThere(can) && project ? { project: project.id } : null).data
  const models = useMemo(() => {
    const all = (routing?.roles ?? []).flatMap(({ picks }) => picks.map(({ pick }) => pick))
    return [...new Map(all.map((pick) => [JSON.stringify(pick), pick])).entries()].map(([id, pick]) => ({ id, pick, title: [modelOf(pick), pick.effort].filter(Boolean).join(", ") || "What the program chooses" }))
  }, [routing])
  const [called, setCalled] = useState("")
  const [about, setAbout] = useState("")
  const [says, setSays] = useState("")
  const [step, setStep] = useState("")
  const [model, setModel] = useState("")
  const name = fileName(called)
  const now = stages.find(({ stage }) => stage === step)
  const who = workers.find(({ key }) => key === now?.worker)
  const off = !name ? "It needs a name, with letters from a to z."
    : workers.some(({ key }) => key === name || key.split("/").at(-1) === name) ? "There is one with this name already."
    : !about.trim() ? "Say what it is for."
    : !says.trim() ? "Say what it is told."
    : shape.off
  const pick = models.find(({ id }) => id === model)?.pick
  const shows = shape.is === "shown" || shape.now.is === "asks"
  const look = (): void => void shape.look({ ...(project ? { project: project.id } : {}), kind: "worker", name, about: about.trim(), says: says.trim(), ...(step ? { step } : {}), ...(pick ? { picks: [pick] } : {}) })
  return (
    <Window
      open
      onClose={onClose}
      title="Take on another colleague"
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
        {shape.is === "looking" ? null : <Differs of={shape} yes="Take it on" says="a new colleague" onNever={shape.drop} onDone={() => (say(step ? `It does “${stageName(step)}” from the next task on` : "It is in the team, and has no step yet"), onClose(), openSheet({ is: "colleague", key: name }))} />}
        {shows ? null : (
          <>
            <Field label="What is it called?" value={called} onChange={setCalled} example="Plant writer" first />
            <Field label="What is it for?" value={about} onChange={setAbout} example="Writes the texts about plants" />
            <Area name="What is it told?" value={says} onChange={setSays} rows={5} placeholder="You write the texts about plants. Say in the first sentence where a plant likes to stand." says="What it may do comes with the step that it does, and never from these words." />
            <OneOf
              name="Which step does it do?"
              value={step}
              onChoose={setStep}
              says={step && who ? `The ${who.title.toLowerCase()} stays in the factory, and no longer does this step.` : "Without a step it is there, and you give it one later."}
              of={[{ id: "", title: "None yet" }, ...stages.map(({ stage, worker }) => ({ id: stage, title: stageName(stage), says: `In the place of the ${(workers.find(({ key }) => key === worker)?.title ?? worker).toLowerCase()}` }))]}
            />
            {models.length > 1 ? <OneOf name="With which model?" value={model} onChoose={setModel} of={[{ id: "", title: "The same as everybody", says: "What the factory uses when nothing else is said" }, ...models.map(({ id, title }) => ({ id, title }))]} /> : null}
          </>
        )}
      </div>
    </Window>
  )
}
