// `server:invite`: a code for a further device of an owner, or for a new owner. It is also the way back for an only owner who lost their device.

import { chosen } from "./commands/ask"
import { addressOf, makeCode, sayCode } from "./commands/code"
import { entry, Stop, textOf } from "./commands/entry"
import { theFactory } from "./commands/factories"
import type { Machine } from "./commands/machine"
import { ask, stateOf, unitOf, whyNot } from "./commands/service"
import { readKept } from "./install/choices"
import type { AdminPerson, Places, ServerContext } from "./contract"

export const invite = (makeServer: () => Machine) => entry({
  name: "server:invite", takes: "", about: "Show a code for a further device of an owner, or for a new owner",
  more: "The code works once, for 15 minutes. Whoever types it in the app is signed in as that owner. It is written down in the factory's audit log.",
  options: { new: { takes: "<name>", about: "Make a new owner with this name, instead of a further device" }, owner: { takes: "<name>", about: "Whose device it is, when there are several owners" } },
  examples: ["sudo daychain server:invite", 'sudo daychain server:invite --new "Maria"'],
}, makeServer, async (context, server) => {
  const { where } = theFactory(context, server), added = textOf(context, "new"), whose = textOf(context, "owner")
  if (added !== undefined && whose !== undefined) throw new Stop("Use --new for a new owner or --owner for a device of someone who is an owner already, not both.", 2)
  const state = await stateOf(where)
  if (!state) throw new Stop(`${await whyNot(server, where, await unitOf(server, where))} A code can only be made while it runs. See what to do with: sudo daychain server:status`)
  const shown = await makeCode(server, where, added === undefined ? { device: (await pick(context, where, state.owners, whose)).id } : { person: newName(added, state.owners), role: "owner" })
  sayCode(context, where, shown, await addressOf(server, context.env["SUDO_USER"] ?? "root"))
  return { data: shown }
})

async function pick({ terminal, env }: ServerContext, where: Places, owners: AdminPerson[], whose: string | undefined): Promise<AdminPerson> {
  // The installation was interrupted before it came to the first owner.
  if (!owners.length) return ask(where, "POST /admin/first-owner", { name: whose ?? readKept(where)?.owner ?? env["SUDO_USER"] ?? "root" })
  const fitting = whose === undefined ? owners : owners.filter(({ name }) => same(name, whose)), names = owners.map(({ name }) => name)
  if (!fitting.length) throw new Stop(`There is no owner called ${whose}. There is ${names.join(", ")}.`, 2)
  if (fitting.length === 1) return fitting[0]!
  if (!terminal.interactive) throw new Stop(`This factory has several owners: ${names.join(", ")}. Say whose device it is with --owner <name>.`, 2)
  return fitting[await chosen(terminal, "Whose device is it?", fitting.map(({ name }) => name))]!
}

function newName(typed: string, owners: AdminPerson[]): string {
  const name = typed.trim()
  if (!name || name.length > 60 || /\p{C}/u.test(name)) throw new Stop("The name of the new owner has 1 to 60 letters, on one line.", 2)
  if (owners.some((owner) => same(owner.name, name))) throw new Stop(`${name} is an owner already. For a further device of theirs type: sudo daychain server:invite --owner "${name}"`, 2)
  return name
}
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
