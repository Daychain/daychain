// What the team knows how to do: pages of advice that somebody opens when their work asks for it. Until then they see only the
// line that says when it helps.

import { IconBook, IconPlus } from "@tabler/icons-react"
import { goPage } from "../rooms"
import { useFactory } from "../here"
import { typeOf } from "../tabs"
import { Weaker } from "../settings/Weaker"
import { useHeld, useAround } from "../settings/around"
import { settingOf } from "../settings/map"
import { useTurn } from "../settings/turn"
import { NeedsYes } from "../ask/NeedsYes"
import { useDoingSoon } from "../change/soon"
import { Wrong } from "../start/Shape"
import { find } from "../connect/asked"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Row, RowList } from "../ui/Row"
import { form, NEW_SKILL, openSheet } from "./asked"
import { aboutSkill, gets, useSkills, useWorkers, type Skill, type Worker } from "./read"
import { useSettled } from "./shape"
import { sayNames, sentences } from "./way"

export function Skills() {
  const skills = useSkills()
  const workers = useWorkers()
  const factory = useFactory()
  const { project } = useAround()
  const create = useDoingSoon("parts.create", project?.id)
  const acts = (
    <Buttons>
      {create.drawn ? (
        <Button icon={IconPlus} off={create.off} onPress={() => form.set(NEW_SKILL)}>
          Write one
        </Button>
      ) : null}
      {typeOf("connections") ? <Button onPress={() => (goPage(factory, "connections"), find())}>Find one that somebody shares</Button> : null}
    </Buttons>
  )
  return (
    <>
      <p className="how-lead">Pages of advice that colleagues open when they need them. Until then they only know when each one helps.</p>
      {skills.length ? (
        <>
          <RowList label="Skills">
            {skills.map((skill) => (
              <One key={skill.key} of={skill} workers={workers} />
            ))}
          </RowList>
          {acts}
        </>
      ) : (
        <Empty title="No skills yet" act={acts}>
          Write down once how something is done here, and nobody has to be told again.
        </Empty>
      )}
    </>
  )
}

/** Whose it is, in words. Somebody who shares one has their name before the slash. */
export const fromWhom = ({ key, own }: Pick<Skill, "key" | "own">): string => (own ? "Written here" : key.startsWith("@daychain/") ? "Comes with Daychain" : key.startsWith("@") ? `From ${key.slice(1).split("/")[0]}` : "From a shared part")
export const usedOf = ({ opened, problem }: Pick<Skill, "opened" | "problem">): string => (problem ? "Nobody can use it as it is" : opened === null ? "" : opened === 0 ? "Not opened yet" : opened === 1 ? "Opened once" : `Opened ${opened} times`)

function One({ of, workers }: { of: Skill; workers: readonly Worker[] }) {
  const who = workers.filter((worker) => gets(worker, of)).map(({ title }) => title.toLowerCase())
  // That nobody opened it yet says little about it, so it stands in its sheet and not in the list.
  const says = sentences(aboutSkill(of), fromWhom(of), who.length > 0 && `For the ${sayNames(who, 4)}`, of.opened || of.problem ? usedOf(of) : null)
  return <Row lead={<Icon of={IconBook} />} title={of.title} says={says} act={<Turned of={of} />} onOpen={() => openSheet({ is: "skill", key: of.key })} />
}

/** On or off. What protects less is asked first, and everything that comes of it stands below the line. */
function Turned({ of }: { of: Skill }) {
  const key = `skills/${of.key}/on`
  const entry = settingOf(key)!
  const { held } = useHeld(key)
  const turn = useTurn(entry, key, held)
  useSettled(turn)
  if (turn.may === "waits" || turn.may === "role") return of.on ? null : <span className="how-quiet">Off</span>
  return (
    <span className="how-turn">
      <Switch label={`${of.title}, use this skill`} on={of.on} off={turn.may === "away"} onTurn={(on) => void turn.turn(on)} />
      {turn.why ? <Wrong {...turn.why} /> : null}
      {turn.ask ? <NeedsYes ask={turn.ask} /> : null}
      {turn.weaker ? <Weaker entry={{ ...entry, title: `“${of.title}”` }} now={of.on} of={turn.weaker} onYes={turn.yes} onNo={turn.no} /> : null}
    </span>
  )
}
