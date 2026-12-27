// What a project says about running live, with everything it leaves out filled in
// from the recipe that the owner approved. The keeper checks the result once more,
// because a mistake here would reach the server.

import { posix } from "node:path"
import { looksSecret, looksSecretSetting } from "../../engine/src/computer/secrets"
import type { Recipe } from "../../engine/src/computer/contract"
import { secretsIn } from "../../engine/src/secrets"
import type { DataStore, HowItStarts, LiveLimits, LiveRecipe, Release } from "../contract"
import { spelled, Stop } from "./words"

export const LIMITS: LiveLimits = { memoryMb: 256, cpus: 1, pids: 256, diskMb: 1024 }
const NAME = /^[a-z][a-z0-9-]{0,31}$/, SETTING = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/, WEB_PATH = /^\/[!-~]{0,500}$/
/** Also written into the options of Docker, where a comma would begin another one. */
const FOLDER = /^(\/[A-Za-z0-9_][A-Za-z0-9._-]*)+$/
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$/
const SYSTEM = new Set(["proc", "sys", "dev", "run", "tmp", "etc", "bin", "sbin", "lib", "lib64", "boot", "daychain"])

/** The defaults: the first service with a port gets the visitors, every service runs live, and what keeps data is held while it changes over. */
export function liveRecipeOf(recipe: Recipe, said: Partial<LiveRecipe> = {}): { live: LiveRecipe; how: HowItStarts } {
  const services = said.services ?? recipe.services.map(service => service.name)
  const front = said.front ?? recipe.services.find(service => services.includes(service.name) && service.port !== null)?.name ?? ""
  const data = said.data ?? [], ready = said.ready ?? recipe.services.find(service => service.name === front)?.ready ?? "/"
  const live: LiveRecipe = {
    build: said.build ?? null, services, front, ready, looks: said.looks ?? [{ path: "/", holds: null }], data, change: said.change ?? null,
    settings: { ...recipe.env, ...said.settings }, secrets: said.secrets ?? recipe.secrets, hosts: said.hosts ?? [],
    limits: { ...LIMITS, memoryMb: recipe.limits.memoryMb, cpus: recipe.limits.cpus, pids: recipe.limits.pids, ...said.limits },
    over: said.over ?? (data.length ? "held" : "beside"),
  }
  const how: HowItStarts = {
    v: 1, workdir: recipe.workdir, front, ready, looks: live.looks, data, change: live.change,
    services: services.map(name => { const found = recipe.services.find(service => service.name === name); if (!found) throw new Stop(`There is no service called ${JSON.stringify(name)} in the recipe.`); return { name, command: found.command, port: found.port } }),
  }
  const problems = [...problemsOf(how), ...problemsLive(live)]
  if (problems.length) throw new Stop(`This cannot run live: ${problems.join(" ")}`)
  return { live, how }
}

const words = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= 256 && value.every(word => typeof word === "string" && word.length <= 4096 && !word.includes("\0")) && value[0] !== ""
const within = (value: unknown, low: number, high: number) => typeof value === "number" && value >= low && value <= high

/** Commands are written on the image, and whoever may list the programs of a server can read them there. What only names a secret, as "$PAY_KEY" does, is fine. */
function holdsKey(how: HowItStarts): boolean {
  const all = spelled(how)
  if (looksSecret(all) || secretsIn(all).length) return true
  return [...how.services.map(service => service.command), how.change ?? []].filter(words).some(command => command.some((word, i) => {
    const name = word.startsWith("-") ? undefined : /^--?([A-Za-z][\w-]*)$/.exec(command[i - 1] ?? "")?.[1]
    const given = [...word.matchAll(/(?:^|[\s;&|("'])-{0,2}([A-Za-z_][\w-]*)=("[^"]*"|'[^']*'|[^\s;&|]+)/g)].map(match => [match[1]!, match[2]!.replace(/^["']|["']$/g, "")] as const)
    return [[name ?? "", word] as const, ...given].some(([name, value]) => !value.includes("$") && looksSecretSetting(name.replaceAll("-", "_"), value))
  }))
}

function problemsOf(how: HowItStarts): string[] {
  const problems: string[] = [], bad = (when: boolean, line: string) => { if (when) problems.push(line) }
  bad(how.v !== 1, "It was made by another version of Daychain.")
  bad(!folder(how.workdir), "The work folder has to be a plain path.")
  bad(!how.services.length || how.services.length > 10, "It needs between one and ten services.")
  for (const service of how.services) {
    bad(!NAME.test(service.name) || service.name === "change" || service.name === "data", `A service has a name that cannot be used: ${JSON.stringify(String(service.name).slice(0, 40))}.`)
    bad(!words(service.command), "The command of a service has to be a list of words.")
    bad(service.port !== null && !(Number.isInteger(service.port) && within(service.port, 1, 65_535)), "The port of a service has to be a number from 1 to 65535.")
  }
  bad(new Set(how.services.map(service => service.name)).size !== how.services.length, "Two services have the same name.")
  bad(!how.services.find(service => service.name === how.front)?.port, "The service that gets the visitors needs a port.")
  bad(!WEB_PATH.test(how.ready), 'The path that says "ready" has to start with "/".')
  bad(how.looks.length > 20 || how.looks.some(look => !WEB_PATH.test(look.path) || (look.holds !== null && (look.holds.length > 200 || !look.holds))), "A page to look at needs a path that starts with \"/\".")
  bad(how.change !== null && !words(how.change), "The change of the data has to be a list of words.")
  bad(holdsKey(how), "A command, or a page to look at, has something in it that looks like a key or a password. Name it under secrets, and let the program read it as a setting.")
  bad(how.data.length > 4, "It can keep at most four stores.")
  bad(new Set(how.data.map(store => store.name)).size !== how.data.length, "Two stores have the same name.")
  const places = how.data.flatMap(store => (store.kind === "files" ? [store.path] : store.kind === "sqlite" ? [posix.dirname(store.path)] : []))
  for (const store of how.data) bad(!NAME.test(store.name) || !sound(store), "A store of data has a name or a path that cannot be used.")
  bad(places.some(path => !folder(path) || path === how.workdir), "Kept data needs a folder of its own, beside the program.")
  bad(places.some((path, i) => places.some((other, j) => i !== j && (path === other || path.startsWith(`${other}/`)))), "Two stores lie in the same folder.")
  return problems
}
const folder = (path: unknown): boolean => typeof path === "string" && path.length <= 200 && FOLDER.test(path) && !SYSTEM.has(path.split("/")[1]!)
function sound(store: DataStore): boolean {
  if (store.kind === "sqlite") return /^\/.+\/[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(store.path)
  if (store.kind === "postgres") return SETTING.test(store.setting) && /^[a-z0-9][a-z0-9._/:-]*@sha256:[a-f0-9]{64}$/.test(store.image)
  return store.kind === "files" || store.kind === "elsewhere"
}

/** The settings and limits of a place, which do not come with a release. */
export function checkSettings(settings: Record<string, string>, limits: LiveLimits): void {
  const problems = problemsLive({ settings, limits, secrets: [], hosts: [], over: "held" })
  if (problems.length) throw new Stop(problems.join(" "))
}

function problemsLive(live: Pick<LiveRecipe, "settings" | "limits" | "secrets" | "hosts" | "over">): string[] {
  const problems: string[] = [], { limits } = live
  for (const [name, value] of Object.entries(live.settings)) {
    if (!SETTING.test(name) || typeof value !== "string" || value.length > 4096 || value.includes("\0")) problems.push("A setting has a name or a value that cannot be used.")
    else if (looksSecretSetting(name, value)) problems.push(`The setting ${name} looks like a secret. Name it under secrets.`)
  }
  if (live.secrets.some(name => !SETTING.test(name))) problems.push("A secret has a name that a program cannot get as a setting.")
  if (live.hosts.length > 50 || live.hosts.some(host => !HOST.test(host))) problems.push("An address that it may reach has to be one exact name.")
  if (!within(limits.memoryMb, 32, 65_536) || !within(limits.cpus, 0.1, 64) || !within(limits.pids, 16, 8192) || !within(limits.diskMb, 1, 10_000_000)) problems.push("A limit is outside of what is possible.")
  if (live.over !== "beside" && live.over !== "held") problems.push("How the new one takes over has to be beside or held.")
  return problems
}

/** On the server, before anything of an order is written down. */
export function checkRelease(release: Release, image: string): void {
  if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(release.id) || release.image !== image) throw new Stop("The release has a number or a name that cannot be used.")
  const problems = [...problemsOf(release.how), ...problemsLive(release.live)]
  if (problems.length) throw new Stop(`This release cannot run here: ${problems.join(" ")}`)
}
