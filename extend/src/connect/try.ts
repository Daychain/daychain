// Asks a server what it can do, before it is added. It calls none of its tools.

import { titleOf } from "../catalogue"
import type { ConnectorEntry, ConnectorsOptions, Tried, Use } from "../../contract"
import type { Caller } from "./client"
import { readEntry } from "./entry"
import { hostOf, open } from "./open"
import { OWN } from "./own"
import { liveTools } from "./pin"
import { findSignIn } from "./signin"
import { inFull, Trouble, troubleOf } from "./trouble"

const nothing = (says: string[]): Tried => ({ ok: false, says, version: null, speaks: null, tools: [], signIn: null })

export async function tryConnector(draft: { name: string; entry: ConnectorEntry }, by: Pick<ConnectorsOptions, "door" | "factory" | "container" | "inside">): Promise<Tried> {
  const { connector, faults } = readEntry(draft.name, draft.entry)
  if (!connector || faults.length) return nothing(faults.map(({ at, what, fix }) => `${at.join(".") || draft.name}: ${what}. ${fix}`))
  const title = titleOf(connector, draft.name), ways = by.inside ? { inside: by.inside } : {}
  // Nobody uses it yet, so no role and no work are named. The service lets the vault take it with usesOfTrial() for this moment.
  const who = { factory: by.factory, project: null, by: { kind: "connector" as const, name: connector.name }, role: null, task: null, attempt: null, person: null }
  const once = async (key: typeof connector.key): Promise<Tried> => {
    let caller: Caller | null = null
    try {
      caller = await open({ ...connector, key }, who, by)
      const tools = liveTools(await caller.list()), odd = tools.filter(tool => tool.fault !== null)
      const says = [
        // Functions of ours are known without a word to the service.
        caller.speaks === null && caller.version === OWN ? `Daychain has ${tools.length} questions of its own for this. ${title} itself was not asked yet.` : tools.length ? `${title} answered. It offers ${tools.length === 1 ? "one thing" : `${tools.length} things`}.` : `${title} answered, and offers nothing that agents could use.`,
        ...(odd.length ? [`${odd.length === 1 ? "One of them" : `${odd.length} of them`} cannot be used here: ${odd.slice(0, 5).map(tool => tool.name).join(", ")}.`] : []),
      ]
      return { ok: tools.length > odd.length, says, version: caller.version, speaks: caller.speaks, tools, signIn: null }
    } finally { await caller?.close() }
  }
  try { return await once(connector.key) } catch (error) {
    let trouble = troubleOf(error, title)
    if (trouble.why !== "sign_in" || connector.image) return nothing([inFull(trouble)])
    // The vault says no before anything is sent. Only the service itself knows where one signs in.
    if (trouble.challenge === null && connector.key) try { const open = await once(null); return { ...open, says: [...open.says, "It answered without a key. You may not need one."] } } catch (other) { trouble = new Trouble("sign_in", trouble.message, "no", troubleOf(other, title).challenge) }
    const signIn = await findSignIn(connector.url!, trouble.challenge, ways)
    return { ...nothing([
      connector.key ? inFull(trouble) : `${title} wants to know who asks.`,
      signIn?.at ? `You sign in at ${signIn.at}.` : signIn ? "It offers signing in, but in no way that is safe enough for Daychain. Use a key." : `It takes a key. Make one at ${hostOf(connector)} that can do as little as possible.`,
    ]), signIn: signIn ?? { at: null, ways: [], clients: [], scopes: [] } }
  }
}

/** What the vault has to allow while a draft with a key is tried. Taken back right after. */
export function usesOfTrial(draft: { name: string; entry: ConnectorEntry }): Use[] {
  const { connector, faults } = readEntry(draft.name, draft.entry)
  if (!connector?.key || faults.length) return []
  return [{ secret: connector.key.secret, by: { kind: "connector", name: connector.name }, how: connector.key.how, hosts: connector.hosts, put: connector.key.put, roles: null, as: "factory" }]
}
