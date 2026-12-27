// Making, copying, sharing and upgrading parts of a factory. The work is done in
// factory/; this only passes on what was typed and shows the result.

import { resolve } from "node:path"
import type { Where } from "../../factory/src/contract"
import { propose } from "./change"
import { type Context, type Outcome, valueOf, whereOf } from "./context"
import { bold } from "./terminal"
import { usage } from "./trouble"

function named(context: Context, what: string, example: string): string {
  const name = context.args[0]
  if (!name) throw usage(`Say which ${what}.`, `For example: ${example}`)
  return name
}

export const make = (part: "worker" | "skill" | "runner") => async (context: Context): Promise<Outcome> => {
  const name = named(context, `name the ${part} gets`, `daychain make:${part} ${{ worker: "designer", skill: "brand-voice", runner: "api" }[part]}`), where = whereOf(context)
  return propose(context, where, valueOf(await context.factory.make(where, part, name), `The ${part} ${JSON.stringify(name)} was not made.`), "Written.")
}

export async function eject(context: Context): Promise<Outcome> {
  const part = named(context, "part to copy", "daychain eject workers/reviewer"), where = whereOf(context)
  return propose(context, where, valueOf(await context.factory.eject(where, part), `${part} was not copied.`), "Copied.")
}

export async function addImport(context: Context): Promise<Outcome> {
  const alias = named(context, "name the import gets, and where it comes from", "daychain import:add acme acme/shared-components@v2 --bundle standard"), source = context.args[1], where = whereOf(context)
  if (!source) throw usage(`Say where ${alias} comes from.`, `For example: daychain import:add ${alias} acme/shared-components@v2`)
  const path = context.options["path"], bundles = context.options["bundle"]
  const change = valueOf(await context.factory.addImport(where, alias, { source, path: typeof path === "string" ? path : "", bundles: Array.isArray(bundles) ? bundles : [] }), `${source} was not added.`)
  return propose(context, where, change, "Added.")
}
export async function removeImport(context: Context): Promise<Outcome> {
  const alias = named(context, "import to remove", "daychain import:remove acme"), where = whereOf(context)
  return propose(context, where, valueOf(await context.factory.removeImport(where, alias), `${alias} was not removed.`), "Removed.")
}
export async function updateImports(context: Context): Promise<Outcome> {
  const alias = context.args[0] ?? null, where = whereOf(context)
  return propose(context, where, valueOf(await context.factory.updateImports(where, alias), `${alias ?? "The imports"} could not be updated.`), "Updated.")
}

export async function upgrade(context: Context): Promise<Outcome> {
  const { factory, terminal } = context, where: Where = whereOf(context), { from, to, differences, ejected, change } = valueOf(await factory.upgrade(where), "The factory was not upgraded.")
  if (from === to && !change.files.length) terminal.say(`This factory is already at Daychain ${to}.`)
  else terminal.say(`From Daychain ${from} to ${to}.`)
  const list = (title: string, says: string[]): void => { terminal.say(title); for (const line of says) terminal.say(line, 4) }
  for (const { key, says } of differences) list(bold(key), says)
  for (const { file, says } of ejected) list(`${bold(file)}  is your own copy and stays as it is. This is what changed in the original:`, says)
  const outcome = await propose(context, where, change, `Upgraded to Daychain ${to}.`)
  return { ...outcome, data: { from, to, differences, ejected, ...outcome.data } }
}

/** Where a repository is on this machine. That is not in the factory, because it is different for everybody. */
export async function putAt(context: Context): Promise<Outcome> {
  const repository = named(context, "repository, and the folder it is in", "daychain place acme/shop ../shop"), folder = context.args[1], where = whereOf(context)
  if (!folder) throw usage(`Say in which folder ${repository} is.`, `For example: daychain place ${repository} ../${repository.split("/").at(-1)}`)
  const path = resolve(context.cwd, folder), resolution = valueOf(await context.factory.place(where, repository, path), `${repository} was not placed.`)
  context.terminal.say(`${repository} is in ${path} on this machine.`)
  return { data: { repository, path, state: resolution.state, problems: resolution.problems } }
}
