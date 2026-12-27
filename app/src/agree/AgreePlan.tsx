import { useName } from "../ask/name"
import { useCan, useChange, wordsOf } from "../calls"
import { Agree, type Place } from "./Agree"
import type { Written } from "./read"

/** A list that waits without a question about it: the yes and the no go to the plan of the goal. */
export function AgreePlan({ contract, ...props }: Place & { contract: Written }) {
  const { project, goal } = props
  const name = useName()
  const approve = useChange("plans.approve")
  const reject = useChange("plans.reject")
  const can = useCan("plans.approve", project)
  const last = [approve.now, reject.now].find(({ is }) => is !== "idle")
  const news = last?.is === "no" || last?.is === "lost" ? wordsOf(last.why, name) : last?.is === "unsure" ? { what: "We do not know yet if it arrived.", now: "We ask the factory, and do not send it twice." } : null
  return (
    <Agree
      {...props}
      list={contract}
      asked={null}
      busy={approve.busy || reject.busy}
      hold={can === "role" ? "Your role does not allow this. An owner of the factory can agree." : undefined}
      may={can !== "no" && can !== "role"}
      news={news}
      asks={last?.is === "asks" ? last.ask : null}
      onYes={async () => (await approve.send({ project, goal: goal.id }, { says: "your answer" })).is === "done"}
      onBack={async (note) => (await reject.send({ project, goal: goal.id, note }, { says: "your answer" })).is === "done"}
    />
  )
}
