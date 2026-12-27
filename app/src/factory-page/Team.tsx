// Everybody who can work here, and how they talk: with each other and with you.

import { IconPlus } from "@tabler/icons-react"
import { offWhileAway } from "../calls"
import { useName } from "../ask/name"
import { useCanSoon } from "../change/soon"
import { useAround } from "../settings/around"
import { Lines } from "../settings/Line"
import { Button, Buttons } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { form, openSheet } from "./asked"
import { Language } from "./Language"
import { useWorkers } from "./read"
import { OneSetting } from "./OneSetting"
import { sayNames, sentences } from "./way"

export function Team() {
  const workers = useWorkers()
  const hires = useCanSoon("parts.create", useAround().project?.id)
  const name = useName()
  return (
    <>
      <p className="how-lead">Each kind of work has colleagues of its own. Press one to see what they are told, what they are called and how they sound.</p>
      <RowList label="Colleagues">
        {workers.map((worker) => {
          const { key, title, does, seats, names, role, stages, state } = worker
          const busy = seats.filter(({ state }) => state === "working").length
          return (
            <Row
              key={key}
              lead={<AgentFace id={`${role}-1`} name={title} state={state} size="m" quiet />}
              title={title}
              says={sentences(does, seats.length ? sayNames(seats.map((seat) => seat.name), 4) : names.length > 0 && `Called ${sayNames(names)}`, !stages.length && "No step uses it now")}
              end={busy ? `${busy} at work` : null}
              onOpen={() => openSheet({ is: "colleague", key })}
            />
          )
        })}
      </RowList>
      {hires === "yes" || hires === "away" ? (
        <Buttons>
          <Button icon={IconPlus} off={hires === "away" ? offWhileAway(name) : undefined} onPress={() => form.set({ is: "hire" })}>
            Take on another one
          </Button>
        </Buttons>
      ) : null}
      <Section title="How they talk">
        <Lines label="How they talk">
          <Language />
          <OneSetting id="manner" title="How everybody speaks" />
          <OneSetting id="talk.names" />
          <OneSetting id="talk.voices" />
          <OneSetting id="talk.between" />
        </Lines>
      </Section>
    </>
  )
}
