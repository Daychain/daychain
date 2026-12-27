import type { Id } from "@protocol"
import { givenOf } from "../ask/given"
import { Question } from "../ask/Question"
import { useList } from "../calls"
import { useFactory } from "../here"
import { useStore } from "../store"
import { WAYS } from "./toTalk"
import type { Question as Asked } from "./words"

/** The open questions about something, and those that were answered in this window: their card says how far the answer is. */
export function useAsked(project: Id, open: readonly Asked[], about: (question: Asked) => boolean): Asked[] {
  const given = useStore(givenOf(useFactory()), (all) => all)
  const answered = Object.values(given).flatMap(({ question }) => (question.project === project && !open.some(({ id }) => id === question.id) ? [question] : []))
  // By when they were asked, so one that is answered stays where it stood.
  return [...open.filter(({ answered }) => !answered), ...answered].filter(about).sort((a, b) => a.opened - b.opened)
}

export const Asks = ({ of }: { of: readonly Asked[] }) =>
  of.map((question) => (
    <div key={question.id} className="goal-asks">
      <Question of={question} inGoal ways={WAYS} />
    </div>
  ))

/** The questions about one thing that is no goal: a piece of the plan, or a change. */
export function AsksAbout({ project, kind, id }: { project: Id; kind: string; id: string }) {
  const [questions] = useList("questions.list", { project, state: "open", limit: 200 })
  return <Asks of={useAsked(project, questions.data?.items ?? [], ({ about }) => about?.kind === kind && about.id === id)} />
}
