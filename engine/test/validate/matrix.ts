// Measures how reliably a real model judges: the delivered products must hold
// and every changed copy must fail on the behaviours it breaks, and on no other.
// This uses a real model and costs money, so it is not part of the tests.
//
//   bun engine/test/validate/matrix.ts --harness <name> --model <name> [--effort level] [--evidence folder] [--only name]... [--times number]
//
// --only can be given more than once. --times sets how often each case runs.
// Every finished run is also a line in results.jsonl, so a measurement can be
// made in parts and added up later.
//
// The environment settings are those of engine/bin/validate.ts.

import { appendFile, mkdir, readdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { fixture, makeVariant, variants } from "../../fixtures/variants.ts"
import { chooseTester, testerOptions } from "../../src/validate/choose.ts"
import { type EvidenceIndex, verifyEvidence } from "../../src/validate/evidence.ts"
import { costLine, type Used } from "../../src/validate/used.ts"

const goodRuns = 3
const variantRuns = 2

const { values } = parseArgs({
  options: { ...testerOptions, evidence: { type: "string", default: "evidence" }, only: { type: "string", multiple: true, default: [] }, times: { type: "string" } },
})
const wanted = values.times === undefined ? null : Number(values.times)
const strangers = values.only.filter((name) => !["web-list", "notes-cli", ...Object.keys(variants)].includes(name))
if ((wanted !== null && !(Number.isInteger(wanted) && wanted > 0)) || strangers.length > 0) {
  console.error(strangers.length > 0 ? `There is no case called ${strangers.join(", ")}.` : "--times needs a whole number above zero.")
  process.exit(2)
}
const pick = (() => {
  try {
    return chooseTester(values, process.env).pick
  } catch (error) {
    console.error((error as Error).message)
    process.exit(2)
  }
})()
// A folder of its own for every measurement. The broken copies stay next to their evidence.
const folder = join(resolve(values.evidence), `matrix-${pick.harness}-${pick.model.replace(/[^\w.-]/g, "-")}-${Date.now()}`)
await mkdir(join(folder, "sources"), { recursive: true })

const delivered = (["web-list", "notes-cli"] as const).map((project) => ({ name: project as string, project, breaks: [] as string[], either: [] as string[], times: wanted ?? goodRuns }))
const changed = Object.entries(variants).map(([name, { project, breaks, either = [] }]) => ({ name, project, breaks, either, times: wanted ?? variantRuns }))
const cases = [...delivered, ...changed].filter(({ name }) => values.only.length === 0 || values.only.includes(name))

const count = { right: 0, WRONG: 0, unproven: 0 }
const runs = () => count.right + count.WRONG + count.unproven
/** The same per behaviour. To pass what is broken is worse than to fail what is right, so they are counted apart. */
const verdictCount = { right: 0, "wrong pass": 0, "wrong fail": 0, unproven: 0, "cut off": 0, "either way": 0 }
type Kind = keyof typeof verdictCount
const judge = (result: string, broken: boolean): Kind => (result === (broken ? "fail" : "pass") ? "right" : result === "pass" ? "wrong pass" : "wrong fail")
/** A model or program that fell away says nothing about how well it judges. */
const unknown = (end: string | undefined): Kind => (end === "unavailable" || end === "crash" ? "cut off" : "unproven")
const total: Used = { billing: "metered", sessions: 0, unpriced: 0, fresh: 0, cached: 0, output: 0, usd: 0 }

async function measure({ name, project, breaks, either }: (typeof cases)[number], source: string, time: string): Promise<void> {
  const root = join(folder, `${name}-${time}`)
  const command = [process.execPath, join(import.meta.dir, "../../bin/validate.ts"), source]
  const options = ["--contract", `${fixture(project)}.contract.yaml`, "--harness", pick.harness, "--model", pick.model, "--effort", pick.effort, "--evidence", root]
  const child = Bun.spawn([...command, ...options], { stdout: "ignore", stderr: "pipe" })
  const [complaint] = await Promise.all([new Response(child.stderr).text(), child.exited])
  const [id] = await readdir(root).catch(() => [])
  if (id === undefined) throw new Error(`${name} did not run. ${complaint}`)
  const { run, steps, tester, ends = {} } = JSON.parse(await readFile(join(root, id, "index.json"), "utf8")) as EvidenceIndex
  if (Object.values(steps).every((list) => list.length === 0)) throw new Error(`No model answered. ${run.verdicts[0]?.observed}`)

  const faults = await verifyEvidence(join(root, id))
  const kindOf = ({ assertion, result }: (typeof run.verdicts)[number]): Kind => (result === "unproven" ? unknown(ends[assertion]?.why) : either.includes(assertion) ? "either way" : judge(result, breaks.includes(assertion)))
  const judged = run.verdicts.map((verdict) => ({ ...verdict, as: kindOf(verdict) }))
  for (const { as } of judged) verdictCount[as]++
  const surprises = judged.filter(({ as }) => as !== "right" && as !== "either way")
  // Not knowing is no wrong judgement, but it is no right one either.
  const outcome = faults.length > 0 || surprises.some(({ result }) => result !== "unproven") ? "WRONG" : surprises.length > 0 ? "unproven" : "right"
  count[outcome]++
  total.billing = tester.used.billing
  for (const key of ["sessions", "unpriced", "fresh", "cached", "output", "usd"] as const) total[key] += tester.used[key]
  const verdicts = run.verdicts.map(({ assertion, result }) => `${assertion.slice(-3)} ${result}`).join(", ")
  console.log(`${outcome}  ${name} ${time}  ${verdicts}  ${Math.round((run.endedAt - run.startedAt) / 1000)} s  ${costLine(tester.used)}  ${run.model}  ${join(root, id)}`)
  for (const { assertion, as, observed } of surprises) console.log(`       ${assertion} ${as}: ${observed}`)
  for (const fault of faults) console.log(`       ${fault}`)
  const line = { case: name, breaks, either, outcome, seconds: (run.endedAt - run.startedAt) / 1000, tester, verdicts: judged.map(({ assertion, result, as, observed }) => ({ assertion, result, as, observed })), faults, evidence: join(root, id) }
  await appendFile(join(folder, "results.jsonl"), `${JSON.stringify(line)}\n`)
}

try {
  for (const one of cases) {
    const { name, project, times } = one
    const source = name === project ? fixture(project) : join(folder, "sources", name)
    if (name !== project) await makeVariant(name, source)
    for (let time = 1; time <= times; time++) await measure(one, source, String(time))
  }
  console.log(`\n${count.right} of ${runs()} runs right, ${count.WRONG} wrong, ${count.unproven} not proven. ${costLine(total)}`)
  console.log(`Per behaviour: ${Object.entries(verdictCount).map(([what, times]) => `${times} ${what}`).join(", ")}`)
  process.exitCode = count.right < runs() ? 1 : 0
} catch (error) {
  console.error(`Stopped after ${runs()} runs, ${costLine(total)}. ${(error as Error).message}`)
  process.exitCode = 2
}
