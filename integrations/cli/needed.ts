// What a factory that runs on this computer still needs from a person: keys without a value, and services where somebody has to sign in or look again.
// `daychain doctor` says it. It never starts a factory and never makes a sign-in, so it only knows what is there already.

import type { Client } from "../../api/contract"
import type { Name, Output } from "../../api/operations"
import { HERE, openConnections } from "../src/connections"
import type { Env } from "../src/files"

export type Needed = { about: string; name: string; says: string; fix: string }
const SECRETS: Partial<Record<Output<"secrets.list">["items"][number]["state"], string>> = {
  missing: "It has no value yet.", ended: "It has ended.", refused: "The service did not take it the last time.", sign_in_again: "Somebody has to sign in again.", closed: "The vault is closed.",
}

/** Null when no factory answers here, or nobody has used it from this command line yet. */
export async function neededHere(env: Env): Promise<Needed[] | null> {
  let client: Client | null = null
  try {
    const desk = openConnections({ env, surface: "command", timeoutMs: 3_000 }), factory = (await desk.all()).find(({ id }) => id === HERE)
    if (!factory || !desk.signInOf(factory, null)) return null
    const open = client = await desk.client(factory, null), projects = (await open.call("projects.list", {})).items, found: Needed[] = []
    // One that is not set up yet has no vault of its own to look into.
    const list = async <N extends Name>(name: N, project: string): Promise<Output<N> | null> => { const said = await open.any(name, { project } as never); return said.got === "data" ? said.data as Output<N> : null }
    for (const { id } of projects) {
      const at = projects.length > 1 ? ` --project ${id}` : "", [secrets, connectors] = await Promise.all([list("secrets.list", id), list("connectors.list", id)])
      for (const { name, about, state } of secrets?.items ?? []) if (state !== "ready") found.push({ about: "Key", name, says: `${SECRETS[state]}${about ? ` It is for: ${about}` : ""}`, fix: `Put it in with: daychain key:add ${name}${at}` })
      for (const { id: connector, state, says } of connectors?.items ?? []) {
        if (state === "sign_in_again") found.push({ about: "Connector", name: connector, says, fix: `Sign in again: daychain secrets:sign-in ${connector}${at}` })
        if (state === "changed" || state === "no_answer") found.push({ about: "Connector", name: connector, says, fix: `Look again: daychain connectors:test ${connector}${at}` })
      }
    }
    return found
  } catch { return null } finally { client?.close() }
}
