// The service of one factory for a trial, as server/ starts it, with the engines of engine.ts and stand-ins for Docker and for the model programs.
// Usage: bun service.ts <its folder> <port>. It says "ready" when it answers.

import { join } from "node:path"
import { harness } from "../../../server/test/service.harness"

const [home, port] = process.argv.slice(2)
if (!home || !port) throw new Error("Usage: bun service.ts <folder> <port>")
const { service } = harness({ home, port: Number(port), createApi: undefined, engineCommand: [process.execPath, join(import.meta.dir, "engine.ts")], syncEveryMs: 1_000, print: ({ part, line }) => console.log(`${part}: ${line}`), pace: { first: 30_000, stop: 10_000 } } as Parameters<typeof harness>[0])
await service.up
console.log("ready")
let ending = false
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { if (!ending) { ending = true; void service.stop().then(() => process.exit(0)) } })
