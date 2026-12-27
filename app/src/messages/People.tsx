import { IconUserPlus } from "@tabler/icons-react"
import { useState } from "react"
import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useFactory } from "../here"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { AgentFace, PersonFace } from "../ui/Faces"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { SideSheet, Window } from "../ui/Window"
import type { Facts } from "./facts"
import type { Channel } from "./list"
import { goRoom, roomName } from "./rooms"
import { useSay } from "./pressed"

/** Who is in a room, and what can be done with the room itself. */
export function People({ facts, room, onClose }: { facts: Facts; room: Channel; onClose: () => void }) {
  const { project, me, people, agents } = facts
  const factory = useFactory()
  const say = useSay()
  const join = useDoingSoon("channels.join", project)
  const leave = useDoingSoon("channels.leave", project)
  const change = useDoingSoon("channels.change", project)
  const archive = useDoingSoon("channels.archive", project)
  const [name, setName] = useState(room.name)
  const [about, setAbout] = useState(room.about)
  const [closing, setClosing] = useState(false)
  const direct = room.kind === "direct"
  const everybody = room.open !== false && !direct
  const inside = everybody ? [...(me ? [me] : []), ...people] : (room.who ?? [])
  const others = everybody ? [] : people.filter(({ id }) => !inside.some((one) => one.id === id))
  const mayChange = room.may?.change === true && room.kind === "channel"
  const changed = name.trim() !== room.name || about.trim() !== room.about

  const bring = async (id: Id, who: string) => {
    const sent = await join.send({ project, channel: room.id, who: id }, { says: `that ${who} comes in` })
    if (!say(sent, direct ? "" : `${who} reads it from now on.`) || sent.is !== "done") return
    // Between people that is a new room, so that nobody reads what was said before.
    if (sent.data.id !== room.id) {
      onClose()
      goRoom(factory, project, sent.data)
    }
  }
  return (
    <SideSheet open onClose={onClose} title={roomName(room, me?.id)}>
      <Section title={everybody ? "Everybody in this project reads it" : direct ? "Only these people read it" : "Only these people and colleagues read it"}>
        <RowList label="Who is here">
          {inside.map((one) => (
            <Row key={one.id} lead={<PersonFace name={one.name} size="m" quiet />} title={one.id === me?.id ? `${one.name}, you` : one.name} />
          ))}
        </RowList>
        {others.length && join.drawn ? (
          <RowList label="Who could come in">
            {others.map((one) => (
              <Row
                key={one.id}
                lead={<PersonFace name={one.name} size="m" quiet />}
                title={one.name}
                says={direct ? "Begins a new talk, with nothing of this one" : "Reads everything that was said here"}
                act={
                  <Button icon={IconUserPlus} busy={join.busy} off={join.off} onPress={() => void bring(one.id, one.name)}>
                    Bring in
                  </Button>
                }
              />
            ))}
          </RowList>
        ) : null}
      </Section>
      {direct ? null : (
        <Section title="Colleagues answer when somebody names them">
          <RowList label="Colleagues">
            {agents.map((agent) => (
              <Row key={agent.id} lead={<AgentFace id={agent.id} name={agent.name} size="m" state={agent.state} quiet />} title={agent.name} says={facts.doingOf(agent.id)} onOpen={() => (onClose(), goRoom(factory, project, { id: agent.id, kind: "colleague" }))} />
            ))}
          </RowList>
        </Section>
      )}
      {mayChange && change.drawn ? (
        <Section title="The room">
          <Field label="Name" value={name} onChange={setName} />
          <Field label="What it is for" value={about} onChange={setAbout} says="One sentence, for whoever comes in later." />
          <Buttons>
            <Button busy={change.busy} off={change.off ?? (name.trim() ? (changed ? undefined : "Nothing is changed yet.") : "It needs a name.")} onPress={async () => void say(await change.send({ project, channel: room.id, name: name.trim(), about: about.trim() }, { says: "the new name" }), "It is called that now.")}>
              Keep it
            </Button>
          </Buttons>
        </Section>
      ) : null}
      <Buttons>
        {!everybody && leave.drawn && room.kind === "channel" ? (
          <Button
            busy={leave.busy}
            off={leave.off}
            onPress={async () => {
              if (!say(await leave.send({ project, channel: room.id }, { says: "that you leave" }), `You left ${room.name}.`)) return
              onClose()
              factory.bench.open("messages")
            }}
          >
            Leave the room
          </Button>
        ) : null}
        {mayChange && archive.drawn ? (
          <Button off={archive.off} busy={archive.busy} onPress={() => (room.archived ? void archive.send({ project, channel: room.id, on: false }, { says: "that it opens again" }).then((sent) => say(sent, "It is open again.")) : setClosing(true))}>
            {room.archived ? "Open it again" : "Close the room…"}
          </Button>
        ) : null}
      </Buttons>
      <Window
        open={closing}
        onClose={() => setClosing(false)}
        title={`Close “${room.name}”?`}
        foot={
          <Buttons>
            <Button busy={archive.busy} off={archive.off} onPress={async () => say(await archive.send({ project, channel: room.id }, { says: "that it is closed" }), `“${room.name}” is closed.`) && (setClosing(false), onClose())}>
              Close it
            </Button>
          </Buttons>
        }
      >
        <p>Nobody can write in it any more. What was said stays, and everybody who reads it now can still read it. You can open it again.</p>
      </Window>
    </SideSheet>
  )
}
