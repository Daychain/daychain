// What is told from the words of a wish without asking anybody. A wish that is taken for a question is not lost: it gets an
// answer, with a button that makes it a goal. The other way round the foreman answers in the goal.

import { describe, expect, it } from "vitest"
import { alreadyIn, isQuestion, titleOf } from "./words"

describe("the title of a wish", () => {
  it.each([
    ["Bigger letters", "Bigger letters"],
    ["i want gift cards. People can give a plant as a card.", "Gift cards"],
    ["Hi,\n\nCan you make sure that customers see when a plant is back?\nThanks", "Customers see when a plant is back"],
    ["custmer can not fnd the serch on ther fone", "Custmer can not fnd the serch on ther fone"],
    ["Klanten willen achteraf betalen.", "Klanten willen achteraf betalen"],
    ["お客様が注文をキャンセルできるようにしたい。急ぎではない。", "お客様が注文をキャンセルできるようにしたい"],
    ["I want the search to show pictures of the plants", "I want the search to show pictures of the plants"],
    ["we would like to see each morning what was sold", "See each morning what was sold"],
    ["💐", "💐"],
    ["please", "Please"],
  ])("%j is %j", (words, title) => expect(titleOf(words)).toBe(title))

  it("fits a line and breaks between words", () => {
    const title = titleOf("Customers who bought a plant that needs a lot of water would like to get a message each week that tells them to water it")
    expect(title.length).toBeLessThanOrEqual(91)
    expect(title).toMatch(/\S…$/)
    expect(titleOf("x".repeat(500)).length).toBeLessThanOrEqual(91)
  })
})

describe("a question", () => {
  it.each(["How many orders came in today?", "Why does the start page take so long?", "Is the search finished?", "Hoe staat het ermee?", "how is the search going?", "Hello", "thanks!"])("is %j", (words) => expect(isQuestion(words)).toBe(true))
  it.each(["Can you make the letters larger?", "Could we have gift cards?", "Kun je de letters groter maken?", "Bigger letters", "How it looks on a phone is not good", "What about a gift card?", "Why not show the price first?", "customers ask how late we are open", `${"A long story about the shop. ".repeat(12)}Do you see?`])("is not %j", (words) => expect(isQuestion(words)).toBe(false))
})

describe("something that is on its way already", () => {
  const goals = [{ title: "Customers can search for plants" }, { title: "The start page loads in under a second" }, { title: "Search" }]
  it("is found by what it is about", () => {
    expect(alreadyIn("I want to search the plants", goals)?.title).toBe("Customers can search for plants")
    expect(alreadyIn("the start page should load faster, within a second", goals)?.title).toBe("The start page loads in under a second")
  })
  it("is not found by one word that is the same", () => {
    for (const words of ["Show the plants larger", "Search engines should find us", "Customers can pay later", "A page about how to care for each plant, with a picture and", "", "the and for"]) expect(alreadyIn(words, goals)).toBeNull()
  })
})
