// How the app looks on this device: the look itself, what is shown at all, and all of it as a file.

import { useState, type ChangeEvent } from "react"
import { HIDEABLE, hidden, setHidden, showAll } from "../hidden"
import { LOOK } from "../look"
import { saveAs } from "../native"
import { bringOwn, writeOwn } from "../own"
import { useStore } from "../store"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { PageHead, Section } from "../ui/Page"
import { Entries } from "./Entries"
import { LookRow } from "./Extra"
import { setLevels, useLevels } from "./levels"
import { Line, Lines } from "./Line"

export function Look() {
  const levels = useLevels()
  const away = useStore(hidden, (all) => all)
  return (
    <>
      <PageHead title="Look" says="Only for you, on this device." />
      <Lines label="Look">
        {LOOK.map(({ part }) => (
          <LookRow key={part} part={part} />
        ))}
        <Line name="look.levels" title="Show what does not work yet" says="Unfolds the settings that nothing follows yet. They have “Later” beside their name." from={["Only on this device"]}>
          <Switch label="Show what does not work yet" on={levels} onTurn={setLevels} />
        </Line>
      </Lines>
      <Section title="What is shown">
        <Fold name={away.size ? `${away.size} of ${HIDEABLE.length} are hidden` : "Everything is shown"}>
          <Lines label="What is shown">
            {HIDEABLE.map(({ id, name, does }) => (
              <Line key={id} title={name} says={does}>
                <Switch label={name} on={!away.has(id)} onTurn={(on) => setHidden(id, !on)} />
              </Line>
            ))}
          </Lines>
          {away.size ? (
            <Buttons>
              <Button onPress={showAll}>Show everything again</Button>
            </Buttons>
          ) : null}
        </Fold>
      </Section>
      <Section title="The same on another computer">
        <OwnFile />
      </Section>
      <Entries page="look" title="How this factory looks to everybody" />
    </>
  )
}

/** The look, the keys, what was arranged and what is hidden, in one file and back. */
function OwnFile() {
  const [says, setSays] = useState("")
  const bring = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    // The same file can be chosen twice.
    event.target.value = ""
    if (file) setSays(file.size > 1_000_000 ? "This file is too large for settings. Nothing was changed." : bringOwn(await file.text()).says)
  }
  return (
    <Lines label="As a file">
      <Line
        title="As a file"
        says="Your look, your keys, your arrangements and what you hid. No sign-in and nothing of a factory is in it."
        below={
          <p className="set-news" role="status">
            {says}
          </p>
        }
      >
        <Button onPress={() => void saveAs("Daychain settings.json", writeOwn()).then((name) => name && setSays(`Kept as ${name}.`), (why: Error) => setSays(why.message))}>Keep as a file</Button>
        <label className="button set-file">
          Take over from a file
          <input type="file" accept="application/json,.json" onChange={(event) => void bring(event)} />
        </label>
      </Line>
    </Lines>
  )
}
