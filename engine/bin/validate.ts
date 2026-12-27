// Runs a product in a computer and has a model check the agreed behaviours.
// Exit code 0: all hold. 1: at least one does not. 2: something is not proven or cannot be tried.

import { randomBytes } from "node:crypto"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { loadRecipe } from "../src/computer/recipe.ts"
import { localDrivers, pickDriver } from "../src/computer/registry.ts"
import { freshComputers } from "../src/run/fresh.ts"
import { chooseTester, testerHelp, testerOptions } from "../src/validate/choose.ts"
import { loadContractFile } from "../src/validate/contract-file.ts"
import { sourceRevision } from "../src/validate/revision.ts"
import { forTerminal } from "../src/validate/terminal.ts"
import { costLine } from "../src/validate/used.ts"
import { defaultLimits, run } from "../src/validate/user-testing.ts"

const usage = `Usage: bun engine/bin/validate.ts <project folder> --contract <file> --harness <name> --model <name> [options]

  --contract    the agreed behaviours, as YAML or JSON
  --evidence    where the proof is kept (./evidence)
  --allow-host  a host the product may reach, when its recipe asks for it. Can be given more than once
  --zone        where the people of the product live, for example Europe/Amsterdam (the zone of this machine)
${testerHelp}`

// Everything is printed through these two, because much of it comes from the product or a model.
const say = (text: string, indent?: string) => console.log(forTerminal(text, indent))
const complain = (text: string) => console.error(forTerminal(text))

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      contract: { type: "string" },
      ...testerOptions,
      evidence: { type: "string", default: "evidence" },
      "allow-host": { type: "string", multiple: true, default: [] },
      zone: { type: "string", default: Intl.DateTimeFormat().resolvedOptions().timeZone },
    },
  })
  const [project] = positionals
  if (project === undefined || positionals.length > 1 || values.contract === undefined) throw new Error(usage)

  const tester = chooseTester(values, process.env)
  const source = resolve(project)
  const { assertions, commands } = await loadContractFile(resolve(values.contract))
  const recipe = await loadRecipe(source)
  const approvedHosts = values["allow-host"]
  const refused = recipe.allowHosts.filter((host) => !approvedHosts.includes(host))
  if (refused.length > 0) throw new Error(`The project asks for access to hosts that you have not allowed. To allow them, add: ${refused.map((host) => `--allow-host ${host}`).join(" ")}`)

  const driver = await pickDriver(localDrivers(), recipe)
  const revision = await sourceRevision(source, (path, reason) => say(`Left out: ${path}, because ${reason}.`))

  const stopping = new AbortController()
  const stop = () => stopping.abort()
  // The first signal ends the run in good order. A second one ends it at once.
  process.once("SIGINT", stop).once("SIGTERM", stop)

  say(`Starting the product in a computer without a network (${recipe.image})`)
  if (recipe.allowHosts.length > 0) say(`It may reach ${recipe.allowHosts.join(", ")}`)
  // As in the loop: whatever one behaviour leaves behind, or needs on another day, never reaches the next.
  const fresh = await freshComputers(async () => {
    const computer = await driver.create({ recipe, source, lease: `validate-${randomBytes(6).toString("hex")}`, approvedHosts })
    const close = () => computer.destroy()
    if ((await sourceRevision(source)) === revision) return { computer, close }
    await close()
    throw new Error("The project changed while it was being copied. Try again when nothing is writing to it.")
  }, Date.now)
  try {
    say(`Checking ${assertions.length} behaviours with ${tester.pick.model}, run by ${tester.pick.harness}`)
    const evidenceRoot = resolve(values.evidence)
    const titles = new Map(assertions.map((assertion) => [assertion.id, assertion.title]))
    const validation = await run(assertions, fresh.computer, {
      tester,
      revision,
      evidenceRoot,
      commands,
      secrets: {},
      limits: defaultLimits,
      signal: stopping.signal,
      zone: values.zone,
      onSpent: fresh.tried,
      onVerdict(verdict, used) {
        if (used) fresh.tried()
        say(`${verdict.result.toUpperCase().padEnd(9)}${verdict.assertion}  ${titles.get(verdict.assertion)}\n${verdict.observed}`, " ".repeat(9))
      },
    })
    const fault = fresh.fault()
    if (fault) throw fault

    const count = (result: string) => validation.verdicts.filter((verdict) => verdict.result === result).length
    const beyond = validation.verdicts.filter((verdict) => verdict.cannot !== undefined).length
    const { pictures, used } = validation.tester
    if (pictures?.seen === false) say(`This model cannot see pictures here, so what depends on how something looks is not proven. ${pictures.why}`)
    if (validation.discovered.length > 0) say("Also noticed:")
    for (const problem of validation.discovered) say(`- ${problem}`)
    say(`${count("pass")} hold, ${count("fail")} do not, ${count("unproven") - beyond} not proven${beyond ? `, ${beyond} cannot be tried here` : ""}. ${Math.round((validation.endedAt - validation.startedAt) / 1000)} s, ${costLine(used)}, ${validation.model}`)
    say(`Evidence (${validation.evidence.length} files): ${resolve(evidenceRoot, validation.id)}`)
    say(`Digest of its index: ${validation.indexDigest}`)
    if (stopping.signal.aborted) return 130
    return count("fail") > 0 ? 1 : count("unproven") > 0 ? 2 : 0
  } finally {
    await fresh.close()
  }
}

process.exitCode = await main().catch((error: Error) => {
  complain(error.message)
  return 2
})
