// `server:restore`: puts a backup back, beside the present data.

import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { leftOut, readManifest } from "./backup/manifest"
import { agreed } from "./commands/ask"
import { clockIn } from "./commands/clock"
import { sayWhoIsOut } from "./commands/code"
import { entry, Stop } from "./commands/entry"
import { theFactory } from "./commands/factories"
import { alone } from "./commands/lock"
import { machine, type Machine } from "./commands/machine"
import { renewCard, secretNames, zoneOf } from "./commands/settings"
import type { RestoreOutcome } from "./contract"
import { type Restore, restore, WentBack } from "./restore/run"
import { exchangeOn } from "./update"
import { settle } from "./update/exchange"
import { goOn } from "./update/hold"
import { untilEnough } from "./update/person"

export const restoreWith = (makeServer: () => Machine, over: Partial<Restore> = {}) => entry({
  name: "server:restore", takes: "<backup>", about: "Put a backup of a factory back in place",
  more: "The factory then waits until an owner presses Go on in the app, because what happened outside since the backup is not in it. The data of now is kept beside it. Devices that were signed out since stay out. A backup of another server works too, when the factory has the same short name there: how much memory it gets and how it is reached stays as it is here.",
  examples: ["sudo daychain server:restore 2027-01-05-060000", "sudo daychain server:restore /mnt/copies/2027-01-05-060000"],
}, makeServer, async (context, server) => {
  const [named] = context.args, { terminal, flags } = context, { card, where } = theFactory(context, server)
  if (named === undefined) throw new Stop(`Say which backup: sudo daychain server:restore <backup>. They are in ${where.backups}.`, 2)
  const here = join(where.backups, named), folder = !named.includes("/") && existsSync(here) ? here : resolve(named), { made, secrets, files, left = [] } = readManifest(folder), then = clockIn(await zoneOf(server, where)).words(made)
  if (!flags.yes) {
    if (!terminal.interactive) throw new Stop("This takes the factory back in time. Add --yes to say that you want it.", 3)
    if (!(await agreed(terminal, `${card.name} goes back to ${then}, with the backup in ${folder}. The data of now is kept beside it.${left.length ? ` ${leftOut(left)}` : ""} Do you want that?`))) throw new Stop("Nothing was changed.", 1)
  }
  const person = untilEnough()
  try {
    return await alone(where, async () => {
      const o: Restore = { ...exchangeOn(server, where), say: terminal.say, enough: person.enough, ...over }, before = await settle(o)
      if (before) terminal.say(before)
      server.changed = false
      const { but, ...done } = await restore(o, folder).catch(error => { throw error instanceof WentBack ? new Stop(error.message, 6) : error })
      await renewCard(server, where)
      const missing = secrets.filter(name => !secretNames(where).includes(name))
      terminal.say(`\n${card.name} is back at ${then}.`)
      if (but) terminal.complain(`The backup is in place, but ${but}. See: sudo daychain server:status`)
      terminal.say(goOn(where))
      if (done.keptBefore) terminal.say(`The data from before is kept in ${join(where.data, done.keptBefore)}. Remove it when you are sure that you do not need it.`)
      if (missing.length) {
        terminal.say(`Secrets are in no backup, and this server does not have ${missing.join(", ")}. Store each of them with:`)
        terminal.say(`sudo daychain server:secret <name> --factory ${card.short}`, 5)
        terminal.say("Model programs that were signed in with a plan have to be signed in here too.")
      }
      if (done.keysLost) terminal.say(`The keys that were stored in the app are closed on this server, because what opens them is in no backup. ${"vault/vault.word" in files ? "The recovery word opens them, in the app or with: daychain backups:open-keys" : "This copy has no recovery word, so store them again in the app."}`)
      return { data: { ...done, missing, shown: await sayWhoIsOut(context, server, where, done.signedOut) } satisfies RestoreOutcome }
    })
  } finally { person.over() }
})

export const command = restoreWith(() => machine())
