import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { AgentFace, faceOf, Faces } from "./Faces"

afterEach(cleanup)
const look = (id: string) => `${faceOf(id).shape.d} ${faceOf(id).hue}`

describe("the face of an agent", () => {
  it("is always the same for one place in the team, and nobody in a usual team has the face of another", () => {
    const seats = [["coder", 13], ["signer", 5], ["reviewer", 10], ["tester", 6], ["rescuer", 4], ["planner", 5], ["user_tester", 5], ["senior", 3], ["explorer", 3]] as const
    const team = [...seats.flatMap(([work, count]) => Array.from({ length: count }, (_, i) => `${work}-${i + 1}`)), "orchestrator"]
    expect(look("coder-2")).toBe(look("coder-2"))
    expect(new Set(team.map(look)).size).toBe(team.length)
  })

  it("differs in shape and in colour from the one beside it", () => {
    for (let i = 1; i < 12; i++) {
      const [a, b] = [faceOf(`coder-${i}`), faceOf(`coder-${i + 1}`)]
      expect([a.shape === b.shape, a.hue === b.hue]).toEqual([false, false])
    }
  })

  it("has open eyes only while the agent works, and none when nobody knows", () => {
    const eyes = (state?: "working" | "idle") => {
      const { container } = render(<AgentFace id="coder-1" name="Mara" state={state} />)
      const got = [container.querySelectorAll("ellipse").length, container.querySelectorAll(".face-shut").length]
      cleanup()
      return got
    }
    expect([eyes("working"), eyes("idle"), eyes()]).toEqual([[2, 0], [0, 2], [0, 0]])
  })

  it("says who it is and what they do, and is silent beside the written name", () => {
    render(<AgentFace id="coder-1" name="Mara" state="working" />)
    expect(screen.getByRole("img", { name: "Mara, working" })).toBeTruthy()
    cleanup()
    render(<AgentFace id="coder-1" name="Mara" quiet />)
    expect(screen.queryByRole("img")).toBeNull()
  })

  it("shows four of many and says all the names", () => {
    const { container } = render(<Faces of={["Ada", "Ben", "Cem", "Dan", "Eli", "Fay"].map((name, i) => ({ id: `coder-${i + 1}`, name }))} />)
    expect(container.querySelectorAll(".face").length).toBe(4)
    expect(container.textContent).toBe("+2")
    expect(screen.getByRole("img", { name: "Ada, Ben, Cem, Dan, Eli, Fay" })).toBeTruthy()
  })
})
