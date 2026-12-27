// Which factory this is, whether it answers, and whether it has what it needs.

import type { MakeOwns } from "../kit"
import { operationNames } from "../../operations"
import { foreign } from "./shared"

export const factoryOwns: MakeOwns = kit => ({
  "factory.health": { run: async () => ({ ok: true }) },
  "factory.about": { run: async (_, at) => { const { name, zone, key } = await kit.about(at); return { name, key, version: kit.o.version, zone, can: operationNames.filter(name => kit.works(name)) } } },
  "factory.doctor": { async run(_, at) { const other = await foreign(kit, at), lines = (await kit.checks(at.signal)).filter(line => !other(line)); return { ok: lines.every(line => line.ok || !line.must), lines } } },
})
