// Who may use what. One function decides, and it looks at nothing but what it is
// given. The rules come from the approved files of a factory, as a whole.

import type { Asking, Id, Owner, Put, Refused, SealedContent, SecretName, Use, User } from "../contract"
import { RefusedError, VaultFault } from "./fault"

export type Entry = SealedContent["secrets"][number]

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
/** Whole names only. An address of a machine is a name too, for hosts in a network of one's own. */
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,62})(\.[a-z0-9]([a-z0-9-]{0,62}))*$|^\[[0-9a-f:.]+\]$/
const HEADER = /^[a-z0-9!#$%&'*+.^_`|~-]{1,100}$/
/** These say where a request goes and where it ends, so no secret can be put there. */
const NOT_THESE = new Set(["host", "connection", "content-length", "transfer-encoding", "expect", "upgrade", "te", "trailer", "keep-alive"])

export const isName = (text: string): boolean => NAME.test(text)
export const isHost = (text: string): boolean => HOST.test(text)
export const plainHost = (host: string): string => host.toLowerCase().replace(/\.$/, "")
/** For a header: no line break and no other control character, and nothing outside Latin-1. */
export const fitsHeader = (value: string): boolean => /^[\x20-\x7e\xa0-\xff]+$/.test(value)

export function checkPut(put: Put): Put {
  if ("basic" in put) { if (!fitsHeader(put.basic || " ") || put.basic.includes(":")) throw new VaultFault("The name for a sign-in cannot hold a colon or a line break.") }
  else if (!HEADER.test(put.header.toLowerCase()) || NOT_THESE.has(put.header.toLowerCase()) || (put.before && !fitsHeader(put.before))) throw new VaultFault(`A secret cannot be put into the header "${put.header}".`)
  return put
}

/** Refuses a list with a mistake in it as a whole, so that half of it never counts. */
export function checkUses(uses: readonly Use[]): Use[] {
  return uses.map(use => {
    const wrong = (what: string): never => { throw new VaultFault(`The rule for ${isName(use.secret) ? use.secret : "a secret"} ${what}.`) }
    if (!isName(use.secret)) wrong("does not name a secret")
    if (use.by.kind === "person") wrong("is for a person, and only parts of a factory have rules")
    const hosts = use.hosts.map(plainHost)
    for (const host of hosts) if (!isHost(host)) wrong(`names "${host}", which is not the exact name of a host`)
    if (use.how === "door" && (!use.put || !hosts.length)) wrong("has to say to which hosts it goes and where in the request")
    if (use.put) checkPut(use.put)
    return { ...use, hosts }
  })
}

export const sameUser = (a: User, b: User): boolean =>
  a.kind === b.kind && ("name" in a ? a.name === (b as typeof a).name : "project" in a ? a.project === (b as typeof a).project : a.person === (b as typeof a).person)

export const userSays = (by: User): string =>
  ({ connector: () => `the connector ${(by as { name: string }).name}`, provider: () => `the provider ${(by as { name: string }).name}`, computer: () => `the computer in which ${(by as { project: string }).project} is tried`, forge: () => `the git host of ${(by as { project: string }).project}`, person: () => "a person" })[by.kind]()

/** The one of the machine and of a person only for the factories that they name. What systemd gave to this service is for all that it runs. */
export const servesFactory = (entry: Pick<Entry, "owner" | "factories" | "place">, factory: Id): boolean =>
  entry.place.in === "given" || ("factory" in entry.owner ? entry.owner.factory === factory : entry.factories?.includes(factory) ?? false)

/** What systemd gave wins. Then the nearest one: that of the project, of the factory, of the machine. That of a person only when the rule says so. */
export function nearest(entries: readonly Entry[], name: SecretName, asking: Pick<Asking, "factory" | "project" | "person">, as: Use["as"]): Entry | null {
  const fits: Record<Owner["kind"], (owner: Owner) => boolean> = {
    project: owner => as === "factory" && owner.kind === "project" && owner.project === asking.project,
    factory: () => as === "factory",
    machine: () => as === "factory",
    person: owner => as === "person" && owner.kind === "person" && owner.person === asking.person,
  }
  const usable = entries.filter(entry => entry.name === name && servesFactory(entry, asking.factory) && fits[entry.owner.kind](entry.owner))
  return usable.find(entry => entry.place.in === "given") ?? (["project", "factory", "machine", "person"] as const).map(kind => usable.find(entry => entry.owner.kind === kind)).find(Boolean) ?? null
}

/**
 * Gives the rule that allows this, and the secret it is about, or throws a RefusedError. `find` gives the secret that the rule means.
 * `host` is null only for something that is handed over.
 */
export function may(asking: Asking, host: string | null, uses: readonly Use[], find: (as: Use["as"]) => Entry | null, how: Use["how"], now: number): { use: Use; entry: Entry } {
  const no = (why: Refused["why"], says: string): never => { throw new RefusedError(why, asking.secret, says) }
  const who = userSays(asking.by), Who = who[0]!.toUpperCase() + who.slice(1)
  const own = uses.filter(use => use.secret === asking.secret && sameUser(use.by, asking.by) && use.how === how)
  if (!own.length) no("no_rule", `${Who} may not use ${asking.secret}. The owner has not agreed to that.`)
  // A rule without roles is for something that no agent does, such as reaching a model.
  const role = own.filter(use => use.roles === null || (asking.role !== null && use.roles.includes(asking.role)))
  if (!role.length) no("wrong_role", `${asking.secret} is not for ${asking.role ? `the ${asking.role.replace("_", " ")}` : "this"}.`)
  const use = host === null ? role[0]! : role.find(item => item.hosts.includes(host))
  if (!use) return no("wrong_host", `${asking.secret} may not be sent to ${host}.`)
  if (use.as === "person" && !asking.person) no("no_person", `${asking.secret} belongs to a person, and nobody has asked for this.`)
  const entry = find(use.as)
  if (!entry) return no("missing", `${asking.secret} has no value yet. Add it with: daychain key:add ${asking.secret}`)
  // The second limit, from whoever gave the value. Without one it goes nowhere. Only what an owner approved by name and address still gets it:
  // the model program that needs the key of its provider, and the computer in which the product is tried.
  const goes = host === null ? use.hosts : [host], given = entry.place.in === "given", inHouse = asking.by.kind === "provider" || asking.by.kind === "computer"
  if (entry.hosts.length) { for (const name of goes) if (!entry.hosts.includes(name)) no("wrong_host", `Whoever gave ${asking.secret} did not allow it for ${name}.`) }
  else if (how === "door" || (!inHouse && (given || goes.length))) no("wrong_host", given ? `Whoever runs this server gave ${asking.secret} and did not say to which hosts it may go. They write them into a file ${asking.secret}.hosts next to it.` : `Whoever gave ${asking.secret} did not say to which hosts it may go.`)
  if (entry.endsAt !== null && entry.endsAt <= now && entry.kind !== "sign_in") no("ended", `${asking.secret} ended on ${new Date(entry.endsAt).toISOString().slice(0, 10)}. Put a new value in with: daychain key:add ${asking.secret}`)
  return { use, entry }
}
