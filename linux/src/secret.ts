// `server:secret`: stores a key or another secret for one factory. systemd hands it to that service as a file that nobody else can read.

import { join } from "node:path"
import { hidden } from "./commands/ask"
import { entry, Stop } from "./commands/entry"
import { theFactory } from "./commands/factories"
import { alone } from "./commands/lock"
import type { Machine } from "./commands/machine"
import { restartGently, unitOf } from "./commands/service"
import { SECRET_NAME } from "./commands/settings"
import { settleFirst } from "./commands/settle"
import type { ServerContext } from "./contract"

const MOST = 64 * 1024

export const secret = (makeServer: () => Machine) => entry({
  name: "server:secret", takes: "<name>", about: "Store a model key or another secret for a factory on this server",
  more: "It asks for the value without showing it. The factory finishes its running steps and starts again with it. A program can also give the value on standard input.",
  examples: ["sudo daychain server:secret GATEWAY_KEY", "sudo daychain server:secret GATEWAY_KEY < key.txt"],
}, makeServer, async (context, server) => {
  const [name] = context.args, { terminal } = context
  if (name === undefined) throw new Stop("Say which secret, by the name that the factory uses for it: sudo daychain server:secret <name>", 2)
  if (!SECRET_NAME.test(name)) throw new Stop("The name of a secret has only letters, digits and underscores, for example GATEWAY_KEY. Never put the secret itself there: it would stay in the history of this terminal.", 2)
  const { card, where } = theFactory(context, server), value = await readValue(context, name), file = join(where.settings, "secrets", name)
  await alone(where, async () => {
    await settleFirst(server, where, terminal.say)
    // Also when it is the same value: the last time may have been interrupted before the factory got it.
    server.write(file, value, 0o600)
    if ((await unitOf(server, where)).is === "stopped") return terminal.say(`${name} is stored. ${card.name} is stopped, and gets it when it is started.`)
    terminal.say(`${name} is stored, for ${card.name} only.`)
    await restartGently(server, where, terminal.say)
    terminal.say(`${card.name} runs again and has it.`)
  })
  return { data: { stored: name } }
})

async function readValue({ terminal }: ServerContext, name: string): Promise<string> {
  if (!terminal.interactive && terminal.stdin.isTTY) throw new Stop("Give the value on standard input, for example: sudo daychain server:secret <name> --json < key.txt", 2)
  const value = terminal.interactive ? (await hidden(terminal, `The value of ${name}. It is not shown:`)).trim() : (await rest(terminal.stdin)).replace(/\r?\n$/, "")
  if (!value) throw new Stop("There was no value. Nothing was changed.", 1)
  if (Buffer.byteLength(value) > MOST || value.includes("\0")) throw new Stop("This value cannot be stored: it is longer than 64 KB, or it is not text. Nothing was changed.", 1)
  return value
}
async function rest(from: AsyncIterable<unknown>): Promise<string> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of from) { parts.push(Buffer.from(part as Uint8Array)); if ((size += parts.at(-1)!.length) > MOST + 2) break }
  return Buffer.concat(parts).toString("utf8")
}
