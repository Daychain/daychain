// Makes src/calls/table.ts from the catalogue in api/operations: what the app has to know of each operation to ask for it,
// and nothing else. The catalogue itself has every form and every sentence, and is far too large for the first page.
//
//   bun dev/operations.ts      after a change in api/operations. A test says when it is needed.

import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { all, isBuilt, type Operation } from "../../api/operations"

export const TABLE = fileURLToPath(new URL("../src/calls/table.ts", import.meta.url))
const HERE = "/projects/{project}"

/** The word a row begins with: how it is asked for, and whether asking twice is the same as once. */
function wayOf(it: Operation): string {
  if (it.gives === "stream") return "live"
  if (it.gives === "file") return "file"
  if (it.body) return "send"
  if (it.effect === "reads") return it.http!.method === "GET" ? "get" : "ask"
  return it.repeat === "safe" ? "safe" : "once"
}

/** The role stands there only where it is another than the usual one. */
const roleOf = (it: Operation): string => (it.role === (it.effect === "reads" ? "viewer" : "member") ? "" : ` ${it.role}`)

export function tableText(): string {
  const rows = all.flatMap(([name, it]) => {
    if (!isBuilt(it) || !it.http || it.at !== "service") return []
    return [`  ${JSON.stringify(name)}: "${wayOf(it)} ${it.http.path.replace(HERE, "~")}${roleOf(it)}",`]
  })
  return `// Made by dev/operations.ts from api/operations. Do not change it here: run "bun dev/operations.ts".
//
// Every operation that the service can do, with the way it is asked for and its address below /api/v1. "~" is /projects/{project}.
//   get, ask   reads, in the address or in the body      file   gives a file      live   gives events
//   once       changes, and a second time does it again   safe   changes, and twice is the same as once      send   takes a file
// A role at the end is the lowest that may do it. Without one a viewer may read and a member may change.
// What is in the catalogue and not here waits to be built: nothing can ask for it, and no screen shows it.

export const TABLE = {
${rows.join("\n")}
} as const
`
}

if (import.meta.main) {
  const text = tableText()
  writeFileSync(TABLE, text)
  console.log(`${text.split("\n").filter((line) => line.startsWith("  \"")).length} operations, ${Math.round(text.length / 102.4) / 10} KB in the file`)
}
