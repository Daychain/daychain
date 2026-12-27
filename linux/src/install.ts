// `server:install`: makes a factory on this server. It shows what is missing or what it will do, asks once, and can be run again after any interruption.

import { existsSync } from "node:fs"
import { agreed } from "./commands/ask"
import { addressOf, makeCode, sayCode } from "./commands/code"
import { entry, explain, Stop } from "./commands/entry"
import { isOff, removedNote } from "./commands/factories"
import { alone, aloneOnServer } from "./commands/lock"
import type { Machine } from "./commands/machine"
import { ask, stateOf } from "./commands/service"
import { settleFirst } from "./commands/settle"
import { checkServer } from "./checks"
import { type CheckLine, type InstallPlan, places, type ServerContext } from "./contract"
import { chooseAll, readKept, whichFactory } from "./install/choices"
import { keep, type Program, type Step, steps } from "./install/steps"

export const install = (makeServer: () => Machine, program: () => Program | null) => entry({
  name: "server:install", takes: "", about: "Set up a factory on this Linux server",
  more: "It looks at the server, shows what it will do and asks once. It installs no other programs. Run it again when it was interrupted, or to change the name, the memory or the time zone.",
  options: {
    name: { takes: "<name>", about: "What the factory is called. The name of this server when left out" },
    memory: { takes: "<GB>", about: "The memory that all its computers may use together. 40% of this server when left out" },
    zone: { takes: "<zone>", about: "The time zone that its daily limit follows, for example Europe/Amsterdam. That of this server when left out" },
    login: { takes: "<name>", about: "The login with which you come in over SSH. The one that ran sudo when left out" },
    owner: { takes: "<name>", about: "The name of the first owner. That of the login when left out" },
  },
  examples: ["sudo daychain server:install", 'sudo daychain server:install --factory acme --name "Acme shop" --memory 8 --zone Europe/Amsterdam'],
}, makeServer, async (context, server) => {
  const { terminal, flags } = context, own = program()
  if (!own) throw new Stop("Only the finished program for Linux can install itself. This one runs from its sources. Build it with linux/build.sh.", 2)
  terminal.say("Looking at this server...")
  const short = whichFactory(context, server), where = places(short, server.root), choices = await chooseAll(context, server, short)
  const checks = await checkServer(server, where), all = steps(server, short, choices, own, terminal.say), open = await notDone(all)
  const plan: InstallPlan = { checks, will: open.map(({ will }) => will), login: choices.login, shown: null }

  if (!sayChecks(terminal, checks) && open.length) {
    terminal.say("\nNothing was changed. Put this right, then type the same command again.")
    return { code: 1, data: plan }
  }
  if (open.length) {
    sayPlan(terminal, short, plan)
    if (isOff(server, short)) terminal.say("\nIt was taken off this server before. Its data is still there, and it goes on with it.")
    if (!flags.yes && !(terminal.interactive && await agreed(terminal, "Go ahead?"))) {
      terminal.say(terminal.interactive ? "\nNothing was changed." : "\nNothing was changed. Add --yes to go ahead.")
      return { code: terminal.interactive ? 1 : 3, data: plan }
    }
    terminal.say()
  } else terminal.say(`\nThe factory "${choices.name}" is set up already. Here is a new code.`)

  try {
    for (const folder of [where.admin.slice(0, where.admin.lastIndexOf("/")), where.admin]) await server.folder(folder, 0o700, "root", "root")
    return await aloneOnServer(where, () => alone(where, async () => {
      // Two people, or two terminals, may have been asked at the same time, and both got the same memory promised.
      if ((await chooseAll(context, server, short)).computersMb !== choices.computersMb) throw new Stop("Meanwhile something else was set up on this server, and there is less memory left than the plan says. Type the same command again to see the new plan.", 1)
      if (existsSync(removedNote(where))) await server.remove(removedNote(where))
      await settleFirst(server, where, terminal.say)
      if (open.length) keep(server, where, { ...choices, open: true, restart: readKept(where)?.restart ?? false })
      for (const step of all) if (!(await step.done())) {
        await step.act()
        const number = plan.will.indexOf(step.will) + 1
        if (number) terminal.say(`Step ${number} of ${plan.will.length} is done.`)
      }
      const kept = readKept(where)
      if (kept?.open) keep(server, where, { ...kept, open: false })
      const first = (await stateOf(where))?.owners[0] ?? await ask(where, "POST /admin/first-owner", { name: choices.owner })
      const shown = await makeCode(server, where, { device: first.id })
      sayCode(context, where, shown, await addressOf(server, choices.login))
      return { data: { ...plan, shown } }
    }))
  } catch (error) {
    const { code, said } = explain(error, server)
    if (!flags.json) terminal.complain(`\n${said}`)
    return { code, data: { ...plan, error: said } }
  }
})

async function notDone(all: Step[]): Promise<Step[]> {
  const open: Step[] = []
  for (const step of all) if (!(await step.done())) open.push(step)
  return open
}

/** Gives whether everything that has to be there is there. */
function sayChecks(terminal: ServerContext["terminal"], checks: CheckLine[]): boolean {
  const good = checks.filter(({ ok }) => ok), missing = checks.filter(({ ok, must }) => !ok && must), without = checks.filter(({ ok, must }) => !ok && !must)
  terminal.say(`\nThis server has: ${good.map(({ what, found }) => `${what} ${found}`).join(", ")}.`)
  for (const { what, found, needs, fix } of missing) {
    terminal.say(`\nMissing: ${what}. Here: ${found}. Needed: ${needs}.`)
    if (fix) terminal.say(`Type: ${fix}`, 4)
  }
  for (const { what, found, needs } of without) terminal.say(`${what}: ${found}. Needed ${needs}.`)
  return !missing.length
}

function sayPlan(terminal: ServerContext["terminal"], short: string, { will }: InstallPlan): void {
  terminal.say(`\nThis will set up the factory "${short}":`)
  will.forEach((line, i) => terminal.say(`${i + 1}. ${line}`, 4))
  terminal.say("\nThen it shows a code, with which the app on your computer signs in as the first owner. Nothing else is installed or changed. The factory starts sealed computers with Docker, and whoever controls Docker controls the whole server. So use this server for nothing else.")
}
