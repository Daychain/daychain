// What every command gets, and the few things they all do.

import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { ConfigError, stateHome } from "../../server/src/config"
import type { FactoryModule, Result, Where } from "../../factory/src/contract"
import type { Beside, Wrong } from "./answer"
import type { Command } from "./commands"
import type { Around } from "./models"
import type { Terminal } from "./terminal"
import { codes, Trouble } from "./trouble"

export type Env = Record<string, string | undefined>
export type Called = {
  terminal: Terminal
  env: Env
  /** The person's own folder. */
  home: string
  cwd: string
  args: string[]
  flags: { yes: boolean; json: boolean; factory: string | undefined }
  options: Record<string, string | boolean | string[] | undefined>
  /** Every command there is, for the few that speak of the others. */
  every(): Promise<Command[]>
}
/** For the commands that work on the files of a factory. */
export type Context = Called & { factory: FactoryModule }
/** `data` is what a program gets with --json, `error` why the code is not 0, and `beside` what stands next to both: see answer.ts. */
export type Outcome = { code?: number; data: unknown; error?: Wrong; beside?: Partial<Beside> }

export const text = (context: Context, name: string): string | undefined => {
  const value = context.options[name]
  return typeof value === "string" ? value : undefined
}
export const around = (context: Context, project: string | null): Around => ({ env: context.env, home: context.home, platform: process.platform, project })

export function stateFolder(env: Env): string {
  try { return stateHome(env) } catch (error) {
    if (error instanceof ConfigError) throw new Trouble(error.message, "Set DAYCHAIN_HOME to a full path, or leave it out.", codes.usage)
    throw error
  }
}

const holdsFactory = (folder: string): string | null => [join(folder, ".daychain"), folder].find(tree => existsSync(join(tree, "factory.yaml"))) ?? null

/** The root of the repository that a folder is in, or null. */
export function rootOf(folder: string): string | null {
  for (let at = resolve(folder); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return at
    if (dirname(at) === at) return null
  }
}

/** The factory in a folder, or in the nearest one above it. */
export function findTree(folder: string): string | null {
  for (let at = resolve(folder); ; at = dirname(at)) {
    const tree = holdsFactory(at)
    if (tree || dirname(at) === at) return tree
  }
}
export function whereOf(context: Context, named = context.flags.factory): Where {
  const folder = named === undefined ? context.cwd : resolve(context.cwd, named)
  if (named !== undefined && !existsSync(folder)) throw new Trouble(`There is no folder ${folder}.`, "Check the path and try again.", codes.usage)
  const tree = named === undefined ? findTree(folder) : holdsFactory(folder)
  if (!tree) throw new Trouble(named === undefined ? "There is no factory here or in a folder above." : `There is no factory in ${folder}.`, "A factory is a folder with factory.yaml in it. Go to a project that has one, name it with --factory, or make one with daychain init.")
  return { tree, home: stateFolder(context.env) }
}

export function valueOf<T>(result: Result<T>, what: string, next = "Put that right and try again."): T {
  if (result.ok) return result.value
  const [first] = result.problems
  throw new Trouble(what, result.problems.length === 1 && first ? first.fix : next, codes.failed, result.problems)
}
