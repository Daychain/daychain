#!/usr/bin/env bun
// The front as a program. systemd starts it, see docs/live.md, section 9.
//   front.ts --port 8080 --admin /run/daychain-front/admin.sock --file /var/lib/daychain-front/routes.json

import { parseArgs } from "node:util"
import { openGate } from "../src/front/gate"

const { values } = parseArgs({ options: { port: { type: "string", default: "8080" }, address: { type: "string", default: "127.0.0.1" }, admin: { type: "string" }, file: { type: "string" }, behind: { type: "boolean", default: false } } })
if (!values.admin || !values.file) { console.error("front.ts needs --admin and --file."); process.exit(2) }
const gate = await openGate({ port: Number(values.port), address: values.address, admin: values.admin, file: values.file, behind: values.behind })
console.log(`Receiving visitors on ${values.address}:${gate.port}.`)
// Every product of this server depends on this program. What goes wrong with one visitor is said, and the others go on.
for (const kind of ["uncaughtException", "unhandledRejection"] as const) process.on(kind, error => console.error(`Something unexpected happened with one visitor: ${error instanceof Error ? error.message : String(error)}`))
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void gate.close().then(() => process.exit(0)))
