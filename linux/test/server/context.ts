// A person at the server, or a program, that runs one command.
import { PassThrough } from "node:stream"
import type { ServerContext } from "../../src/contract"

type Given = { args?: string[]; options?: ServerContext["options"]; factory?: string; yes?: boolean; json?: boolean; env?: ServerContext["env"]; input?: string; /** What a person at the terminal types when something is asked. */ typed?: string }
export function context({ args = [], options = {}, factory, yes = false, json = false, env = { SUDO_USER: "anna" }, input, typed }: Given = {}): ServerContext & { said(): string } {
  const said: string[] = [], keys = new PassThrough(), screen = new PassThrough()
  if (typed !== undefined) keys.write(`${typed}\n`)
  screen.on("data", (bytes: Buffer) => said.push(bytes.toString("utf8")))
  const stdin = typed !== undefined ? Object.assign(keys, { isTTY: true }) : input === undefined ? { isTTY: true } : (async function* () { yield Buffer.from(input) })()
  return {
    args, options, env, flags: { yes, json, factory }, said: () => said.join("\n"),
    terminal: { interactive: typed !== undefined, stdin: stdin as never, stdout: screen as never, say: (text = "") => { if (!json) said.push(text) }, complain: (text) => said.push(text) },
  }
}
