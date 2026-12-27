// `server:logs`: what the service wrote, with anything that looks like a secret taken out.

import { entry, Stop, textOf } from "./commands/entry"
import { theFactory } from "./commands/factories"
import { readLog } from "./commands/log"
import type { Machine } from "./commands/machine"

export const logs = (makeServer: () => Machine) => entry({
  name: "server:logs", takes: "", about: "See what the service of a factory wrote, without secrets or chat text",
  options: { lines: { takes: "<number>", about: "How many lines, the newest last. 200 when left out" } },
  examples: ["sudo daychain server:logs --lines 50"],
}, makeServer, async (context, server) => {
  const { where } = theFactory(context, server), lines = Number(textOf(context, "lines") ?? 200)
  if (!Number.isInteger(lines) || lines < 1 || lines > 10_000) throw new Stop("--lines takes a number from 1 to 10000.", 2)
  const found = (await readLog(server, where, lines)).map(({ at, text }) => `${at}  ${text}`)
  if (!found.length) context.terminal.say("The service has not written anything yet.")
  for (const line of found) context.terminal.say(line, 0)
  return { data: { lines: found } }
})
