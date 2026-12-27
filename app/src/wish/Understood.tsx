// A goal before any work: the foreman reads the words, then there is one question, or a list to agree with. It stands on the
// page of the goal in place of a result.

import { AgreePlan } from "../agree/AgreePlan"
import { formOf } from "../ask/classes"
import { Question } from "../ask/Question"
import { useRead, type Output } from "../calls"
import { useAsked } from "../goal/Asks"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { WAYS } from "./open"
import "../styles/wish.css"

type Picture = Output<"goals.get">
type Goal = Picture["goal"]

/** Before the first task. After that the goal has something of its own to show. */
export const isBefore = ({ state, tasks }: Goal): boolean => state === "draft" || state === "contract" || (state === "planned" && tasks.all === 0)

export function Understood({ project, picture }: { project: string; picture: Picture }) {
  const { goal, contract } = picture
  const plan = useRead("plans.get", { project, goal: goal.id }).data?.state
  const open = picture.questions.filter(({ answered }) => !answered)
  const list = open.find((question) => question.about?.id === goal.id && formOf(question) === "agree") ?? null
  const other = open.find((question) => question !== list)
  // What you just answered stands here until the next step is there. Without it the old list would look as if it still waited.
  const said = useAsked(project, picture.questions, ({ about }) => about?.kind === "goal" && about.id === goal.id).findLast((question) => !open.some(({ id }) => id === question.id))

  if (list) return <Question of={list} inGoal ways={WAYS} keys={false} />
  if (said && !other) return <Question of={said} inGoal ways={WAYS} />
  if (contract && plan === "waits-for-yes") return <AgreePlan project={project} goal={goal} contract={contract} inGoal ways={WAYS} />
  if (other)
    return (
      <>
        <p className="wish-lead">Quin has one question first. After your answer you get the list.</p>
        <Question of={other} inGoal ways={WAYS} />
      </>
    )
  if (plan === "approved")
    return (
      <p className="wish-note">
        <StateMark of="done" quiet />
        <span>It is agreed. The plan is being made, and the first work starts by itself.</span>
      </p>
    )
  return (
    <>
      <p className="wish-note" role="status">
        <StateMark of="working" quiet />
        <span>
          {plan === "rejected" ? "Quin writes the list again, with what you changed." : "Quin reads it, and looks at what is there today."} You can close this. Nothing is lost, and it comes to Home when it is ready.
        </span>
      </p>
      <Loading shape="list" what="The list" />
    </>
  )
}

/** What comes after a wish. It holds from the moment it was sent until the work begins. */
export const Steps = () => (
  <Section title="What comes next">
    <ol className="wish-next">
      <li>You agree with the list of what will be true when it is done. When something is not clear, there is one question first.</li>
      <li>The team starts. You see here what it makes.</li>
      <li>Every point is tried in the finished product, the way a customer would do it.</li>
    </ol>
  </Section>
)
