import type { Id } from "@protocol"
import { useFactory } from "../here"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { toTalk } from "./toTalk"
import { By } from "./Who"
import type { Goal } from "./words"

/** The wish, word for word, and who had it. */
export function Asked({ project, goal, open }: { project: Id; goal: Goal; /** Whether something can still be different. */ open: boolean }) {
  const factory = useFactory()
  return (
    <Section title="What was asked">
      <blockquote className="goal-wish">{goal.text.trim() || goal.title}</blockquote>
      <By who={goal.by} at={goal.created}>
        {open ? (
          <Button kind="link" onPress={() => toTalk(factory, project, goal.id)}>
            Say what should be different
          </Button>
        ) : null}
      </By>
    </Section>
  )
}
