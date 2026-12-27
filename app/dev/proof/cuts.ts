// Proof of what calls/change.ts says: the line is broken at least two hundred times while something is changed, at every place
// where a line can break. Afterwards the factory is asked what it really has.
//
//   bun dev/proof/cuts.ts            CUTS=200  PORT=4602
//
// It holds when nothing is there twice, everything that was called done is there, and nothing that was called not done is.

import { startStand } from "../../../api/test/stand"
import { createCalls } from "../../src/calls/calls"
import { shelf } from "../../src/prefs"
import { createStore } from "../../src/store"
import { cutter, type Break } from "./cut"

const CUTS = Number(process.env.CUTS ?? 200)
const PORT = Number(process.env.PORT ?? 4602)
const SIDE_BY_SIDE = 20
const change = { project: "demo", change: "T1-06.1" }

const stand = await startStand({ port: PORT + 1 })
const owner = await stand.person("owner")
let cutting = true
const cuts = { question: 0, answer: 0, late: 0, looks: 0 }
const some = (from: number, to: number): number => from + Math.floor(Math.random() * (to - from))
const line = cutter(PORT, PORT + 1, (head): Break => {
  if (!cutting) return null
  if (head.startsWith("GET /api/v1/calls/")) {
    // Also the way to find out what became of it breaks now and then.
    if (Math.random() > 0.2) return null
    cuts.looks += 1
    return { at: "answer", bytes: some(1, 300) }
  }
  if (!head.startsWith("POST ")) return null
  const kind = (["question", "answer", "late"] as const)[some(0, 3)]!
  cuts[kind] += 1
  return kind === "late" ? { at: "late", ms: some(200, 1_500) } : { at: kind, bytes: kind === "question" ? some(1, 700) : some(1, 900) }
})

const calls = createCalls({ door: (path, init) => fetch(line.url + path, init), login: createStore({ token: owner.token }), shelf: shelf("proof"), onSignedOut: () => console.log("signed out") })
type End = { text: string; first: string; end: string }
const ends: End[] = []
async function one(i: number): Promise<void> {
  const text = `Remark ${i}`
  const heard = await calls.change("comments.add", { ...change, text })
  const end = heard.got === "unsure" ? await heard.end : heard
  ends.push({ text, first: heard.got, end: end.got === "no" ? end.why.code : end.got })
}

const began = Date.now()
let n = 0
await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => { while (cuts.question + cuts.answer + cuts.late < CUTS) await one(++n) }))
cutting = false
// What was kept somewhere in between has arrived by now.
await Bun.sleep(3_000)

const there = async (): Promise<Map<string, number>> => {
  const found = new Map<string, number>()
  for (let after: string | undefined; ; ) {
    const page = await stand.as("owner").call("comments.list", { ...change, limit: 200, ...(after ? { after } : {}) })
    for (const { body } of page.items) found.set(body, (found.get(body) ?? 0) + 1)
    if (!page.next) return found
    after = page.next
  }
}
const have = await there()
const twice = [...have].filter(([, times]) => times > 1)
const said = (end: string): End[] => ends.filter((each) => each.end === end)
const falseNo = ends.filter((each) => each.end !== "data" && have.has(each.text))
const falseYes = said("data").filter((each) => !have.has(each.text))
console.log(`${ends.length} changes, ${cuts.question + cuts.answer + cuts.late} breaks: ${cuts.question} in the question, ${cuts.answer} in the answer, ${cuts.late} with the question arriving later. ${cuts.looks} more while looking.`)
console.log(`Heard at once ${ends.filter((each) => each.first === "data").length}, first "we do not know yet" ${ends.filter((each) => each.first === "unsure").length}. In the end done ${said("data").length}, not done ${said("not-done").length}, other ${ends.length - said("data").length - said("not-done").length}. ${Math.round((Date.now() - began) / 1000)} s.`)
const others = [...new Set(ends.map((each) => each.end))].filter((end) => end !== "data" && end !== "not-done")
if (others.length) console.log(`Other: ${others.map((end) => `${end} ${said(end).length}`).join(", ")}.`)
console.log(`There twice: ${twice.length}. Called done and not there: ${falseYes.length}. Called not done and there: ${falseNo.length}.`)

// Whoever sends again what did not get through sends the same thing with the same number.
const missing = said("not-done")
for (const { text } of missing) await calls.change("comments.add", { ...change, text })
const after = await there()
const wrong = ends.filter((each) => after.get(each.text) !== 1)
console.log(`${missing.length} sent again. Now every one of ${ends.length} is there exactly once: ${wrong.length === 0 ? "yes" : `no, ${wrong.length} are not`}.`)

calls.stop()
line.stop()
await stand.stop()
const good = !twice.length && !falseNo.length && !falseYes.length && !wrong.length && ends.every((each) => each.end === "data" || each.end === "not-done")
console.log(good ? "It holds." : "It does not hold.")
process.exit(good ? 0 : 1)
