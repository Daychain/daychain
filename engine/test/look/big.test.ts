// A year of work. What is asked for has to come as fast on its last day as on its first.

import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { SPLITS } from "../../src/look/usage"
import { PERSON, routeOf, spec, T0 } from "../core/helpers"
import { cleanUp, looking } from "./support"

afterAll(cleanUp)
const GOALS = 400, TASKS = 6_000, ATTEMPTS = 40_000, EVENTS = 100_000, COMMANDS = 30_000, QUESTIONS = 3_000, DAY = 86_400_000, START = T0 - 365 * DAY
/** The engine works in the same process, so a reading must not hold it up for longer than a blink. */
const MOST_MS = 250

test("with a year of work every reading comes in parts and at once", async () => {
  const w = looking(), { tasks } = await w.running([{ paths: ["src/z.ts"] }]), db = new Database(w.file), at = (n: number, of: number): number => START + Math.floor((n / of) * 365 * DAY), route = JSON.stringify(routeOf())
  db.transaction(() => {
    const add = (table: string, columns: string, count: number, row: (n: number) => unknown[]): void => { const into = db.query(`INSERT INTO ${table}(${columns}) VALUES(${columns.split(",").map(() => "?").join(",")})`); for (let n = 0; n < count; n++) into.run(...row(n) as never[]) }
    add("goal", "title,body,state,budget,by,created", GOALS, n => [`Goal ${n}`, "x".repeat(400), n < GOALS - 5 ? "done" : "running", 100, n % 3 ? PERSON : `person:desk.for.p${n % 20}`, at(n, GOALS)])
    add("contract", "goal,version,frozen_at,digest,assertions", GOALS, n => [n + 2, 1, 1, "d", "[]"])
    const goalOf = (n: number, of: number): number => 2 + Math.floor((n / of) * GOALS)
    add("task", "goal,spec,status,stage,position,updated", TASKS, n => [goalOf(n, TASKS), JSON.stringify(spec({ title: `Task ${n}`, goal: "y".repeat(500) })), n < TASKS - 60 ? "done" : "todo", n < TASKS - 60 ? "merged" : "code", n + 10, at(n, TASKS) + DAY])
    add("attempt", "goal,task,stage,role,seat,harness,model,effort,route,outcome,reason,started,ended", ATTEMPTS, n => { const task = Math.floor((n / ATTEMPTS) * TASKS); return [goalOf(task, TASKS), task + 2, "code", n % 4 ? "coder" : "reviewer", `coder-${n}`, "h", n % 2 ? "small" : "big", "low", route, n % 5 ? "accepted" : "refused", n % 5 ? null : "review", at(n, ATTEMPTS), at(n, ATTEMPTS) + 60_000] })
    add("spend", "attempt,day,billing,fresh,cached,output,cost", ATTEMPTS, n => [n + 1, at(n, ATTEMPTS) - (at(n, ATTEMPTS) % DAY), "metered", 1000, 500, 100, 0.25])
    add("event", "at,type,ref,text", EVENTS, n => [at(n, EVENTS), "task", `T${n % TASKS}`, `News ${n}`])
    add("command", "at,actor,kind,body,ok,note", COMMANDS, n => { const question = n % 10 === 0 && n / 10 < QUESTIONS ? n / 10 + 1 : null; return [at(n, COMMANDS), PERSON, question ? "question.answer" : "message.send", JSON.stringify(question ? { kind: "question.answer", question: `Q${question}`, option: "yes", text: "" } : { kind: "message.send", task: "T1", to: [], body: "z".repeat(300) }), 1, "Done."] })
    add("question", "class,goal,task,question,advice,options,effects,topic,state,answer,answered,at", QUESTIONS, n => ["legal", goalOf(n, QUESTIONS), null, "May we?", "Yes.", "[]", "{}", `t${n}`, "answered", "yes", at(n, QUESTIONS) + 1, at(n, QUESTIONS)])
  }).immediate()
  db.close()

  const slow: string[] = [], timed = async <T>(name: string, work: () => T | Promise<T>): Promise<T> => {
    // The best of a few: the machine may be busy with something else, and that says nothing about the reading.
    let took = Infinity, found = await work()
    for (let round = 0; round < 4 && (round < 1 || took > MOST_MS); round++) { const began = performance.now(); found = await work(); took = Math.min(took, performance.now() - began) }
    if (process.env.TIMES) console.log(`${took.toFixed(1).padStart(8)} ms  ${name}`)
    if (took > MOST_MS) slow.push(`${name} took ${Math.round(took)} ms`)
    return found
  }
  const month = { from: T0 - 30 * DAY, to: T0 }
  expect(await timed("waiting", () => w.look.waiting({ limit: 50 }))).toHaveLength(50)
  expect(await timed("why", () => w.look.why(tasks[0]!))).toMatchObject({ id: tasks[0]! })
  expect(await timed("commands", () => w.look.commands({ limit: 100 }))).toHaveLength(100)
  expect(await timed("commands, long ago", () => w.look.commands({ limit: 100, before: 500 }))).toHaveLength(100)
  const questions = await timed("questions", () => w.look.questions({ limit: 100 }))
  expect(questions).toHaveLength(100)
  expect(questions[0]!.answered).toMatchObject({ by: PERSON, option: "yes", state: "continued" })
  expect(await timed("questions, long ago", () => w.look.questions({ limit: 100, before: 200, state: "answered" }))).toHaveLength(100)
  expect(await timed("one question", () => w.look.question("Q5"))).toMatchObject({ id: "Q5", answered: { by: PERSON } })
  for (const by of SPLITS) expect((await timed(`split by ${by}`, () => w.look.split(by, {}, 100))).cost).toBe(ATTEMPTS * 0.25)
  expect((await timed("split of a month", () => w.look.split("goal", month, 100))).parts.length).toBeGreaterThan(20)
  expect((await timed("forecast", () => w.look.forecast())).from).toBe(500)
  expect((await timed("outcomes of a month", () => w.look.outcomes(month.from, month.to))).merges).toBeGreaterThan(400)
  expect((await timed("outcomes of all", () => w.look.outcomes(0, Number.MAX_SAFE_INTEGER))).merges).toBe(TASKS - 60)
  expect(slow).toEqual([])
  w.close()
}, 60_000)
