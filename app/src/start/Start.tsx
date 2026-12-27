// From nothing to the first goal, one thing after the other: which models, what to work on, who works and what they may do,
// and the first wish. It is the same way for the first project and for every one after it.

import { useCallback } from "react"
import { useCalls, useRead } from "../calls"
import { useFactory } from "../here"
import { goGoal, goPage } from "../rooms"
import { useStore } from "../store"
import { EXAMPLE, useBegun, type Step } from "./begun"
import { FirstWish } from "./FirstWish"
import { Models } from "./Models"
import { OneAsk } from "./OneAsk"
import { Project } from "./Project"
import { Team } from "./Team"
import { Welcome } from "./Welcome"
import "../styles/start.css"

export function Start() {
  const factory = useFactory()
  const calls = useCalls()
  const signedIn = useStore(factory.login, ({ token }) => !!token)
  const [begun, set] = useBegun()
  const { project } = begun
  const it = useRead("projects.get", signedIn && project ? { project } : null)
  const works = !!it.data?.can.includes("goals.create")

  const to = (step: Step) => (): void => set({ step })
  const leave = useCallback(
    (goal: string | null = null, into = project): void => {
      set({ over: true, step: "welcome", project: null, about: "", check: "", start: "", from: null })
      // The panes belong to a project, and with the first one there are none yet.
      if (into) factory.bench.enter(into)
      // What was asked before there was a project got "there is none" for an answer, and no event takes that back.
      calls.reads.gap()
      if (goal && into) goGoal(factory, into, goal)
      else goPage(factory, "home")
    },
    [factory, calls, project],
  )

  // The yes came, here or somewhere else: the team can begin, and the next thing is a wish.
  const step: Step = !signedIn ? "welcome" : begun.step === "team" && !project ? "project" : begun.step === "wish" && it.data && !works ? "team" : begun.step

  return (
    <div className="start" data-step={step}>
      <div className="start-inside">
        {step === "welcome" ? (
          <Welcome onSetUp={to("models")} onLook={() => leave(null, EXAMPLE)} />
        ) : step === "models" ? (
          <Models onBack={to("welcome")} onGo={to("project")} />
        ) : step === "project" ? (
          <Project onBack={to("models")} onGo={to("team")} onLook={() => leave(null, EXAMPLE)} />
        ) : step === "team" ? (
          <Team project={project!} onBack={to("project")} onGo={to("wish")} onModels={to("models")} />
        ) : (
          <FirstWish project={project!} onDone={leave} onLater={() => leave()} />
        )}
      </div>
      {/* The window for a yes lies over everything. It is here as well, for as long as the frame does not draw it. */}
      <OneAsk />
    </div>
  )
}
