import { IconPlus, IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useApp, useFactory } from "../here"
import { Button, Buttons } from "../ui/Button"
import { Choices, Segments } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Row, RowList } from "../ui/Row"
import { Outcome } from "../goal/Reading"
import { Window } from "../ui/Window"
import { useFacts } from "./facts"
import { useRooms } from "./list"
import type { Someone } from "./receiver"
import { goRoom, roomName, RoomLead } from "./rooms"
import { faceOf } from "./Say"
import { useSay } from "./pressed"
import { NEW } from "./ways"

export function NewRoom({ onClose }: { onClose: () => void }) {
  const { bench } = useFactory()
  const projects = useApp((state) => state.workstreams)
  const [project, setProject] = useState<Id>(() => bench.store.get().ws ?? projects[0]!.id)
  const [making, setMaking] = useState<string | null>(null)
  return (
    <Window open onClose={onClose} title={making === null ? "Write to" : "Make a room"}>
      {projects.length > 1 ? <Segments label="In which project" value={project} onChoose={setProject} of={projects.map(({ id, name }) => ({ id, name }))} /> : null}
      {making === null ? <Whom key={project} project={project} onClose={onClose} onMake={setMaking} /> : <Make key={project} project={project} called={making} onClose={onClose} onBack={() => setMaking(null)} />}
    </Window>
  )
}

const MOST = 7

/** Everybody you can write to, by the letters of a name. */
function Whom({ project, onClose, onMake }: { project: Id; onClose: () => void; onMake: (name: string) => void }) {
  const factory = useFactory()
  const facts = useFacts(project)
  const { rooms } = useRooms(project)
  const create = useDoingSoon("channels.create", project)
  const say = useSay()
  const [find, setFind] = useState("")
  const words = find.trim().toLowerCase().replace(/^[@#]/, "")
  const has = (name: string) => name.toLowerCase().includes(words)
  const own = rooms.filter((room) => room.kind === "channel" && !room.archived && has(room.name))
  // People first: whoever wants a colleague mostly knows the name.
  const all = [...facts.people, ...facts.among.filter(({ kind }) => kind === "agent")].filter(({ name }) => has(name))
  const go = async (one: Someone) => {
    if (one.kind === "person") {
      const sent = await create.send({ project, direct: true, with: [one.id] }, { says: `your talk with ${one.name}` })
      if (!say(sent, "") || sent.is !== "done") return
      goRoom(factory, project, sent.data)
    } else if (one.id === "quin") factory.bench.open(`foreman:${NEW}`, { ws: project })
    else goRoom(factory, project, { id: one.id, kind: "colleague" })
    onClose()
  }
  const people = all.filter(({ kind }) => kind === "agent" || create.drawn)
  return (
    <>
      <Field label="Whom" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="A person, a colleague or a room" first onEnter={() => (people[0] && words ? void go(people[0]) : own[0] && words && (goRoom(factory, project, own[0]), onClose()))} />
      <Outcome of={create.now} says="your talk" />
      <RowList label="Whom you can write to">
        {people.slice(0, MOST).map((one) => (
          <Row key={one.id} lead={faceOf(one, "m")} title={one.name} says={one.kind === "person" ? "Only the two of you read it" : one.id === "quin" ? `${one.says}. Only you read it` : one.says} onOpen={() => void go(one)} />
        ))}
        {own.slice(0, words ? 5 : 3).map((room) => (
          <Row key={room.id} lead={<RoomLead room={room} size="m" />} title={roomName(room)} says={room.about} onOpen={() => (goRoom(factory, project, room), onClose())} />
        ))}
        {create.drawn ? <Row lead={<span className="room-sign"><Icon of={IconPlus} size={18} /></span>} title={words ? `Make a room called “${find.trim()}”` : "Make a room"} says="For something that belongs to no goal" onOpen={() => onMake(find.trim())} /> : null}
      </RowList>
      <p className="talk-first">
        {people.length > MOST ? `${people.length - MOST} more. Write a part of the name. ` : ""}Everybody in this project can read what you write to a colleague.
      </p>
    </>
  )
}

function Make({ project, called, onClose, onBack }: { project: Id; called: string; onClose: () => void; onBack: () => void }) {
  const factory = useFactory()
  const facts = useFacts(project)
  const { rooms } = useRooms(project)
  const create = useDoingSoon("channels.create", project)
  const [name, setName] = useState(called)
  const [about, setAbout] = useState("")
  const [open, setOpen] = useState("open")
  const [who, setWho] = useState<readonly Id[]>([])
  const taken = rooms.some((room) => room.kind === "channel" && room.name.trim().toLowerCase() === name.trim().toLowerCase())
  const send = async () => {
    const sent = await create.send({ project, name: name.trim(), ...(about.trim() ? { about: about.trim() } : {}), open: open === "open", ...(open === "open" || !who.length ? {} : { with: [...who] }) }, { says: "your new room" })
    if (sent.is !== "done") return
    goRoom(factory, project, sent.data)
    onClose()
  }
  return (
    <>
      <Field label="Name" value={name} onChange={setName} example="launch" first {...(taken ? { wrong: "There is a room with this name already." } : {})} onEnter={() => name.trim() && !taken && void send()} />
      <Field label="What it is for" value={about} onChange={setAbout} example="Everything for the first of March" says="One sentence, for whoever comes in later. You can leave it empty." />
      <Choices
        label="Who reads it"
        value={open}
        onChoose={setOpen}
        of={[
          { id: "open", title: "Everybody in this project", says: "Colleagues answer in it when somebody names them." },
          ...(facts.people.length
            ? [
                {
                  id: "asked",
                  title: "Only whom you ask in",
                  says: "Nobody else sees that it is there.",
                  inside: (
                    <div className="room-ask">
                      {facts.people.map((one) => (
                        <button key={one.id} type="button" className="chip" aria-pressed={who.includes(one.id)} onClick={() => setWho(who.includes(one.id) ? who.filter((id) => id !== one.id) : [...who, one.id])}>
                          {faceOf(one)} {one.name}
                        </button>
                      ))}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      <Outcome of={create.now} says="your new room" />
      <Buttons>
        <Button kind="main" busy={create.busy} off={create.off ?? (!name.trim() ? "It needs a name." : taken ? "There is a room with this name already." : undefined)} onPress={() => void send()}>
          Make the room
        </Button>
        <Button kind="bare" onPress={onBack}>
          Back
        </Button>
      </Buttons>
    </>
  )
}
