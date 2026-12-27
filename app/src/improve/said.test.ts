// What the service says, made fit for a person: nothing for programs is left over, and the words of people are not touched.

import { describe, expect, it } from "vitest"
import { plain } from "./said"

const titles: Record<string, string> = { im_2: "The basket is slow", im_17: "Send a plant as a present" }
const titleOf = (id: string) => titles[id]

describe("plain", () => {
  it("calls an improvement by its title", () => {
    expect(plain('Number 2, "The basket is slow", is part of this one now.')).toBe("“The basket is slow” is part of this one now.")
    expect(plain("It waits for your yes to im_17.", titleOf)).toBe("It waits for your yes to “Send a plant as a present”.")
    expect(plain("It is like number 2.", titleOf)).toBe("It is like “The basket is slow”.")
    expect(plain("It is like number 9.", titleOf)).toBe("It is like another improvement.")
  })

  it("says what a goal is for, and never its sign", () => {
    expect(plain("Goal G1 is on im_17.", titleOf)).toBe("Your team is at “Send a plant as a present”.")
    expect(plain("Goal G5 for im_2 stands still and needs you. Nothing else begins before it goes on or is canceled.", titleOf)).toBe("The work on “The basket is slow” stands still and needs you. Nothing else begins before it goes on or is canceled.")
    // The engine works for a person at the moment. It is no repair, and nobody may be told that it is one.
    expect(plain("Goal G7 is not finished yet.")).toBe("Another goal is not finished yet.")
    expect(plain('Goal G7 stands still: "Which bank?"')).toBe("Another goal stands still: “Which bank?”")
    expect(plain("Goal G5 did not help. Two points failed.")).toBe("The work did not help. Two points failed.")
    expect(plain("Goal G5 is on it.")).toBe("")
  })

  it("leaves out commands, with the sentence that only leads to them", () => {
    expect(plain('12 improvements wait until somebody marks them as understood. See them with: daychain improvements:list --state new')).toBe("12 improvements wait until somebody marks them as understood.")
    expect(plain("This version has no command yet. Use daychain issues:connect")).not.toMatch(/daychain/)
  })

  it("has no amounts of money", () => {
    expect(plain('The factory did not begin: An improvement that begins by itself may cost at most $5.')).toBe("The factory did not begin: It would cost more than what begins by itself may.")
  })

  it("does not touch what somebody wrote", () => {
    const own = 'Anna put it aside: "Goal G4 on the main branch, see number 2 and im_2, or type daychain goal:list. The engine costs $5."'
    expect(plain(own, titleOf)).toBe("Anna put it aside: “Goal G4 on the main branch, see number 2 and im_2, or type daychain goal:list. The engine costs $5.”")
  })
})
