// What the team learned from its own mistakes. A lesson holds only once somebody or the factory took it over, and it goes when
// it changed nothing.

import { IconSchool } from "@tabler/icons-react"
import { useCan } from "../calls"
import { After } from "../connect/After"
import { isThere, useAll, useDo, type Row as RowOf } from "../connect/use"
import { useAround } from "../settings/around"
import { Lines } from "../settings/Line"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { Few } from "./Few"
import { OneSetting } from "./OneSetting"
import { sentences } from "./way"

type Lesson = RowOf<"lessons.list">

/** The line below its title: why it is there, and whether it helps. */
export function lessonSays({ body, times, state, measured, person }: Pick<Lesson, "body" | "times" | "state" | "measured" | "person">): string {
  const often = times > 1 ? `The mistake came ${times} times` : times === 1 ? "The mistake came once" : ""
  return sentences(body.trim().split("\n")[0], often, state === "draft" ? (person ?? "Nobody is told yet") : (measured ?? "Whether it helps is not known yet"))
}

export function Lessons() {
  const { project } = useAround()
  const { can, list } = useAll("lessons.list", project ? { project: project.id } : null, project?.id)
  const propose = useDo("lessons.propose", project?.id)
  const measure = useDo("lessons.measure", project?.id)
  const mayPropose = useCan("lessons.propose", project?.id)
  if (!project || !isThere(can)) return null
  const now = (list.data?.items ?? []).filter(({ state }) => state !== "retired")
  const drafts = now.filter(({ state }) => state === "draft"), used = now.filter(({ state }) => state === "current")
  return (
    <Section title="What the team learned" says="When the same mistake comes again, the team writes down what to do differently. It goes again when it changes nothing.">
      <Few got={list} what="What the team learned" works="What it learned holds all the same.">
        {() =>
          now.length ? (
            <RowList label="What the team learned">
              {[...drafts, ...used].map((lesson) => (
                <One key={lesson.id} of={lesson} />
              ))}
            </RowList>
          ) : (
            <p className="how-says">Nothing yet.</p>
          )
        }
      </Few>
      <After of={propose} />
      <After of={measure} />
      {isThere(mayPropose) || (measure.drawn && used.length) ? (
        <Buttons>
          {propose.drawn ? (
            <Button busy={propose.busy} off={propose.off} onPress={() => void propose.send({ project: project.id }, { says: "looking for mistakes" }).then((end) => end.is === "done" && say(end.data.items.length ? "Something came again. It stands above" : "No mistake came often enough"))}>
              Look for mistakes that come again
            </Button>
          ) : null}
          {measure.drawn && used.length ? (
            <Button busy={measure.busy} off={measure.off} onPress={() => void measure.send({ project: project.id }, { says: "comparing before and after" }).then((end) => end.is === "done" && say("Compared. What changed nothing is taken out"))}>
              Look whether they help
            </Button>
          ) : null}
        </Buttons>
      ) : null}
      <Lines label="What it learns">
        <OneSetting id="autonomy.lesson" />
      </Lines>
    </Section>
  )
}

function One({ of }: { of: Lesson }) {
  const { project } = useAround()
  const adopt = useDo("lessons.adopt", project?.id)
  const retire = useDo("lessons.retire", project?.id)
  const input = { project: project!.id, lesson: of.id }
  const draft = of.state === "draft"
  return (
    <Row
      lead={<Icon of={IconSchool} />}
      title={of.title}
      says={
        <>
          {lessonSays(of)}
          <After of={adopt} still="Nobody is told yet." />
          <After of={retire} still="It is as it was." />
        </>
      }
      act={
        <>
          {draft && adopt.drawn ? (
            <Button busy={adopt.busy} off={adopt.off} onPress={() => void adopt.send(input, { says: "telling the team" }).then((end) => end.is === "done" && say("The team is told from the next task on"))}>
              Tell the team
            </Button>
          ) : null}
          {retire.drawn ? (
            <Button kind="bare" busy={retire.busy} off={retire.off} onPress={() => void retire.send(input, { says: "taking a lesson away" }).then((end) => end.is === "done" && say(draft ? "It is put aside" : "The team is no longer told"))}>
              {draft ? "Not this one" : "Take it away"}
            </Button>
          ) : null}
        </>
      }
    />
  )
}
