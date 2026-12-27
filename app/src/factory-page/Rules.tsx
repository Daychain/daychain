// What somebody once said and what holds from then on: rules for all work, rules for one kind of work, what the team learned
// from its own mistakes, and the requests that somebody keeps.

import { IconTag } from "@tabler/icons-react"
import { useState } from "react"
import { After } from "../connect/After"
import { isThere, useDo } from "../connect/use"
import { Reading } from "../goal/Reading"
import { useNow } from "../format"
import { useAround } from "../settings/around"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Row, RowList } from "../ui/Row"
import { sayWhen } from "../ui/When"
import { openSheet } from "./asked"
import { Lessons } from "./Lessons"
import { aboutSkill, useSkills } from "./read"
import { Requests } from "./Requests"
import { sentences } from "./way"
import { isWide, ruleOf, TOGETHER, useRules, type Note } from "./notes"

export function Rules() {
  const { can, list, rules, before } = useRules()
  const { me, project } = useAround()
  const retire = useDo("memory.retire", project?.id)
  /** The one that is about to go. The others can wait that long. */
  const [going, setGoing] = useState<string | null>(null)
  const own = useSkills().filter((skill) => skill.own)
  const now = useNow()
  const from = ({ by, at }: Note): string => `${by.id && by.id === me ? "You" : by.name}, ${sayWhen(at, now)}`
  const takeAway = (note: Note): void => {
    setGoing(note.id)
    void retire.send({ project: note.project, memory: note.id }, { says: "taking a rule away" }).then((end) => end.is === "done" && say(`“${ruleOf(note)}” no longer holds from the next task on`))
  }
  return (
    <>
      <p className="how-lead">What you once said, and what holds from then on.</p>
      {isThere(can) ? (
        <Reading inside got={list} shape="list" what="Your rules" works="Your rules hold all the same.">
          {() =>
            rules.length || own.length ? (
              <RowList label="Your rules">
                {rules.map((note) => (
                  <Row
                    key={note.id}
                    lead={<Icon of={IconTag} />}
                    title={ruleOf(note)}
                    says={sentences(from(note), !isWide(note) && `Only for ${note.scope.join(", ") || "what is about the same"}`, note.objection && "Somebody says that it is wrong")}
                    onOpen={() => openSheet({ is: "rule", id: note.id })}
                    act={
                      retire.drawn ? (
                        <Button kind="bare" busy={retire.busy && going === note.id} off={retire.busy && going !== note.id ? "One moment." : retire.off} onPress={() => takeAway(note)}>
                          Take away…<span className="sr-only"> “{ruleOf(note)}”</span>
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
                {own.map((skill) => (
                  <Row key={skill.key} lead={<Icon of={IconTag} />} title={skill.title} says={sentences(skill.on ? "For one kind of work" : "Switched off", aboutSkill(skill))} onOpen={() => openSheet({ is: "skill", key: skill.key })} />
                ))}
              </RowList>
            ) : (
              <Empty title="No rules yet">Say below what should be different. You see what it changes before it holds.</Empty>
            )
          }
        </Reading>
      ) : null}
      <After of={retire} still="The rule still holds." />
      {rules.filter(isWide).length > TOGETHER ? (
        <p className="how-says">With each task only {TOGETHER} of them go along, those that fit it best. What has to hold at one kind of work is safer as a rule for that kind of work.</p>
      ) : null}
      {before.length ? (
        <Fold name={before.length === 1 ? "One rule that no longer holds" : `${before.length} rules that no longer hold`}>
          <RowList label="Rules that no longer hold">
            {before.map((note) => (
              <Row key={note.id} lead={<Icon of={IconTag} />} title={ruleOf(note)} says={sentences(from(note), note.status === "retired" ? "Taken away" : "Said differently since then")} onOpen={() => openSheet({ is: "rule", id: note.id })} />
            ))}
          </RowList>
        </Fold>
      ) : null}
      <Lessons />
      <Requests />
    </>
  )
}
