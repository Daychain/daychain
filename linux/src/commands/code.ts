// The code with which a device gets its sign-in, and beside it the keys of this server to compare with what the app shows.

import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { AdminCalls, CodeShown, Places, RestoreOutcome, ServerContext, ServerKey } from "../contract"
import type { Machine } from "./machine"
import { ask, stateOf } from "./service"

/** From a line of a public key file, such as "ssh-ed25519 AAAA… root@build-01". */
export function readServerKey(line: string): ServerKey | null {
  const [type = "", blob = ""] = line.trim().split(/\s+/)
  if (!/^[a-z0-9@.-]+$/.test(type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(blob)) return null
  return { type, fingerprint: `SHA256:${createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "")}` }
}

/** The keys that the server's SSH really uses, or, when it does not say, the ones in their usual place. */
export async function serverKeys(server: Machine): Promise<ServerKey[]> {
  const { code, out } = await server.look(["sshd", "-T"])
  const named = code === 0 ? [...out.matchAll(/^hostkey (\/.+)$/gm)].map(([, path]) => `${path}.pub`) : []
  const read = (path: string): ServerKey[] => { try { return [readServerKey(readFileSync(server.at(path), "utf8"))].flatMap((key) => key ?? []) } catch { return [] } }
  const found = named.flatMap(read)
  if (found.length) return found
  try { return readdirSync(server.at("/etc/ssh")).filter((name) => /^ssh_host_\w+_key\.pub$/.test(name)).sort().flatMap((name) => read(join("/etc/ssh", name))) } catch { return [] }
}

export async function makeCode(server: Machine, where: Places, whose: AdminCalls["POST /admin/invites"]["asks"]["for"]): Promise<CodeShown> {
  const keys = await serverKeys(server), { code, ends, person } = await ask(where, "POST /admin/invites", { for: whose })
  return { code, ends, person, newOwner: "person" in whose, serverKeys: keys }
}

/** How a person might type this server in the app. Only an example: from their desk it can have another name. */
export const addressOf = async (server: Machine, login: string): Promise<string> => `${login}@${(await server.look(["hostname"])).out || "this-server"}`

/** After a record of an earlier moment came back. Gives a code when it is clear whose, and the service answers. */
export async function sayWhoIsOut(context: ServerContext, server: Machine, where: Places, signedOut: RestoreOutcome["signedOut"]): Promise<CodeShown | null> {
  const { terminal } = context
  if (signedOut === "those-known-here") {
    terminal.say("Codes and invites that were open are ended. Whoever was signed out, removed or given a smaller role since then has to sign in again. Programs and links that were ended since stay ended.")
    return null
  }
  terminal.say("Nobody can tell here who was signed out since then, so every device has to sign in again, and every program has to be let in again.")
  const [owner, ...more] = (await stateOf(where))?.owners ?? [], shown = owner && !more.length ? await makeCode(server, where, { device: owner.id }).catch(() => null) : null
  if (shown) sayCode(context, where, shown, await addressOf(server, context.env["SUDO_USER"] ?? "root"))
  else terminal.say("Make a code for an owner with: sudo daychain server:invite")
  return shown
}

export function sayCode({ terminal }: ServerContext, where: Places, shown: CodeShown, address: string): void {
  const minutes = Math.max(1, Math.round((shown.ends - Date.now()) / 60_000)), { person, newOwner, serverKeys: keys } = shown
  const wide = Math.max(0, ...keys.map(({ type }) => type.length))
  terminal.say(`\n1. In the Daychain app, choose "Add a factory", then "On another computer", and type how ${newOwner ? `${person} logs` : "you log"} in to this server${newOwner ? "" : `, for example ${address}`}.`)
  terminal.say(`\n2. The app shows a key. It has to be ${keys.length === 1 ? "this one" : "one of these"}. If it is not, stop there.`)
  for (const { type, fingerprint } of keys) terminal.say(`${type.padEnd(wide)}  ${fingerprint}`, 5)
  terminal.say("\n3. Then type this code:")
  terminal.say(`\n${shown.code}`, 5)
  terminal.say(`\nIt works once, within ${minutes} minutes, and signs that device in as ${person}${newOwner ? ", a new owner" : ""}. Give it to nobody else.`)
  if (newOwner) terminal.say(`${person} also needs a login of their own on this server, with an SSH key. Let that login reach the factory with: sudo usermod --append --groups ${where.user} <login>`)
}
