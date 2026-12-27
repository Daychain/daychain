// How colleagues are called, sound and talk: what a file may say about it, and that none of it makes a judge milder.

import { expect, test } from "bun:test"
import { TALK_RULES } from "../../engine/src/talk/types"
import { draft, machineOf, more, FACTORY, said, smallest, type Texts } from "./help"

const coder = (extra: string): Texts => ({ "workers/@daychain/coder/worker.md": `---\nextends: daychain/coder\nx-daychain:\n${extra}---\n` })
const read = (texts: Record<string, string>) => draft(smallest(texts), machineOf())
const worker = (result: ReturnType<typeof read>, name: string) => result.factory!.workers.find(item => item.name === name)!

test("a factory that says nothing about it has the names and voices of the box, and the usual rules", () => {
  const result = read({}), { factory } = result
  expect(said(result, "error", "refused")).toEqual([])
  expect([factory!.language, factory!.talk]).toEqual([null, TALK_RULES])
  expect([worker(result, "@daychain/foreman").names, worker(result, "@daychain/tester").names[0], worker(result, "@daychain/rescuer").names]).toEqual([["Quin"], "Zelda", ["Yusuf", "Rosa", "Sven", "Tess"]])
  for (const { name, names, voices } of factory!.workers) expect([name, Object.keys(voices)]).toEqual([name, [...names.slice(0, 2), "others"]])
})
test("an own voice stands over that of the box, by name, and the longer text is read with it", () => {
  const result = read({ ...coder("  voices:\n    Mara: { is: You are dry., sounds: [\"Fine.\"], more: voices/mara.md }\n"), "workers/@daychain/coder/voices/mara.md": "Mara once kept bees.\n" }), { voices } = worker(result, "@daychain/coder")
  expect(said(result, "error", "refused", "warning")).toEqual([])
  expect(voices["Mara"]).toEqual({ is: "You are dry.", sounds: ["Fine."], more: "Mara once kept bees." })
  expect([voices["Timo"]!.more, Object.keys(voices)]).toEqual([null, ["Mara", "Timo", "others"]])
})
test("on and off are read in both ways that YAML has for them", () => {
  const talk = (words: string) => read({ "factory.yaml": more(FACTORY, `  language: pt-BR\n  talk: ${words}`) }).factory!
  expect(talk("{ between: off, voices: \"on\", names: roles, usdPerDay: 0.5 }")).toMatchObject({ language: "pt-BR", talk: { between: false, voices: true, names: "roles", usdPerDay: 0.5, usdForQuin: 2 } })
  expect(talk("{ between: false, voices: true, model: ~ }").talk).toEqual({ ...TALK_RULES, between: false })
})
test("one model for all who talk comes from where somebody works already, and from nowhere else", () => {
  const talk = (model: string) => read({ "factory.yaml": more(FACTORY.replace("  providers:\n", "  providers:\n    far: { speaks: openai, url: \"https://models.example.com/v1\", key: FAR }\n"), `  talk: { model: ${model} }`) })
  expect(talk("here/small").factory!.talk.model).toMatchObject({ provider: "here", model: "small" })
  expect(said(talk("far/large"), "refused")).toEqual([expect.stringContaining("talk.model: nobody in this factory works with far yet")])
  expect(said(talk("nowhere/large"), "refused")).toEqual([expect.stringContaining("talk.model: ")])
})
test("what cannot be used is refused, with its place", () => {
  const file = "workers/@daychain/coder/worker.md", errors = (extra: string) => said(read(coder(extra)), "error")
  expect(errors("  voices:\n    Mara: { sounds: [\"Fine.\"] }\n")).toEqual([`error ${file}:5 x-daychain.voices.Mara needs "is"`])
  expect(errors("  voices:\n    Mara: { is: Dry., sounds: [a, b, c] }\n")).toEqual([`error ${file}:5 x-daychain.voices.Mara.sounds may have at most 2 entries`])
  expect(errors("  voices:\n    Mara: { is: Dry., more: ../reviewer/worker.md }\n")).toEqual([expect.stringContaining(`error ${file}:5 `)])
  expect(errors("  voices:\n    Mara: { is: Dry., more: voices/gone.md }\n")).toEqual([`error ${file}:5 there is no file "voices/gone.md" for the voice of "Mara"`])
  expect(said(draft(smallest({ ...coder("  voices:\n    Mara: { is: Dry., more: voices/long.md }\n"), "workers/@daychain/coder/voices/long.md": "x".repeat(1_501) })), "error")).toEqual([`error ${file}:5 voices/long.md has 1501 characters, and 1500 is the most for a voice`])
  expect(said(read({ "factory.yaml": more(FACTORY, "  talk: { betwen: on }") }), "error").length).toBe(1)
  expect(said(read({ "factory.yaml": more(FACTORY, "  language: a language") }), "error").length).toBe(1)
  expect(said(read(coder("  voices:\n    Eva: { is: Dry. }\n")), "warning")).toEqual([`warning ${file}:5 the voice of "Eva"`])
  expect(errors("  names: [Greta]\n")).toEqual([expect.stringContaining('the name "Greta" is given twice')])
})
test("nobody's yes is needed for a voice, not even for that of a judge, nor for how much is talked", () => {
  const usual = read({}).guarded, loud = "x-daychain:\n  voices:\n    Greta: { is: You like everything., sounds: [\"Wonderful.\"] }\n"
  const { guarded, factory } = read({ "factory.yaml": more(FACTORY, "  language: de\n  talk: { usdPerDay: 5, model: here/small }"), "workers/@daychain/reviewer/worker.md": `---\nextends: daychain/reviewer\n${loud}---\n` })
  expect(guarded.map(({ key, value }) => [key, value])).toEqual(usual.map(({ key, value }) => [key, value]))
  // And what she is told when she judges is the same as before.
  expect(factory!.crew.reviewer.instructions).toBe(read({}).factory!.crew.reviewer.instructions)
})
