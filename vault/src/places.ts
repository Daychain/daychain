// Values that are kept elsewhere: in another vault, in an item of the Keychain, or
// behind a command. They are read when they are needed and stay in memory for five
// minutes at most. Nothing of them is written down here.

import { existsSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Asking, Millis, Place, SecretName } from "../contract"
import { VaultFault } from "./fault"
import { LEAST } from "./hide"
import type { Items } from "./keyplace"
import { isHost, isName, plainHost } from "./rules"
import { bytesOf } from "./sealed"

const KEEP_MS = 5 * 60_000, WAIT_MS = 10_000
/** A place that is locked is not asked again for every request. */
const AGAIN_MS = 15_000
const MOST_BYTES = 64 * 1024
const GIVEN = "secrets_"

/** A value cannot be read now. `message` says why, in plain words and without anything that the other side wrote. */
export class PlaceClosed extends Error {}

export type PlacesOptions = {
  now(): Millis
  items: Items | null
  /** Reads a field of HashiCorp Vault or OpenBao, with the door's own checks. The use of its token is written down for whoever asks. */
  hashicorp(place: Extract<Place, { in: "hashicorp" }>, asking: Asking): Promise<unknown>
  /** For tests: where `op` is, and how long to wait. */
  op?: string
  waitMs?: number
}

export function createPlaces(o: PlacesOptions) {
  const kept = new Map<string, { value: string; until: Millis } | { closed: PlaceClosed; until: Millis }>(), asking = new Map<string, Promise<string>>()
  const wait = o.waitMs ?? WAIT_MS

  /** Starts a program without a shell and gives what it printed. What it says about errors is not repeated: it may hold the value. */
  async function printed(command: string[], what: string): Promise<string> {
    let child: Bun.Subprocess<"ignore", "pipe", "ignore">
    try { child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "ignore" }) } catch { throw new PlaceClosed(`${what} is not on this machine, or cannot be started.`) }
    let timer: Timer | undefined
    const late = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new PlaceClosed(`${what} did not answer within ${wait / 1000} seconds. It may be locked and waiting for you.`)), wait) })
    try {
      return await Promise.race([late, (async () => {
        const parts: Uint8Array[] = []
        let size = 0
        for await (const part of child.stdout) { parts.push(part); if ((size += part.length) > MOST_BYTES) throw new PlaceClosed(`${what} gave more than 64 KB.`) }
        const code = await child.exited
        if (code !== 0) throw new PlaceClosed(`${what} gave no value and ended with ${code}. It may be locked, or you are not signed in there.`)
        return Buffer.concat(parts).toString("utf8")
      })()])
    } finally { clearTimeout(timer); child.kill("SIGKILL") }
  }

  async function ask(place: Place, asking: Asking): Promise<string> {
    if (place.in === "1password") return (await printed([o.op ?? "op", "read", "--no-newline", place.ref], "1Password")).replace(/\r?\n$/, "")
    if (place.in === "command") return (await printed(place.command, `The command ${place.command[0]}`)).split(/\r?\n/, 1)[0]!
    if (place.in === "hashicorp") {
      const found = await o.hashicorp(place, asking)
      if (typeof found !== "string") throw new PlaceClosed(`There is no text called ${place.field} at that path.`)
      return found
    }
    if (place.in === "keychain") {
      if (!o.items) throw new PlaceClosed("There is no Keychain on this machine.")
      let timer: Timer | undefined
      const late = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new PlaceClosed("The Keychain waits for your yes. Look at the screen of this Mac and choose Always Allow.")), wait) })
      const found = await Promise.race([o.items.get({ service: place.service, name: place.account }).catch(() => { throw new PlaceClosed("The Keychain did not give this item. It may be locked, or you said no.") }), late]).finally(() => clearTimeout(timer))
      if (found === null) throw new PlaceClosed("There is no such item in the Keychain.")
      return found
    }
    throw new Error("This place is not outside.")
  }

  return {
    /** `id` is that of the secret. `fresh` asks again, also when it is still known. */
    async read(id: string, place: Place, by: Asking, fresh = false): Promise<string> {
      const known = kept.get(id)
      if (!fresh && known && known.until > o.now()) { if ("closed" in known) throw known.closed; return known.value }
      const under = asking.get(id) ?? (async () => {
        try {
          const value = await ask(place, by)
          if (value.length < LEAST) throw new PlaceClosed(value ? `What is there is shorter than ${LEAST} characters, so it could not be hidden in a text.` : "There is nothing in it.")
          kept.set(id, { value, until: o.now() + KEEP_MS })
          return value
        } catch (error) {
          const closed = error instanceof PlaceClosed ? error : new PlaceClosed(error instanceof VaultFault || (error as Error).name === "RefusedError" || (error as Error).name === "NoAnswer" ? (error as Error).message : "The place could not be read.")
          kept.set(id, { closed, until: o.now() + AGAIN_MS })
          throw closed
        } finally { asking.delete(id) }
      })()
      asking.set(id, under)
      return under
    },
    /** Why it could not be read the last time, while that still counts. */
    closed(id: string): string | null { const known = kept.get(id); return known && "closed" in known && known.until > o.now() ? known.closed.message : null },
    /** Lets go of what is older than five minutes. */
    tidy(): void { for (const [id, known] of kept) if (known.until <= o.now()) kept.delete(id) },
    drop(id?: string): void { if (id === undefined) kept.clear(); else kept.delete(id) },
  }
}

/** `hosts` is null when nobody said where it may go. */
export type Given = { value: string; at: Millis; hosts: string[] | null }
/** What systemd gave to this service, by name. The files do not change while it runs. */
export function givenSecrets(folder: string | null): Map<SecretName, Given> {
  const given = new Map<SecretName, Given>()
  if (!folder || !existsSync(folder)) return given
  const read = (file: string): string | undefined => bytesOf(join(folder, file))?.toString("utf8")
  for (const file of readdirSync(folder).filter(name => name.startsWith(GIVEN) && isName(name.slice(GIVEN.length)))) {
    const value = read(file)?.replace(/\r?\n$/, ""), list = read(`${file}.hosts`)
    if (value) given.set(file.slice(GIVEN.length), { value, at: Math.floor(statSync(join(folder, file)).mtimeMs), hosts: list === undefined ? null : hostsIn(list) })
  }
  return given
}
/** A list without one good name in it still is a list. It must not count as none, so it holds a name that no host can have. */
function hostsIn(list: string): string[] {
  const hosts = [...new Set(list.split(/[\s,]+/).map(plainHost).filter(isHost))]
  return hosts.length ? hosts : ["nowhere.invalid"]
}
