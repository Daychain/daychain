// One command at a time. The system holds these locks for as long as the command lives, so a killed one never leaves any behind.

import { dirname, join } from "node:path"
import type { Places } from "../contract"
import { onlyOne } from "../update/files"
import { Stop } from "./entry"

/** Another command is at work. This one has not done anything yet, so it ends with 1. */
export class Busy extends Stop { constructor(what: string) { super(`${what} Wait until it is done, then type this again.`, 1) } }

/** The server looks after every update for a moment itself (server:settle). Whoever types the next command right then only has to wait. */
const PATIENCE = 3_000

async function locked<T>(file: string, busy: Busy, work: () => Promise<T>): Promise<T> {
  const lock = onlyOne(file, busy, PATIENCE)
  try { return await work() } finally { lock.release() }
}

/** Runs `work` while no other server command changes this factory. */
export const alone = <T>(where: Places, work: () => Promise<T>): Promise<T> => locked(join(where.admin, "command.lock"), new Busy("Another server command is working on this factory."), work)

/** The same, as soon as the command that is at work has ended, in whatever way. */
export async function aloneAfter<T>(where: Places, work: () => Promise<T>): Promise<T> {
  for (;;) try { return await alone(where, work) } catch (error) { if (!(error instanceof Busy)) throw error }
}

/** For what all factories of a server share: its memory, the daychain command and the service files. */
export const aloneOnServer = <T>(where: Places, work: () => Promise<T>): Promise<T> => locked(join(dirname(where.admin), "install.lock"), new Busy("Another factory is being set up on this server."), work)
