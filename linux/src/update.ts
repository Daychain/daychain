// `server:update`: a new program for one factory, with a way back.

import { resolve } from "node:path"
import { shortOf } from "./backup/manifest"
import { agreed } from "./commands/ask"
import { clockIn } from "./commands/clock"
import { sayWhoIsOut } from "./commands/code"
import { entry, Stop } from "./commands/entry"
import { theFactory } from "./commands/factories"
import { alone, aloneAfter } from "./commands/lock"
import { machine, type Machine } from "./commands/machine"
import { renewCard, zoneOf } from "./commands/settings"
import type { Places, ServerContext, UpdateOutcome } from "./contract"
import { RELEASE_KEY } from "./program/release-key"
import { goBack } from "./update/back"
import { type Exchange, LIMITS, settle } from "./update/exchange"
import { handsBy } from "./update/hands"
import { goOn } from "./update/hold"
import { untilEnough } from "./update/person"
import { programOf } from "./update/programs"
import { type Update, update } from "./update/run"
import { serviceOf } from "./update/service"
import { goBackWith, type WayBack, wayBack } from "./update/way-back"

export const exchangeOn = (server: Machine, where: Places): Exchange => ({ where, service: serviceOf(server, where), hands: handsBy(where), handsOf: version => handsBy(where, [programOf(where, version)]), limits: LIMITS, step: () => {} })

export const updateWith = (makeServer: () => Machine, over: Partial<Update> = {}) => entry({
  name: "server:update", takes: "<file>", about: "Give a factory on this server a newer Daychain, or take the last update back",
  more: "Work goes on hold, and running steps finish first. When the new version does not come up, the old one comes back by itself. When it comes up and does not work well, go back with --back within a week: then the record is as it was before the update, and what the factory did since is not in it. The file is the released program for this server.",
  options: { back: { about: "Go back to the version from before the last update, with the data of then" } },
  examples: ["sudo daychain server:update ./daychain-linux-x64", "sudo daychain server:update --back"],
}, makeServer, async (context, server) => {
  const [file] = context.args, { terminal } = context, { card, where } = theFactory(context, server), back = context.options["back"] === true
  if (back === (file !== undefined)) throw new Stop("Say which file: sudo daychain server:update <file>. Or go back to the version from before the last update: sudo daychain server:update --back", 2)
  const wanted = back ? await sure(context, server, card.name, where) : null, person = untilEnough()
  try {
    return await alone(where, async () => {
      const o: Update = { ...exchangeOn(server, where), key: RELEASE_KEY, say: terminal.say, enough: person.enough, ...over }, before = await settle(o)
      if (before) terminal.say(before)
      server.changed = false
      if (wanted) {
        if (wayBack(where)?.id !== wanted.id) throw new Stop("Meanwhile something else changed this factory. Look at it with: sudo daychain server:status", 1)
        const { signedOut, ...said } = await goBack(o, wanted), data: UpdateOutcome = { ...said, shown: null }
        if (data.result !== "back") { terminal.complain(`\n${data.why}`); return { code: 1, data } }
        terminal.say(`\n${card.name} is back in Daychain ${data.to}, with its data from before the update.`)
        if (data.why) terminal.complain(data.why)
        terminal.say(goOn(where))
        return { data: { ...data, shown: await sayWhoIsOut(context, server, where, signedOut ?? "everyone") } }
      }
      const data: UpdateOutcome = { ...await update(o, resolve(file!)), shown: null }
      switch (data.result) {
        case "updated":
          await renewCard(server, where)
          terminal.say(`\n${card.name} runs Daychain ${data.to}.`)
          if (data.why) terminal.complain(data.why)
          else terminal.say(`If it does not work well, you can go back to ${data.from} within a week: ${goBackWith(card.short)}`)
          return { data }
        case "nothing-to-do": terminal.say(data.why); return { data }
        case "not-started": terminal.complain(`\n${data.why}`); return { code: 1, data }
        default: terminal.complain(`\n${card.name} runs Daychain ${data.from} as before, with all its data. ${data.why}`); return { code: 6, data }
      }
    })
  } finally { person.over() }
})

/** Asks once, with what it costs. */
async function sure({ terminal, flags }: ServerContext, server: Machine, name: string, where: Places): Promise<WayBack> {
  const back = wayBack(where)
  if (!back) throw new Stop("There is no way back for this factory. It is there for a week after an update, and goes when a backup is put back. An older Daychain cannot read the data of now.", 1)
  const costs = `${name} goes back from Daychain ${back.to} to ${back.from}, and to its data of ${clockIn(await zoneOf(server, where)).words(back.at)}. What it did since is then not in its record any more: conversations, tasks and decisions. Work that is in the branches of the projects stays there.`
  if (!flags.yes) {
    if (!terminal.interactive) throw new Stop(`${costs} Add --yes to say that you want it.`, 3)
    if (!(await agreed(terminal, `${costs} Do you want that?`))) throw new Stop("Nothing was changed.", 1)
  }
  return back
}

export const command = updateWith(() => machine())

/** `server:settle --factory <short>`: the server starts it with every update and restore, and when it starts itself. Gives the exit code. */
export async function settleCommand(o: Exchange): Promise<0 | 1> {
  try {
    console.log((await aloneAfter(o.where, () => settle(o))) ?? "There was nothing to finish or undo.")
    return 0
  } catch (error) {
    console.error(`${(error as Error).message} Try again with: sudo systemctl start daychain-settle@${shortOf(o.where)}.service`)
    return 1
  }
}
