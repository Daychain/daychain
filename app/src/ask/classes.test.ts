// Which form a question gets, and what may be answered. The texts are those that the engine writes.

import { describe, expect, it } from "vitest"
import { advisedIn, agreementIn, formOf, takesNote, takesOwnWords, whyYours, type Question } from "./classes"
import { asked, toAgree } from "./samples"

describe("the form", () => {
  it("is a choice for a question of an agent", () => {
    const of = asked()
    expect(formOf(of)).toBe("choose")
    expect(takesOwnWords(of)).toBe(true)
    expect(whyYours(of)).toBe("You decide this, because it is a promise to your customers.")
  })

  it("is only text for a class or a kind that this app does not know, also when it is called like a part of every object", () => {
    for (const over of [{ class: "moon_landing" }, { kind: "vote" }, { class: "constructor" }, { kind: "toString" }, { class: "engineering" }]) {
      const of = asked(over as unknown as Partial<Question>)
      expect(formOf(of)).toBe("unknown")
      expect(over.class ? whyYours(of) : "").toBe("")
    }
  })

  it("says that it is about the work when an agent asks about its own code, whatever class it gives", () => {
    expect(formOf(asked({ class: "legal", title: "May `basketLine` in src/basket/lines.ts return null?" }))).toBe("work")
    expect(formOf(asked({ class: "promise", title: "Shall the shop promise delivery within two days?" }))).toBe("choose")
    // The engine asks for itself, and the name of the thing is part of it.
    expect(formOf(asked({ class: "release", title: "May this be merged: Keep package.json small?", options: [{ id: "yes", label: "Merge", leadsTo: "It becomes part of the product." }, { id: "no", label: "Send back", leadsTo: "Nothing is merged." }] }))).toBe("choose")
  })
})

describe("the advice", () => {
  const said = (body: string, ...labels: string[]) => advisedIn(asked({ body, options: labels.map((label, i) => ({ id: String.fromCharCode(97 + i), label, leadsTo: "" })) }))
  it("is only marked when it begins with the very words of one answer", () => {
    expect(said("Show them with a note. People come back.", "Show them with a note", "Leave them out")).toBe("a")
    expect(said("Keep it, unless you no longer want the result.", "Cancel it", "Keep it")).toBe("b")
    expect(said("Keep approving, unless you have seen enough.", "Stop asking", "Keep asking")).toBeNull()
    expect(said("Yesterday it was fine.", "Yes", "No")).toBeNull()
    expect(said("Read the change first, and approve it only if you want it.", "Approve", "Send back")).toBeNull()
    expect(said("", "", "No")).toBeNull()
  })
  it("comes from the question itself as soon as it says so", () => {
    expect(advisedIn(asked({ advised: "b" } as Partial<Question>))).toBe("b")
    expect(advisedIn(asked({ advised: "z" } as Partial<Question>))).toBeNull()
  })
})

describe("own words", () => {
  it("are not enough where the engine does one of its own options", () => {
    const of = toAgree()
    expect(takesOwnWords(of)).toBe(false)
    expect(of.options.map((option) => takesNote(of, option))).toEqual([false, true])
  })
  it("are for every question without a choice", () => expect(takesOwnWords(asked({ options: [] }))).toBe(true))
})

describe("a list to agree with", () => {
  it("is taken out of the text of the engine", () => {
    expect(agreementIn(toAgree())).toEqual({
      open: ["It is measured on a phone with an ordinary line.", "The big picture at the top stays."],
      points: ["The start page is there within a second", "The big picture comes without a jump", "The page works while pictures are missing", "The basket can be used at once"],
      more: 0,
    })
    expect(formOf(toAgree())).toBe("agree")
  })
  it("knows a list without anything open, and one that is longer than the question", () => {
    const of = toAgree({ body: "Agree if these 41 behaviours are what you want. Nothing is planned or built before that, and it may spend at most $20.\n- One thing\n- Another thing\n- and 39 more" })
    expect(agreementIn(of)).toEqual({ open: [], points: ["One thing", "Another thing"], more: 39 })
  })
  it("does not take the names of who it is for, what will not be there and what is not promised for points", () => {
    const body = ["Agree if these 3 points are what you want. Nothing is made before you agree.", "You left this open, and it was read like this:", "- You set a password for your page", "This will not be there:", "· Customers cannot cancel their own bookings", "This is not promised:", "· Two people press at once. Nobody can try it",
      "What it will do:", "Your customers:", "- A time that is taken cannot be booked again", "- The time that you choose is shown", "You:", "- You can see who comes today"].join("\n")
    expect(agreementIn(toAgree({ body }))).toEqual({ open: ["You set a password for your page"], points: ["A time that is taken cannot be booked again", "The time that you choose is shown", "You can see who comes today"], more: 0 })
  })
  it("is an ordinary question when the text is another one", () => {
    for (const over of [{ body: "Agree?" }, { about: null }, { title: "Is this the right plan for: the start page?" }, { body: "Agree if these 0 behaviours are what you want." }]) expect(formOf(toAgree(over))).toBe("choose")
  })
})
