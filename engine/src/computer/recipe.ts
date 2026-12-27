// Reads and checks .daychain/computer.yaml. The file comes from the project, so
// nothing in it is trusted until it has passed validateRecipe.
import { lstat, readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Recipe, Service } from "./contract.ts"
import { looksSecret, looksSecretSetting } from "./secrets.ts"

export const recipePath = ".daychain/computer.yaml"
export const defaultLimits: Required<Recipe["limits"]> = { memoryMb: 512, cpus: 1, pids: 256, minutes: 30, diskMb: 4096 }

const limitRanges: Record<keyof Recipe["limits"], [low: number, high: number]> = {
  memoryMb: [64, 16_384],
  cpus: [0.1, 16],
  pids: [32, 4096],
  minutes: [1, 1440],
  diskMb: [64, 65_536],
}
const mostFileBytes = 65_536
// YAML can repeat a value without repeating its text, so a small file can still be a lot of work.
const mostEntries = 200
const mostWord = 4096

export class RecipeError extends Error {
  constructor(readonly problems: string[]) {
    super(`The computer recipe cannot be used:\n${problems.map((problem) => `- ${problem}`).join("\n")}`)
  }
}

/** Reads the recipe of a project. Rejects with a RecipeError when it is missing or wrong. */
export async function loadRecipe(project: string): Promise<Recipe> {
  // A link could make an error message quote a file from somewhere else.
  for (const path of [".daychain", recipePath]) {
    const info = await lstat(join(project, path)).catch(() => null)
    if (info === null) throw new RecipeError([`${recipePath} does not exist.`])
    if (info.isSymbolicLink()) throw new RecipeError([`${path} must not be a link.`])
    if (path === recipePath && !info.isFile()) throw new RecipeError([`${recipePath} must be a file.`])
    if (path === recipePath && info.size > mostFileBytes) throw new RecipeError([`${recipePath} is larger than 64 KB.`])
  }
  return parseRecipe(await readFile(join(project, recipePath), "utf8"))
}

export function parseRecipe(text: string): Recipe {
  let value: unknown
  try {
    value = Bun.YAML.parse(text)
  } catch (error) {
    throw new RecipeError([`It is not valid YAML: ${(error as Error).message}`])
  }
  return validateRecipe(value)
}

type Fields = Record<string, unknown>

export function validateRecipe(value: unknown): Recipe {
  const problems: string[] = []
  const report = (where: string, what: string) => void problems.push(`${where} ${what}`)

  const fields = (input: unknown, where: string, known: string[] | null): Fields => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      report(where, "must be a set of named values.")
      return {}
    }
    for (const key of Object.keys(input)) {
      if (known && !known.includes(key)) report(where, `has an unknown setting "${key}". Known settings: ${known.join(", ")}.`)
    }
    if (Object.keys(input).length <= mostEntries) return input as Fields
    report(where, `has more than ${mostEntries} entries.`)
    return {}
  }
  const list = (input: unknown, where: string): unknown[] => {
    if (input === undefined) return []
    if (Array.isArray(input) && input.length <= mostEntries) return input
    report(where, Array.isArray(input) ? `has more than ${mostEntries} entries.` : "must be a list.")
    return []
  }
  const checked = new Map<string, boolean>()
  const secret = (word: string): boolean => {
    const known = checked.get(word) ?? looksSecret(word)
    checked.set(word, known)
    return known
  }
  const command = (input: unknown, where: string): string[] => {
    if (!Array.isArray(input) || input.length === 0 || input.length > 256 || !input.every((part) => typeof part === "string")) {
      report(where, 'must be a list of words, for example ["npm", "test"]. Put numbers in quotes.')
      return []
    }
    if (input.some((part) => part.length > mostWord)) {
      report(where, `has a word of more than ${mostWord} characters. Put it in a file.`)
      return []
    }
    if (input[0] === "" || input.some((part) => part.includes("\0"))) report(where, "contains an empty program name or a NUL byte.")
    if (input.some(secret)) report(where, "contains what looks like a secret. Name it under secrets instead.")
    return [...input]
  }
  const names = (input: unknown, where: string, pattern: RegExp, meaning: string): string[] => {
    const result: string[] = []
    for (const [index, item] of list(input, where).entries()) {
      if (typeof item !== "string" || !pattern.test(item)) report(`${where}[${index}]`, `must be ${meaning}.`)
      else if (result.includes(item)) report(where, `lists ${item} twice.`)
      else result.push(item)
    }
    return result
  }

  const recipe = fields(value, "The recipe", ["image", "workdir", "setup", "services", "checks", "env", "secrets", "allowHosts", "limits"])

  const image = recipe.image
  if (typeof image !== "string" || !/^[a-z0-9][a-z0-9._/:-]*(:[A-Za-z0-9._-]+)?(@sha256:[a-f0-9]{64})?$/.test(image) || image.length > 300) {
    report("image", 'must name a container image, for example "node:26-bookworm-slim".')
  }

  const workdir = recipe.workdir ?? "/work"
  if (typeof workdir !== "string" || !isWorkdir(workdir)) {
    report("workdir", 'must be a plain absolute path outside the system directories, for example "/work".')
  }

  const services = list(recipe.services, "services").map((item, index): Service => {
    const where = `services[${index}]`
    const service = fields(item, where, ["name", "command", "port", "ready", "readySeconds"])
    const { name, port = null, ready = null, readySeconds = 60 } = service
    if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(name)) report(`${where}.name`, "must be up to 32 small letters, digits or dashes, and start with a letter.")
    if (port !== null && !inRange(port, 1, 65_535, true)) report(`${where}.port`, "must be a whole number from 1 to 65535.")
    if (ready !== null && (typeof ready !== "string" || !/^\/[!-~]{0,500}$/.test(ready))) report(`${where}.ready`, 'must be a path that starts with "/".')
    if (ready !== null && port === null) report(`${where}.ready`, "needs a port.")
    if (!inRange(readySeconds, 1, 900, true)) report(`${where}.readySeconds`, "must be a whole number from 1 to 900.")
    return { name, command: command(service.command, `${where}.command`), port, ready, readySeconds } as Service
  })
  for (const key of ["name", "port"] as const) {
    const values = services.map((service) => service[key]).filter((item) => item !== null && item !== undefined)
    if (new Set(values).size !== values.length) report("services", `use the same ${key} twice.`)
  }

  const checks: Record<string, string[]> = {}
  for (const [name, item] of Object.entries(fields(recipe.checks ?? {}, "checks", null))) {
    if (!/^[A-Za-z][A-Za-z0-9_:.-]{0,63}$/.test(name)) report("checks", `has a name that cannot be used: ${JSON.stringify(name)}.`)
    else checks[name] = command(item, `checks.${name}`)
  }

  const settingName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
  const env: Record<string, string> = {}
  for (const [name, item] of Object.entries(fields(recipe.env ?? {}, "env", null))) {
    const where = `env.${name}`
    if (!settingName.test(name)) report("env", `has a name that cannot be used: ${JSON.stringify(name)}.`)
    else if (typeof item !== "string" && typeof item !== "boolean" && !Number.isSafeInteger(item)) report(where, "must be text. Put it in quotes.")
    else if (String(item).length > mostWord) report(where, `has more than ${mostWord} characters. Put it in a file.`)
    else if (String(item).includes("\0")) report(where, "contains a NUL byte.")
    else if (looksSecretSetting(name, String(item))) report(where, "looks like a secret. Remove the value and list the name under secrets.")
    else env[name] = String(item)
  }

  const secrets = names(recipe.secrets, "secrets", settingName, "the name of a setting, without its value")
  for (const name of secrets) if (name in env) report("secrets", `lists ${name}, which is also under env.`)

  const hostName = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$/
  const allowHosts = names(recipe.allowHosts, "allowHosts", hostName, 'one exact public host name in small letters, for example "registry.npmjs.org"')

  const given = fields(recipe.limits ?? {}, "limits", Object.keys(limitRanges))
  const limits = { ...defaultLimits }
  for (const key of Object.keys(limitRanges) as (keyof typeof limits)[]) {
    const amount = given[key] ?? defaultLimits[key]
    const [low, high] = limitRanges[key]
    if (!inRange(amount, low, high, key !== "cpus")) report(`limits.${key}`, `must be a ${key === "cpus" ? "" : "whole "}number from ${low} to ${high}.`)
    else limits[key] = amount
  }

  const setup = list(recipe.setup, "setup").map((item, index) => command(item, `setup[${index}]`))
  if (problems.length > 0) throw new RecipeError(problems)
  return { image: image as string, workdir: workdir as string, setup, services, checks, env, secrets, allowHosts, limits }
}

function inRange(value: unknown, low: number, high: number, whole: boolean): value is number {
  return typeof value === "number" && value >= low && value <= high && (!whole || Number.isInteger(value))
}

/** The project is mounted here, so it must not cover anything the image needs. */
function isWorkdir(path: string): boolean {
  if (!/^(\/[A-Za-z0-9_][A-Za-z0-9._-]*)+$/.test(path) || path.length > 200) return false
  const [first, ...rest] = path.slice(1).split("/")
  if (["proc", "sys", "dev", "run", "tmp", "etc", "bin", "sbin", "lib", "lib64", "boot"].includes(first!)) return false
  if (path === "/home/computer" || path.startsWith("/home/computer/")) return false
  if (["home", "root", "usr", "var", "opt"].includes(first!)) return rest.length >= 2
  return true
}
