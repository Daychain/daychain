// The catalogue: every operation of a factory, once. The calls over HTTP, the command line, the tools for agents, the typed client and the
// reference are made from it, and a test fails when one of them lacks an operation.

import { accessOperations } from "./access"
import { agentOperations } from "./agents"
import { changeOperations } from "./changed"
import { params, type Operation, type Way } from "./define"
import { errors, type ErrorCode } from "./errors"
import { extensionOperations } from "./extensions"
import { factoryOperations } from "./factory"
import { goalOperations } from "./goals"
import { improvementOperations } from "./improvements"
import { loopOperations } from "./loop"
import { needs, type NeedId } from "./needs"
import { partOperations } from "./parts"
import { placeOperations } from "./places"
import { projectOperations } from "./projects"
import { recordOperations } from "./records"
import type { Infer } from "./schema"
import { talkOperations } from "./talk"

export * from "./define"
export * from "./errors"
export * from "./needs"
export * from "./schema"
export * as models from "./models"

export const catalogue = {
  ...factoryOperations, ...projectOperations, ...goalOperations, ...agentOperations, ...changeOperations, ...placeOperations, ...talkOperations,
  ...accessOperations, ...partOperations, ...improvementOperations, ...loopOperations, ...extensionOperations, ...recordOperations,
}
export type Catalogue = typeof catalogue
export type Name = keyof Catalogue
/** What an operation takes and gives, for TypeScript. */
export type Input<N extends Name> = Infer<Catalogue[N]["in"]>
export type Output<N extends Name> = Infer<Catalogue[N]["out"]>

export const all = Object.entries(catalogue) as [Name, Operation][]
export const operationNames = Object.keys(catalogue) as Name[]
export const isName = (name: string): name is Name => Object.hasOwn(catalogue, name)
export const operation = (name: Name): Operation => catalogue[name] as Operation

/** What is missing before it can work anywhere. */
export const waitsFor = (operation: Operation): NeedId[] => operation.needs.filter(id => !needs[id].done)
/** Whether a handler for it has to exist. Whether it can be called in one project depends on that project's engine as well. */
export const isBuilt = (operation: Operation): boolean => waitsFor(operation).length === 0
export const hasWay = (operation: Operation, way: Way): boolean => operation.except[way] === undefined

/** The command: `goals.create` is `daychain goals:create`, and `daychain goal` for short. */
export const commandName = (name: Name): string => operation(name).command.name ?? name.replace(".", ":").replaceAll("_", "-")

const atService = new Set(all.flatMap(([name, it]) => (it.at === "service" && it.except.command === undefined ? [commandName(name), ...(it.command.short ? [it.command.short] : [])] : [])))
/**
 * The commands in a sentence of ours, led to one factory. Whoever looks at a second factory of the list would otherwise answer a question of the
 * first. What stands between quotation marks is somebody's text and stays as it is.
 */
export const commandsAt = (text: string, factory: string | null): string => (factory === null ? text : text.replace(/"(?:[^"\\\n]|\\.)*"|\bdaychain ([a-z]+(?:[:-][a-z]+)*)(?![^\n]{0,200} --at )/g, (found, command?: string) =>
  (command && atService.has(command) ? `${found} --at ${/^[\w.-]+$/.test(factory) ? factory : `'${factory.replaceAll("'", "'\\''")}'`}` : found)))
/** The call that lists what this field names: a goal those of goals.list, whichever call it was given to. */
export const listOf = (field: string): Name | null => { const name = field === "person" ? "people.list" : `${field}s.list`; return isName(name) && isBuilt(operation(name)) ? name : null }
/** What to do after an error, for somebody at a terminal: commands and no names of calls. `next`: the sentence that came with it. `at`: the field that was wrong. */
export function nextTyped(code: ErrorCode, next: string, name: Name | null, at: string | null = null): string {
  const row = errors[code], /* Whoever writes to nobody looks for a room, and not for a message. */ list = (at && listOf(at)) || (name && (name === "messages.post" && isBuilt(operation("channels.list")) ? "channels.list" : `${name.split(".")[0]}.list`)), own = next === row?.next ? row.typed ?? next : next
  const said = own.replace("{command}", name ? commandName(name) : "<command>").replace("{list}", list && isName(list) && operation(list).except.command === undefined ? `daychain ${commandName(list)} shows what is there.` : "Look at the list of these things and take the name from there.")
  // Behind a command, the name of a call is something that the command takes.
  return said.includes("daychain ") ? said : said.replace(/`?\b([a-z]+\.[a-z]+(?:_[a-z]+)*)\b`?(?![\w/])/g, (found, one: string) => (isName(one) && operation(one).except.command === undefined ? `daychain ${commandName(one)}` : found))
}

/** Calls that need no sign-in. Everything else does. */
export const PUBLIC: readonly Name[] = ["factory.health", "factory.identity", "invites.look", "invites.accept", "programs.request", "programs.fetch", "operations.export"]

/** Every error an operation can give, with what it means there. */
export function errorsOf(name: Name): { code: ErrorCode; means: string; next: string }[] {
  const it = operation(name), codes = new Set<ErrorCode>(["wrong"])
  if (!PUBLIC.includes(name)) for (const code of ["signed-out", "role", "not-allowed"] as const) codes.add(code)
  if (params(it.http?.path ?? "").length) codes.add("not-found")
  if (it.person?.ask === false) codes.add("person-only")
  if (it.door) codes.add("only-here")
  if (it.effect === "changes") { codes.add("limit"); codes.add("refused") }
  if (it.repeat === "key") for (const code of ["key-needed", "key-used", "running"] as const) codes.add(code)
  if (it.guard || it.in.properties?.seen) codes.add("changed")
  if (it.guard === "must") codes.add("if-needed")
  if (it.now.some(way => way.startsWith("engine") || way.startsWith("socket"))) codes.add("engine-silent")
  if (it.outside) codes.add("outside-silent")
  if (!isBuilt(it)) codes.add("not-built")
  for (const code of Object.keys(it.errors) as ErrorCode[]) codes.add(code)
  for (const code of ["slow-down", "broken"] as const) codes.add(code)
  return [...codes].map(code => ({ code, means: it.errors[code] ?? errors[code].title, next: errors[code].next }))
}
