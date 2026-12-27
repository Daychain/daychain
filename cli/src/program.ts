// The one program: the command, and the service with its engines that `daychain up` and the app start. Each part is only loaded when it is asked
// for. Beside the app it is called daychaind, and under that name the words that both have, status and help, are the service's.

import { basename } from "node:path"
import type { More } from "./all"
import { run } from "./cli"

/** The words of the service. No command has one of these names. */
const SERVICE = ["serve", "engine", "token", "pair", "keep:copy", "keep:change"]

export async function program(more?: More): Promise<void> {
  const words = process.argv.slice(2), [word] = words
  if (SERVICE.includes(word ?? "") || (basename(process.argv0) === "daychaind" && [undefined, "status", "help", "--help"].includes(word))) {
    // One program has its pages inside. From the sources the service finds them by itself.
    if (word === "serve" && import.meta.dir.startsWith("/$bunfs")) (await import("../../server/src/update/program")).carried.pages = async () => (await import("../../linux/src/program/pages")).layOut()
    await import("../../server/src/main")
    return
  }
  // Not for people: the work on the data for a copy, an update or a restore, as a process of its own. See linux/src/update/hands.ts.
  if (word === "server:data") { process.exitCode = await (await import("../../linux/src/backup/work")).work(words.slice(1)); return }
  process.exitCode = await run(words, { env: process.env, cwd: process.cwd(), stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, more, late: code => { process.exitCode = code } })
}
