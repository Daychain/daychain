// The commands for the administrator of a Linux server, and how cli/ gets them.

import type { Command } from "../../cli/src/commands"
import { version } from "../../factory/src/box"
import { command as backup } from "./backup"
import { machine } from "./commands/machine"
import type { ServerEntry } from "./contract"
import { install } from "./install"
import { invite } from "./invite"
import { logs } from "./logs"
import { command as restore } from "./restore"
import { secret } from "./secret"
import { status } from "./status"
import { uninstall } from "./uninstall"
import { command as update } from "./update"

/** A compiled program lies in a file system of its own, and can bring itself to its place. */
const thisProgram = () => (import.meta.dir.startsWith("/$bunfs") ? { file: process.execPath, version } : null)

export const serverCommands: ServerEntry[] = [install(machine, thisProgram), status(machine), logs(machine), invite(machine), secret(machine), backup, restore, update, uninstall(machine)]

/** For cli/: with --json every command answers in the same form, so what went wrong stands beside what there is. */
export const commands: Command[] = serverCommands.map(({ run, ...about }) => ({
  ...about,
  async run(called) {
    const { code = 0, data: { error, ...data } } = await run(called), why = error ?? data["why"]
    return { code, data: Object.keys(data).length ? data : null, ...(code && typeof why === "string" ? { error: { message: why, next: null } } : {}) }
  },
}))
