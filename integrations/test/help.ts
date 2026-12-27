// What the tests share: a home that is thrown away, a terminal that remembers, and a way to call a command without a factory.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { parseArgs } from "node:util"
import type { ReadStream, WriteStream } from "node:tty"
import { type Client, type KnownFactory, type WayCommand, type WayContext } from "../../api/contract"
import { createTerminal } from "../../cli/src/terminal"
import { useOpen } from "../cli/calls"
import type { Env } from "../src/files"
import { HERE, openConnections } from "../src/connections"

/** A home of its own. Every place that a program of this person could look at is inside it. */
export function throwaway(): { home: string; env: Env; done(): void } {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "daychain-way-")))
  if (home === homedir() || !home.includes("daychain-way-")) throw new Error("These tests never run in the home of a person.")
  for (const folder of ["bin", "client", ".config"]) mkdirSync(join(home, folder), { recursive: true, mode: 0o700 })
  const env: Env = {
    HOME: home, PATH: `${join(home, "bin")}:/usr/bin:/bin`, TERM: "xterm", XDG_CONFIG_HOME: join(home, ".config"), DAYCHAIN_HOME: join(home, "control"), DAYCHAIN_CLIENT_HOME: join(home, "client"), DAYCHAIN_APP_FOLDER: join(home, "app"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"), COPILOT_HOME: join(home, ".copilot"), DSH_HOME: join(home, ".dsh"), DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", COPILOT_AUTO_UPDATE: "false", OPENCODE_DISABLE_AUTOUPDATE: "1",
  }
  return { home, env, done: () => rmSync(home, { recursive: true, force: true }) }
}
/** A small program in the `bin` of that home. */
export function program(home: string, name: string, lines: string): string {
  const file = join(home, "bin", name)
  writeFileSync(file, `#!/bin/sh\n${lines}\n`, { mode: 0o755 })
  return file
}

export type Heard = WayContext & { out(): string; err(): string; stdin: PassThrough }
export function context(command: Pick<WayCommand, "options" | "takes">, argv: string[], o: { env?: Env; folder?: string; interactive?: boolean; json?: boolean; yes?: boolean; input?: string } = {}): Heard {
  const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough(), said = { out: "", err: "" }
  stdout.on("data", part => { said.out += String(part) }); stderr.on("data", part => { said.err += String(part) })
  if (o.input !== undefined) stdin.end(o.input)
  const kinds = Object.fromEntries(Object.entries(command.options ?? {}).map(([name, { takes, many }]) => [name, { type: takes ? "string" as const : "boolean" as const, ...(many ? { multiple: true } : {}) }]))
  const { values, positionals } = parseArgs({ args: argv, options: kinds, allowPositionals: true })
  const terminal = createTerminal({ stdin: stdin as unknown as ReadStream, stdout: stdout as unknown as WriteStream, stderr: stderr as unknown as WriteStream }, { colour: false, plain: true }, o.interactive ?? false)
  return { terminal, env: o.env ?? { HOME: "/nowhere" }, folder: o.folder ?? "/nowhere", args: positionals, flags: { yes: o.yes ?? false, json: o.json ?? false, plain: true }, options: values as WayContext["options"], out: () => said.out, err: () => said.err, stdin }
}

export const garden: KnownFactory = { id: HERE, name: "home", place: { kind: "here", home: "/nowhere" }, added: 0, off: false, key: null, app: false }
/** Every command that is run until `close` talks to this client. */
export const withClient = (client: Client): (() => void) => useOpen(async () => ({ desk: openConnections({ env: { HOME: "/nowhere" } }), factory: garden, client }))
/** What a promise fails with. */
export const trouble = async (work: Promise<unknown>): Promise<Error & { next?: string; code?: number }> => { try { await work } catch (error) { return error as Error } throw new Error("It did not fail.") }
