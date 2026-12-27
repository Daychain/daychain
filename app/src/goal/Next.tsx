import { Section } from "../ui/Page"
import { nextOf } from "./steps"
import type { Agent, GoalPicture } from "./words"

/** What comes next, from the plan. Whoever plans could say it better, but that is not on the record yet, so nothing here says why. */
export function Next({ read: { goal, tasks, validation }, agents }: { read: GoalPicture; agents: readonly Agent[] }) {
  if (goal.state !== "running") return null
  return (
    <Section title="What comes next">
      <ol className="goal-next">
        {nextOf(tasks, agents, validation !== null).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </Section>
  )
}
