// The settings and limits of a place. They count from the next version on, so nothing changes for customers at this moment.

import { useEffect, useState } from "react"
import { say } from "../ui"
import { Field } from "../ui/Field"
import type { useAct } from "./read"
import { SettingsField } from "./SettingsField"
import { Sure } from "./Sure"
import { memoryIn, memoryOf, settingsIn, settingsText, type LivePlace } from "./words"

const LEAST_MB = 32

type Props = { project: string; place: LivePlace; change: ReturnType<typeof useAct<"places.change">>; open: boolean; onClose: () => void }

export function PlaceChange({ project, place, change, open, onClose }: Props) {
  const [text, setText] = useState("")
  const [memory, setMemory] = useState("")
  const [disk, setDisk] = useState("")
  /** The version that is being changed. Somebody else can change it while this window is open. */
  const [seen, setSeen] = useState(place.version)
  useEffect(() => {
    if (open) (setText(settingsText(place.settings)), setMemory(memoryOf(place.memoryMb)), setDisk(memoryOf(place.diskMb)), setSeen(place.version))
  }, [open])
  const own = settingsIn(text)
  const [mb, kept] = [memoryIn(memory), memoryIn(disk)]
  const wrong = "wrong" in own ? own.wrong : null
  const few = mb === null || mb < LEAST_MB ? `Write it like this: 512 MB. It needs ${LEAST_MB} MB at least.` : null
  const none = kept === null || kept < 1 ? "Write it like this: 2 GB." : null
  const right = "settings" in own && !few && !none
  const same = right && settingsText(own.settings) === settingsText(place.settings) && mb === place.memoryMb && kept === place.diskMb
  return (
    <Sure
      open={open}
      onClose={onClose}
      title="Change how it runs"
      name="places.change"
      input={right && !same ? { project, place: place.id, settings: own.settings, memoryMb: mb!, diskMb: kept! } : null}
      seen={seen}
      of={change}
      yes="Keep it like this"
      says="the new settings"
      off={same ? "Nothing is different yet." : right ? undefined : "Something is not right yet."}
      onDone={() => say("It counts from the next version on")}
    >
      <div className="product-form">
        <SettingsField value={text} wrong={wrong} onChange={setText} />
        <Field label="The most memory" value={memory} example="512 MB" onChange={setMemory} wrong={few ?? undefined} />
        <Field label="The most disk for its data" value={disk} example="2 GB" onChange={setDisk} says="When it is nearly full, you are told." wrong={none ?? undefined} />
      </div>
    </Sure>
  )
}
