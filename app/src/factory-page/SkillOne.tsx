// One skill, from the right: when it helps, what it says, who gets it, and how often it was opened.

import { useState } from "react"
import { useCan } from "../calls"
import { Side } from "../connect/Side"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { NotRead } from "../goal/Reading"
import { closeSheet, form, openSheet } from "./asked"
import { Differs } from "./Differs"
import { textOf, usePart } from "./part"
import { bodyOf, gets, useSkills, useWorkers, type Skill } from "./read"
import { Seats, seatName, seatsIn } from "./Seats"
import { useShape } from "./shape"
import { fromWhom, usedOf } from "./Skills"
import { Text } from "./Told"
import { plain, sayAll } from "./way"
import { Why } from "./Why"

export function SkillOne({ of }: { of: string }) {
  const skill = useSkills().find(({ key }) => key === of)
  return (
    <Side open onClose={closeSheet} title={skill?.title ?? plain(of)} foot={skill ? <Foot of={skill} /> : undefined}>
      {skill ? <Whole of={skill} /> : <p>This skill is not in the factory any more.</p>}
    </Side>
  )
}

function Whole({ of }: { of: Skill }) {
  const part = usePart("skill", of.key)
  const facts: Fact[] = [
    ["When", of.when || "It does not say when it helps, so nobody will open it."],
    ["For", <For key="for" of={of} />],
    ["From", fromWhom(of)],
    ...(usedOf(of) ? [["Used", of.problem ? `${usedOf(of)}. ${of.problem}` : usedOf(of)] as const] : []),
    ...(of.on ? [] : [["Now", "Switched off. Its text stays, and nobody is offered it"] as const]),
  ]
  return (
    <div className="how-one">
      <Facts of={facts} />
      {!part ? null : part.is === "loading" ? <Loading shape="talk" what="What it says" /> : part.is === "failed" ? <NotRead why={part.why} what="What it says" works="Everything else about this skill stays as it is." inside /> : <Text of={bodyOf(textOf(part.data))} label="What it says" />}
      <Why
        about={of.key.split("/").at(-1)!}
        of={[
          ["The skill", `skills/${of.key}`],
          ["Whether it is used", `skills/${of.key}/on`],
          ["Who gets it", `skills/${of.key}/roles`],
        ]}
      />
      <Fold>
        <Facts
          of={[
            ["Its name in the files", <code key="name">{of.key}</code>],
            ...(part?.data?.file ? [["Its file", <span key="file" className="mono">{part.data.file}</span>] as const] : []),
          ]}
        />
      </Fold>
    </div>
  )
}

/** Who gets it: each kind of colleague is a tick, and nothing counts before somebody saw what it changes. */
function For({ of }: { of: Skill }) {
  const { project, told } = useAround()
  const workers = useWorkers()
  const shape = useShape("settings.set")
  const [roles, setRoles] = useState<readonly string[] | null>(null)
  const key = `skills/${of.key}/roles`
  const now = workers.filter((worker) => gets(worker, of))
  const names = now.map(({ key: at, title }) => (
    <Button key={at} kind="link" onPress={() => openSheet({ is: "colleague", key: at })}>
      {title}
    </Button>
  ))
  if (!roles)
    return (
      <span className="how-links">
        {names.length ? names : of.roles.length ? sayAll(of.roles.map(seatName)) : "Those who make things, not those who judge"}
        {shape.drawn && !told.get(key)?.locked ? (
          <Button kind="link" off={shape.off} onPress={() => setRoles(seatsIn(of.roles))}>
            Change who gets it
          </Button>
        ) : null}
      </span>
    )
  const had = seatsIn(of.roles)
  const same = roles.length === had.length && had.every((role) => roles.includes(role))
  return (
    <div className="how-form">
      <Seats chosen={roles} onChange={(seats) => (shape.drop(), setRoles(seats))} />
      {shape.is === "shown" ? null : (
        <Buttons>
          <Button busy={shape.is === "looking"} off={!roles.length ? "Somebody has to get it. Or switch it off." : same ? "Nothing is different yet." : shape.off} onPress={() => void shape.look({ ...(project ? { project: project.id } : {}), key, value: [...roles] })}>
            Show me what changes
          </Button>
          <Button kind="bare" onPress={() => (shape.drop(), setRoles(null))}>
            Never mind
          </Button>
        </Buttons>
      )}
      {shape.is === "looking" ? null : <Differs of={shape} yes="Give it to them" says="who gets a skill" onNever={shape.drop} onDone={() => (setRoles(null), say("It is offered to them from their next task on"))} />}
    </div>
  )
}

/** Changing it, making it one's own, taking it away. */
function Foot({ of }: { of: Skill }) {
  const { project } = useAround()
  const may = useCan("parts.change", project?.id)
  const remove = useShape("parts.remove")
  const eject = useShape("parts.eject")
  const part = usePart("skill", of.key)?.data
  const input = { ...(project ? { project: project.id } : {}), kind: "skill" as const, name: of.key }
  const shows = remove.is === "shown" || eject.is === "shown" || remove.now.is === "asks" || eject.now.is === "asks"
  if (!(of.own ? remove.drawn || may === "yes" : eject.drawn)) return null
  return (
    <div className="how-foot">
      <Differs of={remove} yes="Take it away" says="taking a skill away" onNever={remove.drop} onDone={() => (say(`“${of.title}” is taken away`), closeSheet())} />
      <Differs of={eject} yes="Make it our own" says="making a skill your own" onNever={eject.drop} onDone={() => (say("It is yours now, and you can change it"), closeSheet())} />
      {shows ? null : of.own ? (
        <Buttons
          aside={
            remove.drawn ? (
              <Button kind="bare" busy={remove.is === "looking"} off={remove.off} onPress={() => void remove.look(input)}>
                Take it away…
              </Button>
            ) : undefined
          }
        >
          {may === "yes" || may === "away" ? (
            <Button off={may === "away" ? remove.off : part ? undefined : "Its text is not here yet."} onPress={() => part && form.set({ is: "skill", key: of.key, title: of.title, when: of.when, says: bodyOf(textOf(part)), roles: of.roles })}>
              Change it…
            </Button>
          ) : null}
        </Buttons>
      ) : (
        <Buttons>
          <Button busy={eject.is === "looking"} off={eject.off} onPress={() => void eject.look(input)}>
            Make it our own, to change it…
          </Button>
        </Buttons>
      )}
    </div>
  )
}
