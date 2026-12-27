// What the commands key:add, key:list, key:check, key:remove, secrets:change and
// secrets:used do, as functions. The command, the app's own window and the service's
// administrator socket call the same ones. They never take a value as a word: it
// is asked for with `read`, which types it hidden or reads standard input.

import { looksSecret } from "../../engine/src/computer/secrets.ts"
import type { Id, Millis, Owner, Place, Principal, SecretKind, SecretName, SecretState, Seen, SmallRequest, UseLine, Vault, Viewer } from "../contract"
import { VaultFault } from "./fault"
import { isName, userSays } from "./rules"

/** `says` is for people, `data` is what --json prints. Neither ever has a value in it. */
export type Said = { says: string[]; data: Record<string, unknown> }
/** Asks for the value without showing it, or takes it from standard input. */
export type Read = (question: string) => Promise<string>

const fail: (says: string) => never = says => { throw new VaultFault(says) }
const DAY = 24 * 60 * 60_000

/**
 * Where a value is that stays elsewhere, as it is typed after --from:
 *   op://vault/item/field                                    1Password
 *   keychain:<service>/<account>                             an item in the Keychain of this Mac
 *   https://vault.house.example/secret/data/shop#stripe      HashiCorp Vault or OpenBao; `token` names the key for it
 *   command:aws-key --name shop                              the first line that a program prints; with quotes as a JSON list
 */
export function placeOf(from: string, token?: SecretName): Place {
  const text = from.trim()
  if (text.startsWith("op://")) return { in: "1password", ref: text as `op://${string}` }
  if (text.startsWith("keychain:")) {
    const [, service, account] = /^keychain:([^/]+)\/(.+)$/.exec(text) ?? []
    return service && account ? { in: "keychain", service, account } : fail("Write keychain:<service>/<account>, as the Keychain shows them.")
  }
  if (text.startsWith("https://")) {
    const url = URL.canParse(text) ? new URL(text) : fail("This is not an address."), path = decodeURIComponent(url.pathname).replace(/^\/(v1\/)?/, ""), field = decodeURIComponent(url.hash.slice(1))
    if (!path || !field) fail("Write the address with the path and the field, for example https://vault.house.example/secret/data/shop#stripe")
    return { in: "hashicorp", url: url.origin, path, field, token: token ?? fail("Say which key opens your vault server, by its name here: --token <name>") }
  }
  if (text.startsWith("command:")) {
    const words = text.slice(8).trim()
    if (words.startsWith("[")) {
      let list: unknown
      try { list = JSON.parse(words) } catch { return fail("This is not a list of words.") }
      return Array.isArray(list) && list.length && list.every(word => typeof word === "string") ? { in: "command", command: list as string[] } : fail("This is not a list of words.")
    }
    if (/["'\\$`|;&<>()*?]/.test(words)) fail('This is started without a shell, so quotes and signs such as $ or | mean nothing. Write it as a list: command:["aws-key","--name","my shop"]')
    return words ? { in: "command", command: words.split(/\s+/) } : fail("Say which command.")
  }
  return fail("Say where it is: op://..., keychain:<service>/<account>, https://<vault server>/<path>#<field>, or command:<program and words>.")
}

/** "2027-03-01", "90 days" or "never". */
export function endOf(text: string, now: Millis): Millis | null {
  if (/^never$/i.test(text.trim())) return null
  const days = /^(\d{1,4})\s*days?$/i.exec(text.trim())?.[1]
  if (days) return now + Number(days) * DAY
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text.trim()) ? Date.parse(`${text.trim()}T23:59:59Z`) : NaN
  // The 31st of February would otherwise be a day in March.
  return Number.isNaN(day) || !new Date(day).toISOString().startsWith(text.trim()) ? fail('Write the day it ends as 2027-03-01, or "90 days", or "never".') : day
}

const nameOf = (text: string): SecretName => {
  // Not repeated: it may be the secret itself, and then it is in the history of the terminal already.
  if (looksSecret(text) || !isName(text)) fail(looksSecret(text) ? "That looks like the secret itself. Give only a name, such as LINEAR; the value is asked for. What you typed may be in the history of this terminal, so make a new key where you got it." : "The name of a secret has only letters, digits and underscores, for example LINEAR.")
  return text
}
/** Whoever knows how a factory or a project is called says so. Here they are only known by their id. */
export type Called = (owner: Owner) => string | null
const ownerSays = (owner: Owner, called?: Called): string => called?.(owner) ?? (owner.kind === "machine" ? "this machine" : owner.kind === "factory" ? `the factory ${owner.factory}` : owner.kind === "project" ? `the project ${owner.project}` : owner.person.slice("person:".length))
const placeSays = (place: Place): string => ({ file: () => "in the vault", given: () => "from systemd", keychain: () => "in the Keychain", "1password": () => "in 1Password", hashicorp: () => `at ${new URL((place as { url: string }).url).host}`, command: () => `from the command ${(place as { command: string[] }).command[0]}` })[place.in]()
const fromSays = (place: Place): string => (place.in === "keychain" ? "from the Keychain" : place.in === "1password" ? "from 1Password" : placeSays(place).replace(/^at /, "from "))
export const stateSays: Record<SecretState, string> = {
  ready: "ready", missing: "has no value yet", sign_in_again: "sign in again", ended: "has ended", refused: "the service said no the last time", closed: "cannot be read now",
}
const day = (at: Millis): string => new Date(at).toISOString().slice(0, 10)
const and = (items: string[]): string => { const all = [...new Set(items)]; return all.length < 2 ? all[0] ?? "" : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` }

const viewer = (by: Principal): Viewer => ({ person: by.startsWith("person:") ? (by as Viewer["person"]) : "person:command", role: "owner" })
/** The one with this name. `of` is needed only when several owners have one. */
export function secretNamed(vault: Vault, text: string, by: Principal, of?: Owner): Seen {
  // One that a file asks for and that is nowhere has no id of its own. One that was prepared has.
  const name = nameOf(text), all = vault.see(viewer(by), null).filter(secret => secret.name === name && !secret.id.startsWith("missing:") && (!of || Bun.deepEquals(secret.owner, of)))
  if (all.length > 1) fail(`There are ${all.length} secrets called ${name}: of ${and(all.map(secret => ownerSays(secret.owner)))}. Say which.`)
  return all[0] ?? fail(`There is no secret called ${name}. See them with: daychain key:list`)
}

export type AddWords = { name: string; about?: string; hosts?: string[]; kind?: SecretKind; owner: Owner; /** For one of the machine or of a person. */ factories?: Id[]; from?: string; token?: SecretName; ends?: string; called?: Called }

export async function keyAdd(vault: Vault, words: AddWords, read: Read, by: Principal, now: () => Millis = Date.now): Promise<Said> {
  // What the files already ask for, or somebody prepared, is offered, so nobody has to know it by heart.
  const name = nameOf(words.name), asked = vault.see(viewer(by), "factory" in words.owner ? words.owner.factory : null).find(secret => secret.name === name && secret.state === "missing")
  const kind = words.kind ?? asked?.kind ?? "key", place: Place = words.from === undefined ? { in: "file" } : placeOf(words.from, words.token)
  const hosts = words.hosts?.length ? words.hosts : asked?.hosts ?? [], purpose = words.about ?? asked?.purpose.replace(/^Asked for by /, "For ") ?? fail("Say in a few words what it is for: --about <text>")
  if (!hosts.length && kind !== "password") fail(`Say to which hosts ${name} may go, for example --host api.linear.app. It is never sent anywhere else.`)
  const secret = { name, kind, owner: words.owner, purpose, place, hosts, factories: "factory" in words.owner || !words.factories?.length ? null : words.factories, endsAt: words.ends === undefined ? null : endOf(words.ends, now()) }
  const added = await vault.add(secret, place.in === "file" ? await readValue(read, name, kind) : null, by)
  const says = [`${name} is stored for ${ownerSays(words.owner, words.called)}.${place.in === "file" ? "" : ` The value stays where it is and comes ${fromSays(place)} each time.`}`, ...(added.hosts.length ? [`It goes only to ${and(added.hosts)}.`] : ["It is handed to the program that needs it, because it is not used over HTTPS."])]
  // A pointer to a place that does not answer is found out now and not tonight.
  const tried = place.in === "file" ? null : await vault.check(added.id, by)
  if (tried && tried.state !== "ready") says.push(tried.says)
  return { says, data: { added: seenData(added), ...(tried ? { state: tried.state } : {}) } }
}

async function readValue(read: Read, name: string, kind: SecretKind): Promise<string> {
  if (kind === "client") return `${(await read(`The name (client id) of your app for ${name}:`)).trim()}\n${(await read("Its secret. It is not shown:")).trim()}`
  return (await read(`The value of ${name}. It is not shown:`)).replace(/\r?\n$/, "")
}

/** Before there is a value: the name, what it is for, and the only hosts it may go to. The person who types the value sees them. */
export async function keyPrepare(vault: Vault, { name: text, about, hosts, kind = "key", owner, called }: { name: string; about: string; hosts: string[]; kind?: SecretKind; owner: Owner; called?: Called }, by: Principal): Promise<Said> {
  const prepared = await vault.prepare({ name: nameOf(text), kind, owner, purpose: about, hosts }, by), { name } = prepared
  return { says: [`${name} is prepared for ${ownerSays(owner, called)}. It has no value yet, and can go only to ${and(prepared.hosts)}.`, `A person puts the value in with: daychain key:add ${name}`], data: { prepared: seenData(prepared) } }
}

export async function keyReplace(vault: Vault, name: string, read: Read, by: Principal, of?: Owner): Promise<Said> {
  const secret = secretNamed(vault, name, by, of)
  const replaced = await vault.replace(secret.id, await readValue(read, secret.name, secret.kind ?? "key"), by)
  return { says: [`${secret.name} has a new value. The next request uses it.`, "The old one still works at the service until you end it there."], data: { replaced: seenData(replaced) } }
}

/** What key:add does: a new secret, or a new value in the place of the old one when there is one of this owner already. */
export async function keySet(vault: Vault, words: AddWords, read: Read, by: Principal, now: () => Millis = Date.now): Promise<Said> {
  const name = nameOf(words.name), there = vault.see(viewer(by), null).some(secret => secret.name === name && secret.state !== "missing" && Bun.deepEquals(secret.owner, words.owner))
  if (!there) return keyAdd(vault, words, read, by, now)
  if (words.from !== undefined) fail(`There is a secret called ${name} already. Remove it first to keep it somewhere else.`)
  const { about, hosts, ends } = words, secret = secretNamed(vault, name, by, words.owner), value = await readValue(read, name, secret.kind ?? "key"), replace = (): Promise<Said> => keyReplace(vault, name, async () => value, by, words.owner)
  if (about === undefined && !hosts?.length && ends === undefined) return replace()
  // First what is said about it: a host that is misspelled then leaves everything as it was.
  const changed = await keyChange(vault, name, { ...(about === undefined ? {} : { about }), ...(hosts?.length ? { hosts } : {}), ...(ends === undefined ? {} : { ends }) }, by, words.owner, now)
  const replaced = await replace()
  return { says: [...replaced.says, ...changed.says], data: { ...replaced.data, ...changed.data } }
}

/** What it is for, where it may go, or when it ends. The value stays, and nobody sees it. */
export async function keyChange(vault: Vault, name: string, to: { about?: string; hosts?: string[]; ends?: string }, by: Principal, of?: Owner, now: () => Millis = Date.now): Promise<Said> {
  const secret = secretNamed(vault, name, by, of), { about, hosts, ends } = to
  if (about === undefined && !hosts && ends === undefined) fail("Say what to change: --about <text>, --host <name> or --ends <day>.")
  const changed = await vault.change(secret.id, { ...(about === undefined ? {} : { purpose: about }), ...(hosts ? { hosts } : {}), ...(ends === undefined ? {} : { endsAt: endOf(ends, now()) }) }, by)
  return { says: [`${secret.name} is changed. ${changed.hosts.length ? `It goes only to ${and(changed.hosts)}` : "It goes to no host"}${changed.endsAt ? `, until ${day(changed.endsAt)}` : ""}.`], data: { changed: seenData(changed) } }
}

export async function keyCheck(vault: Vault, name: string, by: Principal, small?: SmallRequest, of?: Owner): Promise<Said & { ok: boolean }> {
  const secret = secretNamed(vault, name, by, of), { state, says } = await vault.check(secret.id, by, small)
  return { ok: state === "ready", says: [says], data: { name: secret.name, state, says } }
}

/** `agree` gets what stops and answers for the person. Without a yes nothing happens. */
export async function keyRemove(vault: Vault, name: string, agree: (stops: string[]) => Promise<boolean>, by: Principal, of?: Owner): Promise<Said & { ok: boolean }> {
  const secret = secretNamed(vault, name, by, of), stops = vault.stops(secret.id)
  if (!(await agree(stops))) return { ok: false, says: ["Nothing was changed."], data: { removed: null, stops } }
  const { says } = await vault.remove(secret.id, by)
  return { ok: true, says, data: { removed: secret.name, stops, says } }
}

/** One line for each, those that need somebody first. */
export function keyList(vault: Vault, who: Viewer, factory: Id | null, called?: Called): Said {
  const order: SecretState[] = ["missing", "sign_in_again", "ended", "refused", "closed", "ready"]
  const all = vault.see(who, factory).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name)), { says, state } = vault.status()
  const lines = all.map(secret => {
    const { name, purpose, owner, lastUsed, endsAt, uses, place } = secret
    const more = [stateSays[secret.state], ...(place && place.in !== "file" ? [placeSays(place)] : []), ...(uses?.length ? [`for ${and(uses.map(use => `${userSays(use.by)}${use.how === "handed" ? " (handed over)" : ""}`))}`] : []), ...(lastUsed ? [`last used ${day(lastUsed.at)}`] : []), ...(endsAt ? [`until ${day(endsAt)}`] : [])]
    return `${name}  ${purpose} Of ${ownerSays(owner, called)}: ${more.join(", ")}.`
  })
  return { says: [...(lines.length ? lines : ["There are no secrets yet. Add one with: daychain key:add <name>"]), ...(who.role === "owner" || state === "wrong_key" ? [says] : [])], data: { secrets: all.map(seenData), vault: vault.status() } }
}

/** Who used it, when and where to. */
export function keyUsed(vault: Vault, name: string, limit = 20): Said {
  const secret = nameOf(name), { uses, changes } = vault.record({ secret, limit })
  const cameOf = ({ result }: UseLine): string => (typeof result === "number" ? `answered ${result}` : result === "handed" ? "handed over" : result === "no_answer" ? "no answer" : `not sent (${result.replaceAll("_", " ")})`)
  const all = [...uses.map(line => ({ id: line.id, says: `${new Date(line.at).toISOString().slice(0, 16).replace("T", " ")}  ${userSays(line.by)}${line.host ? ` to ${line.host}` : ""}${line.task ? ` for ${line.task}` : ""}: ${cameOf(line)}` })), ...changes.map(line => ({ id: line.id, says: `${new Date(line.at).toISOString().slice(0, 16).replace("T", " ")}  ${line.what.replaceAll("_", " ")} by ${line.by.replace(/^person:/, "")}` }))].sort((a, b) => b.id - a.id).slice(0, limit)
  return { says: all.length ? all.map(line => line.says) : [`Nobody has used ${secret} yet.`], data: { uses, changes } }
}

/** What goes out as JSON. The type says that there is no value in it, and this makes sure that nothing else slips in. */
function seenData(secret: Seen): Record<string, unknown> {
  const { id, name, kind, owner, purpose, place, hosts, factories, state, uses, madeAt, valueAt, endsAt, lastUsed, lastRefused } = secret
  return { id, name, kind, owner, purpose, place, hosts, factories, state, uses, madeAt, valueAt, endsAt, lastUsed, lastRefused }
}
