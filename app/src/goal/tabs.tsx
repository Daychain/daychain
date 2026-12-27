// What the room of a goal is made of, and the two things that open beside it: one piece of the plan, and one change.

import { lazy, Suspense } from "react"
import { registerActions, type Context } from "../actions"
import { callsOf } from "../calls"
import { FactoryContext } from "../here"
import { fillSlot, registerOver } from "../slots"
import { dataOf } from "../state"
import { isOver } from "../states"
import { useStore } from "../store"
import { registerTab } from "../tabs"
import { holdGoal } from "./hold"
import { stopping } from "./stopping"
import { toTalk } from "./toTalk"

registerTab({
  kind: "goal-talk",
  where: "conversation",
  calls: true,
  goal: "talk",
  shape: "talk",
  title: () => "Talk",
  View: lazy(() => import("./Talk").then((all) => ({ default: all.Talk }))),
})

registerTab({
  kind: "goal-result",
  where: "pane",
  calls: true,
  goal: "result",
  shape: "result",
  title: () => "Result",
  View: lazy(() => import("./Result").then((all) => ({ default: all.Result }))),
})

registerTab({
  kind: "goal-plan",
  where: "pane",
  calls: true,
  goal: "plan",
  project: true,
  shape: "list",
  // Without a goal it is everything that is to be done in the project.
  title: ({ arg }) => (arg ? "Plan" : "Tasks"),
  View: lazy(() => import("./Plan").then((all) => ({ default: all.Plan }))),
})

registerTab({
  kind: "goal-changes",
  where: "pane",
  calls: true,
  goal: "changes",
  project: true,
  shape: "list",
  title: () => "Changes",
  View: lazy(() => import("./Changes").then((all) => ({ default: all.Changes }))),
})

registerTab({
  kind: "goal-team",
  where: "pane",
  calls: true,
  goal: "team",
  shape: "list",
  title: () => "Team",
  View: lazy(() => import("./Team").then((all) => ({ default: all.Team }))),
})

registerTab({
  kind: "goal-task",
  where: "pane",
  takes: ["result", "list"],
  calls: true,
  shape: "page",
  title: ({ workstream, arg, state }) => dataOf(state, workstream)?.tasks.find(({ id }) => id === arg)?.title ?? "Task",
  View: lazy(() => import("./Task").then((all) => ({ default: all.Task }))),
})

fillSlot("goalHead", lazy(() => import("./Head").then((all) => ({ default: all.Head }))))

/** Somebody works on this goal, or will, as far as this device knows. Of one that was never opened it is not known. */
const goesOn = ({ factory, thing }: Context): boolean => {
  if (!thing?.ws) return false
  const { data } = callsOf(factory).reads.get("goals.get", { project: thing.ws, goal: thing.arg })
  return !data || !isOver(data.goal)
}
/** Whether it is held, of a goal that goes on. Null: it is over, or this device does not know. */
const held = ({ factory, thing }: Context): boolean | null => {
  if (!thing?.ws) return null
  const { data } = callsOf(factory).reads.get("goals.get", { project: thing.ws, goal: thing.arg })
  return data && !isOver(data.goal) ? data.goal.state === "paused" : null
}

registerActions([
  {
    id: "goal.different",
    name: "Say what should be different",
    does: "Goes to the talk of the goal, where Quin reads it.",
    group: "Work",
    on: "goal",
    who: "member",
    calls: "chats.send",
    when: goesOn,
    run: ({ factory, thing }) => toTalk(factory, thing!.ws!, thing!.arg),
  },
  {
    id: "goal.pause",
    name: "Pause this goal",
    does: "Nothing new starts in it. What is being made goes on to its end.",
    group: "Work",
    on: "goal",
    who: "member",
    calls: "goals.pause",
    when: (context) => held(context) === false,
    run: ({ factory, thing }) => void holdGoal(factory, thing!.ws!, thing!.arg, true),
  },
  {
    id: "goal.resume",
    name: "Let this goal go on",
    does: "Work on it starts again.",
    group: "Work",
    on: "goal",
    who: "member",
    calls: "goals.resume",
    when: (context) => held(context) === true,
    run: ({ factory, thing }) => void holdGoal(factory, thing!.ws!, thing!.arg, false),
  },
  {
    id: "goal.stop",
    name: "Stop this goal…",
    does: "What is finished stays, the rest is put aside. It asks first.",
    group: "Work",
    on: "goal",
    who: "member",
    calls: "goals.cancel",
    when: goesOn,
    run: ({ factory, thing }) => stopping.set({ factory, project: thing!.ws!, goal: thing!.arg }),
  },
])

const StopGoal = lazy(() => import("./StopGoal").then((all) => ({ default: all.StopGoal })))
registerOver(function Stopping() {
  const of = useStore(stopping, (now) => now)
  return of ? (
    <FactoryContext value={of.factory}>
      <Suspense>
        <StopGoal project={of.project} goal={of.goal} />
      </Suspense>
    </FactoryContext>
  ) : null
})
