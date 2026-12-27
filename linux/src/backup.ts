// `server:backup`: a copy of a factory that goes on working.

import { leftOut } from "./backup/manifest"
import { type Backup, backup, mb } from "./backup/run"
import { entry, Stop } from "./commands/entry"
import { theFactory } from "./commands/factories"
import { alone } from "./commands/lock"
import { machine, type Machine } from "./commands/machine"
import { exchangeOn } from "./update"
import { settle } from "./update/exchange"

export const backupWith = (makeServer: () => Machine, over: Partial<Backup> = {}) => entry({
  name: "server:backup", takes: "", about: "Copy a factory on this server to a new folder, and check the copy",
  more: "The factory goes on working. The copy holds the record, proof, memory, the branches of the projects, the settings and the factory's own key. It does not hold what server:secret stored, or the sign-ins of model programs. Keys that were stored in the app are in it, locked, and what opens them is not. What the factory signs its webhooks with is in it. It is not encrypted and has the conversations in it: treat it like a password, and keep a copy on another machine.",
  examples: ["sudo daychain server:backup"],
}, makeServer, async (context, server) => {
  const { terminal } = context, { card, where } = theFactory(context, server)
  return alone(where, async () => {
    const o = exchangeOn(server, where), before = await settle({ ...o, ...over })
    if (before) terminal.say(before)
    terminal.say(`Copying ${card.name}. This does not interrupt it.`)
    try {
      const data = await backup({ where, hands: o.hands, now: Date.now, step: o.step, ...over })
      terminal.say(`\nThe copy is whole. ${mb(data.bytes)} in:`)
      terminal.say(data.folder, 5)
      if (data.left.length) terminal.complain(leftOut(data.left))
      terminal.say("It has the conversations in it and is not encrypted: treat it like a password. Keep a copy on another machine.")
      terminal.say("Nobody can get a model key or a model sign-in out of it.")
      return { data }
    } catch (error) { throw new Stop(`There is no backup. ${(error as Error).message}`, 1) }
  })
})

export const command = backupWith(() => machine())
