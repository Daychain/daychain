// One command on a server in a folder, as a process of its own. `die` kills it right after that step, `full` lets the disk be full there.

import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { askedCommand } from "../../src/asked/command"
import { backupWith } from "../../src/backup"
import { aloneAfter } from "../../src/commands/lock"
import { machine, runHere } from "../../src/commands/machine"
import { places, type ServerContext, type ServerEntry } from "../../src/contract"
import { restoreWith } from "../../src/restore"
import { exchangeOn, updateWith } from "../../src/update"
import { type Limits, settle } from "../../src/update/exchange"
import type { Hands } from "../../src/update/hands"

export type Order = { do: "update" | "back" | "backup" | "restore" | "settle" | "guard" | "asked"; args?: string[]; yes?: boolean; json?: boolean; die?: string; full?: string; /** What the data folder's disk has left. */ free?: number; key?: null; limits?: Partial<Limits> }
export type Told = { code: number; data: Record<string, unknown>; said: string; steps: string[] }

const [root = "", key = "", text = "{}"] = process.argv.slice(2), order = JSON.parse(text) as Order
let full = order.full
const step = (name: string) => {
  appendFileSync(join(root, "steps"), `${name}\n`)
  if (order.die === name) { process.kill(process.pid, "SIGKILL"); for (;;) Bun.sleepSync(1000) }
  if (full === name) { full = undefined; throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }) }
}
const limits: Limits = { drainMs: 5_000, answerMs: 4_000, steadyMs: 150, watchMs: 100, ...order.limits }
const server = machine(root, async (words, input) => {
  if (words[0] === "sh") return runHere(words, input)
  if (words[0] !== "systemctl") return { code: 127, out: "", err: "" }
  return await (await fetch("http://localhost/", { unix: join(root, "systemd"), method: "POST", body: JSON.stringify(words.slice(1)) } as RequestInit)).json() as { code: number; out: string; err: string }
}, true)

const said: string[] = [], json = order.json ?? false
const context: ServerContext = {
  args: order.args ?? [], options: order.do === "back" ? { back: true } : {}, env: {}, flags: { yes: order.yes ?? false, json, factory: undefined },
  terminal: { interactive: false, stdin: process.stdin, stdout: process.stdout, say: (line = "") => { if (!json) said.push(line) }, complain: line => said.push(line) },
}
async function told(): Promise<{ code?: number; data: Record<string, unknown> }> {
  const exchange = exchangeOn(server, places("acme", root)), { hands } = exchange
  const small: Hands = { ...hands, do: async <T>(word: string, ...args: string[]) => ({ ...await hands.do<T>(word, ...args), ...(word === "look" && order.free !== undefined ? { free: order.free } : {}) }) }
  const over = { step, limits, hands: small }
  if (order.do === "guard") return { data: { how: await aloneAfter(exchange.where, () => settle({ ...exchange, ...over })) } }
  if (order.do === "asked") return { code: await askedCommand({ ...exchange, ...over, server, key: order.key === null ? null : key, say: line => said.push(line) }), data: {} }
  if (order.do === "settle") return { data: { how: await settle({ ...exchange, ...over }) } }
  const command: ServerEntry = order.do === "update" || order.do === "back" ? updateWith(() => server, { ...over, key: order.key === null ? null : key }) : order.do === "backup" ? backupWith(() => server, over) : restoreWith(() => server, over)
  return command.run(context)
}
const { code = 0, data } = await told()
process.stdout.write(JSON.stringify({ code, data, said: said.join("\n"), steps: [] } satisfies Told))
process.exit(0)
