// Who reads what you type: every rule, in the order in which they count.

import { describe, expect, it } from "vitest"
import { LAST_MS, named, PEOPLE, receiver, type Now, type Someone } from "./receiver"

const agent = (id: string, name: string): Someone => ({ id, name, kind: "agent" })
const person = (id: string, name: string): Someone => ({ id, name, kind: "person" })
const quin = agent("quin", "Quin"), mara = agent("coder-1", "Mara"), hal = agent("reviewer-2", "Hal"), zoe = agent("tester-1", "Zoë"), ada = agent("senior-1", "Ada"), adaB = agent("senior-2", "Ada B")
const eva = person("eva", "Eva"), ben = person("ben", "Ben")
const all = [eva, ben, quin, mara, hal, zoe, ada, adaB]
const NOW = 1_800_000_000_000

const who = (text: string, more: Partial<Now> = {}): string => {
  const whom = receiver({ text, among: all, crowd: false, now: NOW, ...more })
  if (whom.is === "agents") return whom.who.map(({ name }) => name).join("+")
  if (whom.is === "which") return `which ${whom.of.map(({ id }) => id).join("|")}`
  return whom.is === "many" ? "many" : ["people", ...whom.named.map(({ name }) => name)].join(" ")
}

describe("1. somebody you name", () => {
  it("is whoever the message begins with, however it is written", () => {
    expect(who("mara, how far are you")).toBe("Mara")
    expect(who("Mara how far are you")).toBe("Mara")
    expect(who("  MARA: stop")).toBe("Mara")
    expect(who("Hi Mara, how far are you?")).toBe("Mara")
    expect(who("mara")).toBe("Mara")
    expect(who("zoe is that right?")).toBe("Zoë")
  })
  it("is whoever stands behind an @, anywhere", () => {
    expect(who("Is that right, @Hal?")).toBe("Hal")
    expect(who("(@hal)")).toBe("Hal")
    expect(who("@Mara你好")).toBe("Mara")
    expect(who("write to me at eva@hal.example")).toBe("Quin")
  })
  it("is not somebody whom the message is only about", () => {
    expect(who("Is Mara done?")).toBe("Quin")
    expect(who("Marathon is on Sunday")).toBe("Quin")
    expect(who("Mara's page is too slow")).toBe("Quin")
    expect(who("I asked mara already")).toBe("Quin")
  })
  it("takes the longest name", () => {
    expect(who("Ada B, how far are you")).toBe("Ada B")
    expect(who("Ada, but how")).toBe("Ada")
    expect(who("@Ada B and more")).toBe("Ada B")
  })
  it("can be two or three, each once, and no more", () => {
    expect(who("Mara and Hal, are you done?")).toBe("Mara+Hal")
    expect(who("Mara, Hal, are you done?")).toBe("Mara+Hal")
    expect(who("Mara, Hal said it works")).toBe("Mara")
    expect(who("Mara, ask @Hal and @Mara")).toBe("Mara+Hal")
    expect(who("@Mara @Hal @Quin what do you think")).toBe("Mara+Hal+Quin")
    expect(who("@Mara @Hal @Quin @Ada what do you think")).toBe("many")
  })
  it("counts more than the name in the field, also in somebody's own room", () => {
    expect(who("@Hal can you look?", { host: "coder-1" })).toBe("Hal")
    expect(who("@Hal can you look?", { picked: "coder-1" })).toBe("Hal")
    expect(who("@Hal can you look?", { thread: "coder-1", last: { who: "coder-1", at: NOW } })).toBe("Hal")
  })
  it("asks when two are possible, and then goes by the choice", () => {
    const twins = [...all, person("mara-2", "Mara")]
    expect(who("mara, how far are you", { among: twins })).toBe("which coder-1|mara-2")
    expect(who("mara, how far are you", { among: twins, picked: "coder-1" })).toBe("Mara")
    expect(who("mara, how far are you", { among: twins, picked: "mara-2" })).toBe("people Mara")
    // The other one was pressed away.
    expect(who("mara, how far are you", { among: twins, away: ["mara-2"] })).toBe("Mara")
  })
  it("is nobody any more once it was pressed away", () => {
    expect(who("mara, how far are you", { away: ["coder-1"] })).toBe("Quin")
    expect(who("mara, how far are you", { away: ["coder-1"], crowd: true })).toBe("people")
  })
  it("is only a call when it is a person", () => {
    expect(who("@Ben can you look?")).toBe("people Ben")
    expect(who("Ben, can you ask @Mara?", { crowd: true })).toBe("Mara")
  })
})

describe("2. in an answer and in a thread", () => {
  it("is whoever answered last there, or works on it", () => {
    expect(who("And now?", { thread: "coder-1" })).toBe("Mara")
    expect(who("And now?", { thread: "coder-1", last: { who: "reviewer-2", at: NOW } })).toBe("Mara")
    expect(who("And now?", { thread: "coder-1", crowd: true })).toBe("Mara")
  })
  it("is whoever wrote what you answer", () => {
    expect(who("Why?", { answers: "quin", crowd: true })).toBe("Quin")
    expect(who("Why?", { answers: "reviewer-2", thread: "coder-1" })).toBe("Hal")
  })
  it("is nobody when a person spoke last", () => {
    expect(who("I agree", { thread: "ben", crowd: true })).toBe("people")
    expect(who("I agree", { answers: "ben", crowd: true, last: { who: "coder-1", at: NOW } })).toBe("people")
  })
})

describe("3. whoever you wrote to last", () => {
  const last = { who: "coder-1", at: NOW - 60_000 }
  it("stays for 30 minutes, or until you press the name away", () => {
    expect(who("And the mail?", { last })).toBe("Mara")
    expect(who("And the mail?", { last: { ...last, at: NOW - LAST_MS } })).toBe("Quin")
    expect(who("And the mail?", { last, away: ["coder-1"] })).toBe("Quin")
  })
  it("ends among people when somebody else spoke in between", () => {
    expect(who("And the mail?", { last, crowd: true })).toBe("Mara")
    expect(who("And the mail?", { last: { ...last, since: true }, crowd: true })).toBe("people")
    expect(who("And the mail?", { last: { ...last, since: true } })).toBe("Mara")
  })
  it("is no longer there when she left the team", () => {
    expect(who("And the mail?", { last: { who: "coder-9", at: NOW } })).toBe("Quin")
  })
})

describe("4. Quin, and nobody among people", () => {
  it("is Quin when you are alone with the team", () => expect(who("How does it look?")).toBe("Quin"))
  it("is nobody with two or more people, unless you choose somebody", () => {
    expect(who("How does it look?", { crowd: true })).toBe("people")
    expect(who("How does it look?", { crowd: true, picked: "quin" })).toBe("Quin")
    expect(who("quin, how does it look?", { crowd: true })).toBe("Quin")
  })
  it("can be nobody because you say so", () => expect(who("Note to myself", { picked: PEOPLE })).toBe("people"))
  it("is whose room it is", () => {
    expect(who("How far are you?", { host: "coder-1", crowd: true })).toBe("Mara")
    expect(who("How far are you?", { host: "quin", crowd: true })).toBe("Quin")
  })
  it("is never an agent in a talk between people", () => {
    expect(who("@Mara, look", { closed: true, among: [eva, ben], crowd: true })).toBe("people")
    expect(who("Quin, look", { closed: true, crowd: true, picked: "quin", among: [eva, ben] })).toBe("people")
    expect(who("@Ben look", { closed: true, crowd: true, among: [eva, ben] })).toBe("people Ben")
  })
})

it("finds names without looking at the whole list twice for each letter", () => {
  const many = Array.from({ length: 300 }, (_, i) => agent(`a${i}`, `Name ${i}`))
  const from = performance.now()
  for (let i = 0; i < 200; i++) named(`Name 299, ${"what do you think of this ".repeat(20)}`, many)
  expect(performance.now() - from).toBeLessThan(1_500)
})
