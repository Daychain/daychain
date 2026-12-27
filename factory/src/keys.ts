// Finds a key that somebody wrote into a file where only its name belongs. What is
// found is named by its place and never repeated, because problems end up in logs.

import { looksSecret, looksSecretSetting } from "../../engine/src/computer/secrets"
import { isMap } from "./schema"

/** What stands for a value that is filled in later: ${NAME}, $NAME, {{ name }}, <your key>. A default such as ${NAME:-abc} is a value and no such thing. */
const REFERENCE = /\$\{(?:[a-z]+:)?[A-Za-z_]\w*\}|\$[A-Za-z_]\w*|\{\{[\w\s.-]{1,80}\}\}|<[^<>]{1,60}>|%[A-Za-z_]\w*%/g
/** What people leave open in an example. */
const OPEN = /^(your[-_ ].*|x{3,}|\.{3}|changeme|todo|placeholder)$/i
const ALWAYS = /^(authorization|proxy-authorization|cookie)$/i

/** Whether the value under this name is a key itself. A name such as x-api-key says it with dashes. */
export function isKey(name: string, value: string): boolean {
  if (looksSecret(value)) return true
  const rest = value.replace(REFERENCE, "").trim()
  if (!rest || OPEN.test(rest) || /^(bearer|basic|token)$/i.test(rest)) return false
  return ALWAYS.test(name) || looksSecretSetting(name.replaceAll("-", "_"), rest)
}

/** Where a server of any program holds a key: its headers, its settings, its address or its command. */
export function keysIn(server: unknown): (string | number)[][] {
  if (!isMap(server)) return []
  const found: (string | number)[][] = [], { url, command, args } = server
  for (const group of ["headers", "env"]) for (const [name, value] of Object.entries(isMap(server[group]) ? server[group] : {})) if (typeof value === "string" && isKey(name, value)) found.push([group, name])
  if (typeof url === "string" && inAddress(url)) found.push(["url"])
  if (typeof command === "string" && looksSecret(command)) found.push(["command"])
  if (Array.isArray(args)) args.forEach((word, index) => { if (typeof word === "string" && inWord(word, args[index - 1])) found.push(["args", index]) })
  return found
}

function inAddress(address: string): boolean {
  if (looksSecret(address)) return true
  if (!URL.canParse(address.trim())) return false
  const { username, password, searchParams } = new URL(address.trim()), plain = (text: string): string => { try { return decodeURIComponent(text) } catch { return text } }
  return isKey("password", plain(password)) || isKey("user", plain(username)) || [...searchParams].some(([name, value]) => isKey(name, value))
}

/** --token=abc, --token abc, and "Authorization: Bearer abc" after --header. */
function inWord(word: string, before: unknown): boolean {
  const [, name, value] = /^(?:--?)?([A-Za-z][\w-]*)(?:=|:\s+)(.+)$/s.exec(word) ?? []
  if (name && value) return isKey(name, value)
  const option = typeof before === "string" ? /^--?([A-Za-z][\w-]*)$/.exec(before)?.[1] : undefined
  return looksSecret(word) || (option !== undefined && !word.startsWith("-") && isKey(option, word))
}
