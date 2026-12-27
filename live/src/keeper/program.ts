// The keeper as a program: its settings and its key. And a second small one that
// only passes bytes on to a door, for a factory on another machine.

import { existsSync, readFileSync, realpathSync } from "node:fs"
import { connect } from "node:net"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { frontAt } from "../front/client"
import { says } from "../words"
import { carryOut, type Task } from "./data/inside"
import { runKeeper } from "./main"
import { firewall, useRange } from "./net"

export async function keeperProgram(args: string[], at?: (point: string) => void): Promise<void> {
  // As one file, this program is also the helper beside the data, inside a container.
  if (args[0] === "live-inside") return console.log(JSON.stringify(carryOut(JSON.parse(args[1]!) as Task)))
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      home: { type: "string", default: "/var/lib/daychain-live" }, run: { type: "string", default: "/run/daychain-live" }, "front-admin": { type: "string", default: "/run/daychain-front/admin.sock" }, "front-port": { type: "string", default: "8080" },
      factory: { type: "string", multiple: true, default: [] }, key: { type: "string" }, door: { type: "string" }, every: { type: "string", default: "10000" }, slowly: { type: "string" }, range: { type: "string" },
    },
  })
  if (positionals[0] === "line") {
    if (!values.door) { console.error("The line needs --door."); process.exit(2) }
    const socket = connect(values.door)
    socket.on("error", () => { console.error("The keeper does not answer."); process.exit(1) })
    process.stdin.pipe(socket)
    socket.pipe(process.stdout)
    socket.on("end", () => process.exit(0))
    return
  }
  const script = join(import.meta.dir, "data/inside.ts")
  // systemd puts the key where only this service can read it. It is never on the command line.
  const file = values.key ?? (process.env.CREDENTIALS_DIRECTORY ? join(process.env.CREDENTIALS_DIRECTORY, "live-key") : null)
  if (!file) { console.error("The keeper needs a key for the sealed copy of secrets."); process.exit(78) }
  try {
    if (values.range) useRange(values.range)
    const keeper = await runKeeper({
      home: values.home, run: values.run, doors: join(values.run, "doors"), factories: values.factory, key: readFileSync(file), front: frontAt({ admin: values["front-admin"], address: "127.0.0.1", port: Number(values["front-port"]) }), guard: firewall(),
      program: realpathSync(process.execPath), script: existsSync(script) && !script.startsWith("/$bunfs") ? script : null, every: Number(values.every), ...(values.slowly ? { slowly: Number(values.slowly) } : {}), ...(at ? { at } : {}),
    })
    console.log("The keeper runs.")
    for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void keeper.stop().then(() => process.exit(0)))
  } catch (error) { console.error(says(error)); process.exit(1) }
}
