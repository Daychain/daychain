// The other half of bridge.test.ts: what an engine does, in a process of its own. It has
// the token and never a key. It speaks with the test in lines of JSON.

import { extendOver } from "../src/line"
import { session } from "./together"
import { grant } from "./connect/help"
import { workshop } from "./grow/help"

const [path, project] = process.argv.slice(2) as [string, string], lines = console[Symbol.asyncIterator](), say = (value: unknown): void => console.log(JSON.stringify(value))
const read = async (): Promise<any> => { const { value, done } = await lines.next(); return done ? null : JSON.parse(value as string) }
const { token, strange = false } = await read(), told: unknown[] = []
const engine = await extendOver(path, token, {
  project, about: () => ({ goal: "G1", person: "person:owner", strangers: strange }), ask: async (call, card) => { told.push({ asked: call, card: card.title }); return "Q1" }, keep: async (attempt, name, text) => { told.push({ kept: attempt, name, length: text.length }); return `ref ${attempt}/${name}` },
  workshop: workshop({ before: { T1: { passed: true, usd: 0.4 }, T2: { passed: true, usd: 0.4 } }, after: { T1: { passed: true, usd: 0.1, used: true }, T2: { passed: true, usd: 0.1, used: true } } }).shop,
}).catch(error => { say({ error: (error as Error).message }); process.exit(3) })
say({ ready: true })
for (let order = await read(); order; order = await read()) {
  const { attempt, role = "coder", task = "T1", call, args = {}, settle, answers, env } = order
  if (env) say({ env: JSON.stringify(process.env) })
  else if (settle) say(await engine.settle(settle, "yes", "person:owner"))
  else if (answers) say(await engine.answers(answers, { attempt, role }))
  else if (call) { const model = await session(engine, attempt, role, task); say({ names: model.names, answer: await model.call("tool_call", { name: call, args }), told: told.splice(0) }) }
  else say({ names: (await engine.tools(grant(attempt, role, task))).map(({ name }) => name) })
}
engine.close()
process.exit(0)
