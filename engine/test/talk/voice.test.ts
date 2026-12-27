// Voices reach whoever speaks in a colleague's name, and nobody who judges.

import { expect, test } from "bun:test"
import { systemText } from "../../src/context/crew"
import type { Role } from "../../src/contract"
import { crewOf } from "../../src/host"
import { OTHERS, TALK_RULES, TALK_LIMITS } from "../../src/talk/types"
import { closingFault, TALK_TOOLS } from "../../src/talk/tools"
import { voiceOf } from "../../src/talk/voice"
import { schemaFault } from "../../src/tools/schema"
import { crewOf as seatsOf } from "../context/helpers"

const mara = { is: "You are quick and practical.", sounds: ["Yep, that was me."], more: null }, plain = { is: "You are exact.", sounds: [], more: null }
const seats = seatsOf().seats, worker = (role: Role): string => seats[role].worker
const approved = { digest: "sha256:one", tree: "inside" as const, projects: [], crew: seats, manner: "", budgets: { goalUsd: 7 } }

test("a name has its voice, everybody else the line of the role, and nobody a voice of another role", () => {
  const crew = crewOf({ ...approved, workers: [{ name: worker("coder"), names: ["Mara", "Timo"], voices: { Mara: mara, [OTHERS]: plain } }], talk: TALK_RULES })
  expect([voiceOf(crew, "coder", "Mara"), voiceOf(crew, "coder", "Timo"), voiceOf(crew, "coder", "toString")]).toEqual([mara, plain, plain])
  expect(crew.names!.coder).toEqual(["Mara", "Timo"])
  expect(voiceOf({ ...crew, talk: { ...TALK_RULES, voices: false } }, "coder", "Mara")).toBeNull()
})
test("a factory that was approved before there were voices works as before", () => {
  const crew = crewOf(approved)
  expect(crew).toMatchObject({ seats, manner: "", language: null, talk: TALK_RULES })
  expect(voiceOf(crew, "coder", "Mara")).toBeNull()
})
test("no voice stands in what a session that judges is told", () => {
  const all = Object.fromEntries((Object.keys(seats) as Role[]).map(role => [role, { Hal: mara, [OTHERS]: mara }])), crew = { ...crewOf(approved), voices: all }
  for (const role of ["reviewer", "signer", "user_tester"] as const) expect(systemText(role, crew)).not.toContain(mara.is)
})
test("every tool for talking can be checked, and the last line of an exchange too", () => {
  expect(TALK_TOOLS.map(tool => schemaFault(tool.schema))).toEqual(TALK_TOOLS.map(() => null))
  const line = { about: "The old mail still goes out", text: "I stop the one with the old time.", answer: false }
  expect([closingFault(line, false), closingFault({ ...line, look_again: true }, true)]).toEqual([null, null])
  expect(closingFault({ ...line, look_again: true }, false)).toContain("look_again")
  expect(closingFault({ ...line, about: "x".repeat(TALK_LIMITS.lineChars + 1) }, true)).toContain("80")
})
